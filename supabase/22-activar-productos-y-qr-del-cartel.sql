-- =====================================================================
-- 22. ACTIVAR PRODUCTOS FÍSICOS Y QR DE LA PLACA PARA PUERTA
--
-- Productos físicos (Colección AlertaPatas): cada placa, tarjeta o placa para puerta sale de
-- fábrica con un código único que todavía no es de nadie (tabla codigos_fisicos, los genera
-- Jon desde el panel de administración). Llevan el QR de siempre:
--   placa para mascota → alertapatas.es/p/CODIGO
--   tarjeta / llavero  → alertapatas.es/t/CODIGO
--   placa para puerta  → alertapatas.es/c/CODIGO
-- La primera vez que alguien lo escanea, la web dice «Esta placa aún no está activada» y su
-- dueño la activa en un minuto: entra en su cuenta y (si es una placa) elige la mascota.
-- Después funciona igual que los códigos que ya tiene cada mascota y cada cuenta.
--
-- Placa para puerta: cada cuenta tiene su código (propietarios.codigo_cartel) y elige qué
-- hace su QR (propietarios.cartel_qr):
--   'ninguno'  → el PDF sale sin QR
--   'avisar'   → quien lo escanea solo ve el botón «Avisar a su familia» (por defecto)
--   'cuidados' → además ve los cuidados marcados como públicos de cada mascota
-- Entre 'avisar' y 'cuidados' se cambia sin reimprimir. El aviso de la puerta («casa») llega
-- a la vez al dueño, a los demás propietarios y a todos sus contactos de confianza.
--
-- Se puede ejecutar varias veces sin problema. Va después del 21. Después, redesplegar enviar-aviso.
-- =====================================================================

-- ---------- 1. Códigos de los productos físicos ----------
create table if not exists public.codigos_fisicos (
  codigo        text primary key,
  tipo          text not null check (tipo in ('placa', 'tarjeta', 'cartel')),
  lote          text not null default '',
  creado_en     timestamptz not null default now(),
  activado_en   timestamptz,
  usuario_id    uuid references public.propietarios (id) on delete set null,
  mascota_id    uuid references public.mascotas (id) on delete set null
);
alter table public.codigos_fisicos enable row level security;
grant select on public.codigos_fisicos to authenticated;
drop policy if exists "Mis productos activados" on public.codigos_fisicos;
create policy "Mis productos activados"
  on public.codigos_fisicos for select to authenticated
  using (usuario_id = (select auth.uid()) or (mascota_id is not null and public.es_mi_mascota(mascota_id::text)));

-- ---------- 2. Placa para puerta: código y qué enseña su QR ----------
alter table public.propietarios add column if not exists codigo_cartel text unique default public.generar_codigo();
update public.propietarios set codigo_cartel = public.generar_codigo() where codigo_cartel is null;
alter table public.propietarios add column if not exists cartel_qr text not null default 'avisar';
alter table public.propietarios drop constraint if exists propietarios_cartel_qr_check;
alter table public.propietarios add constraint propietarios_cartel_qr_check check (cartel_qr in ('ninguno', 'avisar', 'cuidados'));

-- Nuevo tipo de alerta: «casa» (alguien ha escaneado la placa de la puerta)
alter table public.avisos drop constraint if exists avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('encontrada', 'escaneo', 'accidente', 'confianza_baja', 'casa'));

drop trigger if exists al_crear_aviso_enviar_email on public.avisos;
create trigger al_crear_aviso_enviar_email
  after insert on public.avisos
  for each row
  when (new.tipo in ('encontrada', 'accidente', 'casa'))
  execute function public.avisar_por_email();

-- Los contactos de confianza ven las alertas de la puerta (igual que antes las de la tarjeta)
drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos"
  on public.avisos for select to authenticated
  using (
    propietario_id = (select auth.uid())
    or (mascota_id is not null and public.es_mi_mascota(mascota_id::text))
    or (tipo = 'accidente' and public.me_han_avisado(id))
    or (tipo = 'casa' and public.es_de_confianza(propietario_id::text))
    or (tipo in ('encontrada', 'escaneo') and mascota_id is not null and public.cuido_de_mascota(mascota_id::text))
  );

-- ---------- 3. De código escaneado a código de siempre ----------
-- Si el código es de un producto físico activado, devuelve el código de la mascota / la cuenta.
-- Si no, lo devuelve tal cual (los códigos de los PDF siguen funcionando igual).
create or replace function public.codigo_real(p_codigo text, p_tipo text)
returns text
language sql
stable security definer set search_path = ''
as $$
  select coalesce(
    (select case p_tipo
              when 'placa' then (select m.codigo_placa from public.mascotas m where m.id = f.mascota_id)
              when 'tarjeta' then (select p.codigo_tarjeta from public.propietarios p where p.id = f.usuario_id)
              when 'cartel' then (select p.codigo_cartel from public.propietarios p where p.id = f.usuario_id)
            end
     from public.codigos_fisicos f
     where f.codigo = upper(p_codigo) and f.tipo = p_tipo and f.activado_en is not null),
    upper(p_codigo));
