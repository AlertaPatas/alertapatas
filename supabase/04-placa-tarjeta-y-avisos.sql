-- =====================================================================
--  AlertaPatas · Placa con QR, tarjeta del propietario y avisos
-- =====================================================================
--  CÓMO USARLO: igual que los anteriores. Supabase → "SQL Editor" →
--  "New query", pega TODO este archivo y pulsa "Run".
--  Si lo ejecutas dos veces no pasa nada.
--
--  Qué añade:
--   · Un CÓDIGO único para la placa de cada mascota  → alertapatas.es/p/CODIGO
--   · Un CÓDIGO único para la tarjeta de cada propietario → alertapatas.es/t/CODIGO
--   · La tabla de AVISOS (mascota encontrada, placa escaneada, accidente)
--   · Las funciones que usan las páginas públicas del QR. Solo devuelven
--     lo marcado como "👀 Todos" y nunca la dirección ni el email.
-- =====================================================================


-- ---------- 1. CÓDIGOS AL AZAR ----------
-- 8 caracteres sin letras que se confundan (sin 0/O ni 1/I). Ej.: K7X2QMPA
create or replace function public.generar_codigo()
returns text
language plpgsql volatile
security definer set search_path = ''
as $$
declare
  letras constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := extensions.gen_random_bytes(8);
  codigo text := '';
begin
  for i in 0..7 loop
    codigo := codigo || substr(letras, (get_byte(bytes, i) % 32) + 1, 1);
  end loop;
  return codigo;
end;
$$;


-- ---------- 2. NUEVOS DATOS ----------
alter table public.mascotas
  add column if not exists codigo_placa text unique default public.generar_codigo(),
  -- Cuándo enseña la placa el teléfono del propietario
  add column if not exists telefono_en_placa text not null default 'perdida'
    check (telefono_en_placa in ('perdida', 'siempre', 'nunca')),
  add column if not exists mensaje_perdida text check (char_length(mensaje_perdida) <= 500),
  add column if not exists perdida_desde timestamptz;

update public.mascotas set codigo_placa = public.generar_codigo() where codigo_placa is null;
alter table public.mascotas alter column codigo_placa set not null;

alter table public.propietarios
  add column if not exists codigo_tarjeta text unique default public.generar_codigo();
update public.propietarios set codigo_tarjeta = public.generar_codigo() where codigo_tarjeta is null;
alter table public.propietarios alter column codigo_tarjeta set not null;

-- Apunta solo desde cuándo está perdida
create or replace function public.marcar_perdida_desde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.modo_perdida and (tg_op = 'INSERT' or not old.modo_perdida) then
    new.perdida_desde = now();
  elsif not new.modo_perdida then
    new.perdida_desde = null;
  end if;
  return new;
end;
$$;

drop trigger if exists al_cambiar_modo_perdida on public.mascotas;
create trigger al_cambiar_modo_perdida
  before insert or update of modo_perdida on public.mascotas
  for each row execute function public.marcar_perdida_desde();


-- ---------- 3. AVISOS ----------
create table if not exists public.avisos (
  id              uuid primary key default gen_random_uuid(),
  propietario_id  uuid not null references public.propietarios (id) on delete cascade,
  mascota_id      uuid references public.mascotas (id) on delete cascade,
  tipo            text not null check (tipo in ('encontrada', 'escaneo', 'accidente')),
  mensaje         text check (char_length(mensaje) <= 1000),
  lugar           text check (char_length(lugar) <= 200),
  telefono        text check (char_length(telefono) <= 30),
  latitud         double precision check (latitud between -90 and 90),
  longitud        double precision check (longitud between -180 and 180),
  leido           boolean not null default false,
  enviado_en      timestamptz,   -- cuándo se mandó por email (más adelante)
  creado_en       timestamptz not null default now()
);
create index if not exists avisos_propietario_idx on public.avisos (propietario_id, creado_en desc);
create index if not exists avisos_mascota_idx on public.avisos (mascota_id, creado_en desc);