$$;
revoke execute on function public.codigo_real(text, text) from public, anon, authenticated;

-- ¿Es un producto físico sin activar? (la web lo usa para enseñar «Actívala»)
create or replace function public.estado_codigo(p_codigo text)
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object('tipo', tipo, 'activado', activado_en is not null)
  from public.codigos_fisicos where codigo = upper(p_codigo);
$$;
grant execute on function public.estado_codigo(text) to anon, authenticated;

-- ---------- 4. Activar un producto ----------
create or replace function public.activar_codigo(p_codigo text, p_mascota uuid default null)
returns text
language plpgsql
security definer set search_path = ''
as $$
declare
  f public.codigos_fisicos;
begin
  if auth.uid() is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  select * into f from public.codigos_fisicos where codigo = upper(p_codigo) for update;
  if f.codigo is null then raise exception 'CODIGO_NO_VALIDO'; end if;
  if f.activado_en is not null then raise exception 'YA_ACTIVADO'; end if;
  if f.tipo = 'placa' then
    if p_mascota is null or not public.es_mi_mascota(p_mascota::text) then raise exception 'ELIGE_MASCOTA'; end if;
    update public.codigos_fisicos set activado_en = now(), usuario_id = auth.uid(), mascota_id = p_mascota where codigo = f.codigo;
  else
    update public.codigos_fisicos set activado_en = now(), usuario_id = auth.uid() where codigo = f.codigo;
  end if;
  return f.tipo;
end;
$$;
revoke execute on function public.activar_codigo(text, uuid) from public, anon;
grant execute on function public.activar_codigo(text, uuid) to authenticated;

-- ---------- 5. Generar códigos para fabricar (solo administración) ----------
create or replace function public.admin_generar_codigos(p_tipo text, p_cantidad int, p_lote text default '')
returns setof text
language plpgsql
security definer set search_path = ''
as $$
declare
  v text;
  i int := 0;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_tipo not in ('placa', 'tarjeta', 'cartel') or p_cantidad not between 1 and 1000 then raise exception 'DATOS_NO_VALIDOS'; end if;
  while i < p_cantidad loop
    v := public.generar_codigo();
    -- que no coincida con ningún código que ya exista
    if not exists (select 1 from public.codigos_fisicos where codigo = v)
       and not exists (select 1 from public.mascotas where codigo_placa = v)
       and not exists (select 1 from public.propietarios where codigo_tarjeta = v or codigo_cartel = v) then
      insert into public.codigos_fisicos (codigo, tipo, lote) values (v, p_tipo, left(coalesce(p_lote, ''), 60));
      i := i + 1;
      return next v;
    end if;
  end loop;
end;
$$;
revoke execute on function public.admin_generar_codigos(text, int, text) from public, anon;
grant execute on function public.admin_generar_codigos(text, int, text) to authenticated;

-- ---------- 6. Las páginas de la placa y la tarjeta aceptan también los códigos físicos ----------
create or replace function public.ver_placa(p_codigo text)
returns jsonb
language plpgsql
stable security definer set search_path = ''
as $$
declare
  m public.mascotas;
  tel text;
  datos jsonb := '[]'::jsonb;
  campo text;
  valor text;
  con_marca boolean;
begin
  select * into m from public.mascotas where codigo_placa = public.codigo_real(p_codigo, 'placa');
  if not found then
    return null;
  end if;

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

  con_marca := exists (select 1 from jsonb_array_elements(m.fotos) f where f ? 'perfil');

  return jsonb_build_object(
    'nombre', m.nombre,
    'especie', m.especie,
    'modo_perdida', m.modo_perdida,
    'perdida_desde', case when m.modo_perdida then m.perdida_desde end,
    'mensaje_perdida', case when m.modo_perdida then m.mensaje_perdida end,
    'zona', case when m.modo_perdida and m.zona_latitud is not null
                 then jsonb_build_object('latitud', round(m.zona_latitud::numeric, 4),
                                         'longitud', round(m.zona_longitud::numeric, 4), 'radio_m', 500) end,
    'telefono', tel,
    'datos', datos,
    'extras', coalesce((select jsonb_agg(jsonb_build_object('nombre', e ->> 'nombre', 'valor', e ->> 'valor'))
                        from jsonb_array_elements(m.campos_extra) e
                        where e ->> 'visibilidad' = 'todos'), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object('ruta', f ->> 'ruta', 'descripcion', f ->> 'descripcion',
                                                           'tipo', f ->> 'tipo',
                                                           'principal', case when con_marca
                                                                             then coalesce((f ->> 'perfil')::boolean, false)
                                                                             else n = 1 end) order by n)
                       from jsonb_array_elements(m.fotos) with ordinality as x(f, n)
                       where f ->> 'visibilidad' = 'todos'), '[]'::jsonb)
  );
end;
$$;