alter table public.avisos enable row level security;
-- Nadie escribe avisos directamente: solo a través de las funciones de abajo
revoke all on public.avisos from anon, authenticated;
grant select, delete on public.avisos to authenticated;
grant update (leido) on public.avisos to authenticated;

-- El propietario ve sus avisos. Sus personas de confianza ven los de accidente.
drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos"
  on public.avisos for select to authenticated
  using (propietario_id = (select auth.uid())
         or (tipo = 'accidente' and public.es_de_confianza(propietario_id::text)));

drop policy if exists "Marcar mis avisos como leídos" on public.avisos;
create policy "Marcar mis avisos como leídos"
  on public.avisos for update to authenticated
  using (propietario_id = (select auth.uid()))
  with check (propietario_id = (select auth.uid()));

drop policy if exists "Borrar mis avisos" on public.avisos;
create policy "Borrar mis avisos"
  on public.avisos for delete to authenticated
  using (propietario_id = (select auth.uid()));


-- ---------- 4. LO QUE VE QUIEN ESCANEA LA PLACA ----------
create or replace function public.ver_placa(p_codigo text)
returns jsonb
language plpgsql stable
security definer set search_path = ''
as $$
declare
  m public.mascotas;
  tel text;
  datos jsonb := '[]'::jsonb;
  campo text;
  valor text;
begin
  select * into m from public.mascotas where codigo_placa = upper(p_codigo);
  if not found then
    return null;
  end if;

  -- Solo los datos marcados como "todos" (si no está marcado, NO se enseña)
  foreach campo in array array['sexo', 'raza', 'fecha_nacimiento', 'senas', 'alergias',
      'veterinario_nombre', 'veterinario_telefono', 'dieta', 'cuidados', 'medicacion'] loop
    if m.visibilidad ->> campo = 'todos' then
      valor := to_jsonb(m) ->> campo;
      if valor is not null and valor <> '' then
        datos := datos || jsonb_build_object('campo', campo, 'valor', valor);
      end if;
    end if;
  end loop;

  if m.telefono_en_placa = 'siempre' or (m.telefono_en_placa = 'perdida' and m.modo_perdida) then
    select telefono into tel from public.propietarios where id = m.propietario_id;
  end if;

  return jsonb_build_object(
    'nombre', m.nombre,
    'especie', m.especie,
    'modo_perdida', m.modo_perdida,
    'perdida_desde', case when m.modo_perdida then m.perdida_desde end,
    'mensaje_perdida', case when m.modo_perdida then m.mensaje_perdida end,
    'telefono', tel,
    'datos', datos,
    'extras', coalesce((select jsonb_agg(jsonb_build_object('nombre', e ->> 'nombre', 'valor', e ->> 'valor'))
                        from jsonb_array_elements(m.campos_extra) e
                        where e ->> 'visibilidad' = 'todos'), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object('ruta', f ->> 'ruta', 'descripcion', f ->> 'descripcion'))
                       from jsonb_array_elements(m.fotos) f
                       where f ->> 'visibilidad' = 'todos'), '[]'::jsonb)
  );
end;
$$;

-- Las fotos marcadas como "todos" se pueden ver desde la página de la placa
create or replace function public.es_foto_publica(ruta text)
returns boolean
language sql stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.mascotas
    where fotos @> jsonb_build_array(jsonb_build_object('ruta', ruta, 'visibilidad', 'todos'))
  );
$$;

drop policy if exists "Ver fotos públicas de la placa" on storage.objects;
create policy "Ver fotos públicas de la placa"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'fotos-mascotas' and public.es_foto_publica(name));