create or replace function public.registrar_escaneo(p_codigo text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  m public.mascotas;
begin
  select * into m from public.mascotas where codigo_placa = public.codigo_real(p_codigo, 'placa');
  if not found then
    return;
  end if;
  perform public.apuntar('escaneo_placa', case when m.modo_perdida then 'en_busqueda' else 'en_casa' end);
  if not m.modo_perdida then
    return;
  end if;
  if exists (select 1 from public.avisos
             where mascota_id = m.id and tipo = 'escaneo'
               and creado_en > now() - make_interval(mins => public.ajuste('placa_minutos_entre_escaneos', 10)::int)) then
    return;
  end if;
  insert into public.avisos (propietario_id, mascota_id, tipo)
  values (m.propietario_id, m.id, 'escaneo');
end;
$$;

create or replace function public.avisar_encontrada(p_codigo text, p_mensaje text default null, p_telefono text default null,
                                                    p_latitud double precision default null, p_longitud double precision default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  m public.mascotas;
begin
  select * into m from public.mascotas where codigo_placa = public.codigo_real(p_codigo, 'placa');
  if not found then
    raise exception 'PLACA_NO_VALIDA';
  end if;
  if (select count(*) from public.avisos
      where mascota_id = m.id and tipo = 'encontrada'
        and creado_en > now() - interval '1 hour') >= public.ajuste('placa_avisos_hora_max', 10) then
    raise exception 'DEMASIADOS_AVISOS';
  end if;
  insert into public.avisos (propietario_id, mascota_id, tipo, mensaje, telefono, latitud, longitud)
  values (m.propietario_id, m.id, 'encontrada',
          left(p_mensaje, 1000), left(p_telefono, 30), p_latitud, p_longitud);
end;
$$;

create or replace function public.ver_tarjeta(p_codigo text)
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'personas', (select count(*) from public.personas_confianza pc
                 where pc.propietario_id = p.id and pc.estado = 'aceptada'))
  from public.propietarios p
  where p.codigo_tarjeta = public.codigo_real(p_codigo, 'tarjeta');
$$;

create or replace function public.avisar_accidente(p_codigo text, p_mensaje text default null, p_lugar text default null,
                                                   p_telefono text default null, p_latitud double precision default null,
                                                   p_longitud double precision default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_propietario uuid;
begin
  select id into v_propietario from public.propietarios where codigo_tarjeta = public.codigo_real(p_codigo, 'tarjeta');
  if v_propietario is null then
    raise exception 'TARJETA_NO_VALIDA';
  end if;
  if (select count(*) from public.avisos
      where propietario_id = v_propietario and tipo = 'accidente'
        and creado_en > now() - interval '1 hour') >= public.ajuste('tarjeta_avisos_hora_max', 5) then
    raise exception 'DEMASIADOS_AVISOS';
  end if;
  insert into public.avisos (propietario_id, tipo, mensaje, lugar, telefono, latitud, longitud)
  values (v_propietario, 'accidente', left(p_mensaje, 1000), left(p_lugar, 200),
          left(p_telefono, 30), p_latitud, p_longitud);
end;
$$;

-- ---------- 7. La página de la placa para puerta (/c/CODIGO) ----------
create or replace function public.ver_cartel(p_codigo text)
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'mostrar', p.cartel_qr,
    'mascotas', case when p.cartel_qr = 'cuidados' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'nombre', m.nombre, 'especie', m.especie,
        'datos', (select coalesce(jsonb_agg(jsonb_build_object('campo', c, 'valor', to_jsonb(m) ->> c)), '[]'::jsonb)
                  from unnest(array['alergias', 'medicacion', 'dieta', 'cuidados', 'veterinario_nombre', 'veterinario_telefono']) c
                  where m.visibilidad ->> c = 'todos' and coalesce(to_jsonb(m) ->> c, '') <> '')) order by m.creado_en)
      from public.mascotas m
      where m.propietario_id = p.id
         or exists (select 1 from public.mascota_propietarios x where x.mascota_id = m.id and x.usuario_id = p.id)), '[]'::jsonb)
    else '[]'::jsonb end)
  from public.propietarios p
  where p.codigo_cartel = public.codigo_real(p_codigo, 'cartel') and p.cartel_qr <> 'ninguno';
$$;
grant execute on function public.ver_cartel(text) to anon, authenticated;

create or replace function public.avisar_casa(p_codigo text, p_mensaje text default null, p_telefono text default null,
                                              p_latitud double precision default null, p_longitud double precision default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_propietario uuid;
begin
  select id into v_propietario from public.propietarios
  where codigo_cartel = public.codigo_real(p_codigo, 'cartel') and cartel_qr <> 'ninguno';
  if v_propietario is null then raise exception 'CARTEL_NO_VALIDO'; end if;
  if (select count(*) from public.avisos
      where propietario_id = v_propietario and tipo = 'casa'
        and creado_en > now() - interval '1 hour') >= public.ajuste('tarjeta_avisos_hora_max', 5) then
    raise exception 'DEMASIADOS_AVISOS';
  end if;
  insert into public.avisos (propietario_id, tipo, mensaje, telefono, latitud, longitud)
  values (v_propietario, 'casa', left(p_mensaje, 1000), left(p_telefono, 30), p_latitud, p_longitud);
end;
$$;
grant execute on function public.avisar_casa(text, text, text, double precision, double precision) to anon, authenticated;

grant select on public.codigos_fisicos to service_role;