-- ---------- 5. AVISOS DESDE LA PLACA ----------
-- Si está en modo perdida, cada escaneo avisa al dueño (como mucho 1 cada 10 minutos)
create or replace function public.registrar_escaneo(p_codigo text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  m public.mascotas;
begin
  select * into m from public.mascotas where codigo_placa = upper(p_codigo);
  if not found or not m.modo_perdida then
    return;
  end if;
  if exists (select 1 from public.avisos
             where mascota_id = m.id and tipo = 'escaneo'
               and creado_en > now() - interval '10 minutes') then
    return;
  end if;
  insert into public.avisos (propietario_id, mascota_id, tipo)
  values (m.propietario_id, m.id, 'escaneo');
end;
$$;

-- "He encontrado a tu mascota" (como mucho 10 por mascota y hora)
create or replace function public.avisar_encontrada(
  p_codigo text, p_mensaje text default null, p_telefono text default null,
  p_latitud double precision default null, p_longitud double precision default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  m public.mascotas;
begin
  select * into m from public.mascotas where codigo_placa = upper(p_codigo);
  if not found then
    raise exception 'PLACA_NO_VALIDA';
  end if;
  if (select count(*) from public.avisos
      where mascota_id = m.id and tipo = 'encontrada'
        and creado_en > now() - interval '1 hour') >= 10 then
    raise exception 'DEMASIADOS_AVISOS';
  end if;
  insert into public.avisos (propietario_id, mascota_id, tipo, mensaje, telefono, latitud, longitud)
  values (m.propietario_id, m.id, 'encontrada',
          left(p_mensaje, 1000), left(p_telefono, 30), p_latitud, p_longitud);
end;
$$;


-- ---------- 6. TARJETA DEL PROPIETARIO ----------
-- Solo dice si la tarjeta es válida y cuántas personas de confianza hay
create or replace function public.ver_tarjeta(p_codigo text)
returns jsonb
language sql stable
security definer set search_path = ''
as $$
  select jsonb_build_object(
    'personas', (select count(*) from public.personas_confianza pc
                 where pc.propietario_id = p.id and pc.estado = 'aceptada'))
  from public.propietarios p
  where p.codigo_tarjeta = upper(p_codigo);
$$;

-- "Le ha pasado algo al dueño" (como mucho 5 por hora)
create or replace function public.avisar_accidente(
  p_codigo text, p_mensaje text default null, p_lugar text default null, p_telefono text default null,
  p_latitud double precision default null, p_longitud double precision default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_propietario uuid;
begin
  select id into v_propietario from public.propietarios where codigo_tarjeta = upper(p_codigo);
  if v_propietario is null then
    raise exception 'TARJETA_NO_VALIDA';
  end if;
  if (select count(*) from public.avisos
      where propietario_id = v_propietario and tipo = 'accidente'
        and creado_en > now() - interval '1 hour') >= 5 then
    raise exception 'DEMASIADOS_AVISOS';
  end if;
  insert into public.avisos (propietario_id, tipo, mensaje, lugar, telefono, latitud, longitud)
  values (v_propietario, 'accidente', left(p_mensaje, 1000), left(p_lugar, 200),
          left(p_telefono, 30), p_latitud, p_longitud);
end;
$$;


-- ---------- 7. PERMISOS DE LAS FUNCIONES ----------
revoke execute on function public.generar_codigo() from public, anon;
grant  execute on function public.generar_codigo() to authenticated;  -- se usa al crear mascotas
revoke execute on function public.es_foto_publica(text) from public;
grant  execute on function public.es_foto_publica(text) to anon, authenticated;
revoke execute on function public.ver_placa(text) from public;
grant  execute on function public.ver_placa(text) to anon, authenticated;
revoke execute on function public.registrar_escaneo(text) from public;
grant  execute on function public.registrar_escaneo(text) to anon, authenticated;
revoke execute on function public.avisar_encontrada(text, text, text, double precision, double precision) from public;
grant  execute on function public.avisar_encontrada(text, text, text, double precision, double precision) to anon, authenticated;
revoke execute on function public.ver_tarjeta(text) from public;
grant  execute on function public.ver_tarjeta(text) to anon, authenticated;
revoke execute on function public.avisar_accidente(text, text, text, text, double precision, double precision) from public;
grant  execute on function public.avisar_accidente(text, text, text, text, double precision, double precision) to anon, authenticated;
