-- =====================================================================
-- 21. VARIOS PROPIETARIOS POR MASCOTA (mismo acceso para todos)
--
-- Una mascota puede tener más de un propietario (pareja, familia…). Todos pueden ver y
-- cambiar su ficha, sus fotos, el modo búsqueda y sus alertas, y marcarla para sus propios
-- contactos de confianza. Cada propietario tiene SU tarjeta de emergencia y SUS contactos.
--   · mascotas.propietario_id sigue siendo quien la creó (el «titular»).
--   · mascota_propietarios guarda a los demás propietarios.
--   · invitaciones_propietario: el enlace propietario.html?c=CODIGO para unirse (con cuenta).
-- Si el titular borra su cuenta o deja la mascota, pasa al propietario más antiguo
-- (la mascota no se pierde para los demás).
-- Se puede ejecutar varias veces sin problema. Va después del 20.
-- =====================================================================

create table if not exists public.mascota_propietarios (
  mascota_id  uuid not null references public.mascotas (id) on delete cascade,
  usuario_id  uuid not null references public.propietarios (id) on delete cascade,
  creado_en   timestamptz not null default now(),
  primary key (mascota_id, usuario_id)
);
create index if not exists mascota_propietarios_usuario_idx on public.mascota_propietarios (usuario_id);

create table if not exists public.invitaciones_propietario (
  codigo       text primary key default replace(gen_random_uuid()::text, '-', ''),
  mascota_id   uuid not null references public.mascotas (id) on delete cascade,
  invitado_por uuid not null default auth.uid() references public.propietarios (id) on delete cascade,
  nombre       text not null check (char_length(nombre) between 1 and 80),   -- a quién se invita (para reconocerla en la lista)
  creado_en    timestamptz not null default now(),
  aceptada_en  timestamptz,
  usuario_id   uuid references public.propietarios (id) on delete set null
);
create index if not exists invitaciones_propietario_mascota_idx on public.invitaciones_propietario (mascota_id);

-- ---------- 1. ¿Es mía esta mascota? (titular o propietario) ----------
create or replace function public.es_mi_mascota(p_mascota text)
returns boolean
language sql
stable security definer set search_path = ''
as $$
  select exists (select 1 from public.mascotas where id::text = p_mascota and propietario_id = (select auth.uid()))
      or exists (select 1 from public.mascota_propietarios where mascota_id::text = p_mascota and usuario_id = (select auth.uid()));
$$;
grant execute on function public.es_mi_mascota(text) to authenticated;

-- ¿Compartimos alguna mascota? (para ver el nombre del otro propietario)
create or replace function public.comparto_mascota_con(p_otro uuid)
returns boolean
language sql
stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.mascotas m
    where (m.propietario_id = p_otro or exists (select 1 from public.mascota_propietarios x where x.mascota_id = m.id and x.usuario_id = p_otro))
      and public.es_mi_mascota(m.id::text));
$$;
grant execute on function public.comparto_mascota_con(uuid) to authenticated;

-- ---------- 2. Reglas de acceso ----------
alter table public.mascota_propietarios enable row level security;
grant select, delete on public.mascota_propietarios to authenticated;
drop policy if exists "Ver los propietarios de mis mascotas" on public.mascota_propietarios;
create policy "Ver los propietarios de mis mascotas"
  on public.mascota_propietarios for select to authenticated
  using (usuario_id = (select auth.uid()) or public.es_mi_mascota(mascota_id::text));
drop policy if exists "Quitar propietarios de mis mascotas" on public.mascota_propietarios;
create policy "Quitar propietarios de mis mascotas"
  on public.mascota_propietarios for delete to authenticated
  using (public.es_mi_mascota(mascota_id::text));

alter table public.invitaciones_propietario enable row level security;
grant select, insert, delete on public.invitaciones_propietario to authenticated;
drop policy if exists "Invitaciones de mis mascotas" on public.invitaciones_propietario;
create policy "Invitaciones de mis mascotas"
  on public.invitaciones_propietario for all to authenticated
  using (public.es_mi_mascota(mascota_id::text))
  with check (invitado_por = (select auth.uid()) and public.es_mi_mascota(mascota_id::text));

-- Mascotas: ver, cambiar y borrar si es tuya (titular o propietario). Añadir, solo como titular.
drop policy if exists "Ver mis mascotas" on public.mascotas;
create policy "Ver mis mascotas"
  on public.mascotas for select to authenticated
  using (public.es_mi_mascota(id::text));
drop policy if exists "Cambiar mis mascotas" on public.mascotas;
create policy "Cambiar mis mascotas"
  on public.mascotas for update to authenticated
  using (public.es_mi_mascota(id::text))
  with check (public.es_mi_mascota(id::text));
drop policy if exists "Borrar mis mascotas" on public.mascotas;
create policy "Borrar mis mascotas"
  on public.mascotas for delete to authenticated
  using (public.es_mi_mascota(id::text));

-- Cada propietario puede marcar la mascota para SUS contactos de confianza
drop policy if exists "Confiar una mascota" on public.confianza_mascotas;
create policy "Confiar una mascota"
  on public.confianza_mascotas for insert to authenticated
  with check (public.persona_es_mia(persona_id) and public.es_mi_mascota(mascota_id::text));

-- Alertas de la mascota (la han encontrado, han escaneado su placa…): las ven todos sus propietarios
drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos"
  on public.avisos for select to authenticated
  using (
    propietario_id = (select auth.uid())
    or (mascota_id is not null and public.es_mi_mascota(mascota_id::text))
    or (tipo = 'accidente' and public.me_han_avisado(id))
    or (tipo in ('encontrada', 'escaneo') and mascota_id is not null and public.cuido_de_mascota(mascota_id::text))
  );

-- El nombre de los demás propietarios
drop policy if exists "Ver a quien comparte mascota conmigo" on public.propietarios;
create policy "Ver a quien comparte mascota conmigo"
  on public.propietarios for select to authenticated
  using (public.comparto_mascota_con(id));

-- Fotos: están en la carpeta de quien las subió (USUARIO/MASCOTA/foto.jpg). Todos los
-- propietarios de la mascota las ven y las pueden borrar (subir, cada uno en su carpeta).
drop policy if exists "Ver fotos de mis mascotas" on storage.objects;
create policy "Ver fotos de mis mascotas"
  on storage.objects for select to authenticated
  using (bucket_id = 'fotos-mascotas' and (storage.foldername(name))[2] is not null
         and public.es_mi_mascota((storage.foldername(name))[2]));
drop policy if exists "Borrar fotos de mis mascotas" on storage.objects;
create policy "Borrar fotos de mis mascotas"
  on storage.objects for delete to authenticated
  using (bucket_id = 'fotos-mascotas' and (storage.foldername(name))[2] is not null
         and public.es_mi_mascota((storage.foldername(name))[2]));

-- ---------- 3. Invitar y unirse ----------
create or replace function public.ver_invitacion_propietario(p_codigo text)
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object('invita', p.nombre, 'nombre', i.nombre, 'mascota', m.nombre,
                            'especie', m.especie, 'aceptada', i.aceptada_en is not null)
  from public.invitaciones_propietario i
  join public.mascotas m on m.id = i.mascota_id
  join public.propietarios p on p.id = i.invitado_por
  where i.codigo = p_codigo;
$$;
grant execute on function public.ver_invitacion_propietario(text) to anon, authenticated;

create or replace function public.aceptar_invitacion_propietario(p_codigo text)
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  v public.invitaciones_propietario;
begin
  if auth.uid() is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  select * into v from public.invitaciones_propietario where codigo = p_codigo and aceptada_en is null for update;
  if v.codigo is null then raise exception 'INVITACION_NO_VALIDA'; end if;
  if public.es_mi_mascota(v.mascota_id::text) then raise exception 'YA_ES_TU_MASCOTA'; end if;
  insert into public.mascota_propietarios (mascota_id, usuario_id) values (v.mascota_id, auth.uid())
  on conflict do nothing;
  update public.invitaciones_propietario set aceptada_en = now(), usuario_id = auth.uid() where codigo = p_codigo;
  return v.mascota_id;
end;
$$;
revoke execute on function public.aceptar_invitacion_propietario(text) from public, anon;
grant execute on function public.aceptar_invitacion_propietario(text) to authenticated;

-- ---------- 4. Dejar de ser propietario (la mascota sigue para los demás) ----------
-- Pasa la mascota al propietario más antiguo si quien se va es el titular.
create or replace function public.pasar_mascota(p_mascota uuid, p_quien uuid)
returns boolean
language plpgsql
security definer set search_path = ''
as $$
declare
  v_siguiente uuid;
begin
  select usuario_id into v_siguiente from public.mascota_propietarios
  where mascota_id = p_mascota and usuario_id <> p_quien order by creado_en limit 1;
  if v_siguiente is null then return false; end if;
  update public.mascotas set propietario_id = v_siguiente where id = p_mascota and propietario_id = p_quien;
  delete from public.mascota_propietarios where mascota_id = p_mascota and usuario_id = v_siguiente;
  return true;
end;
$$;
revoke execute on function public.pasar_mascota(uuid, uuid) from public, anon, authenticated;

create or replace function public.dejar_mascota(p_mascota uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_yo uuid := auth.uid();
begin
  if not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if exists (select 1 from public.mascotas where id = p_mascota and propietario_id = v_yo) then
    if not public.pasar_mascota(p_mascota, v_yo) then raise exception 'ERES_EL_UNICO_PROPIETARIO'; end if;
  else
    delete from public.mascota_propietarios where mascota_id = p_mascota and usuario_id = v_yo;
  end if;
  -- Tus contactos de confianza dejan de cuidar de ella (los de los demás siguen)
  delete from public.confianza_mascotas cm using public.personas_confianza pc
  where cm.persona_id = pc.id and pc.propietario_id = v_yo and cm.mascota_id = p_mascota;
end;
$$;
revoke execute on function public.dejar_mascota(uuid) from public, anon;
grant execute on function public.dejar_mascota(uuid) to authenticated;

-- Al borrar una cuenta, sus mascotas compartidas pasan al siguiente propietario
create or replace function public.pasar_mascotas_al_borrar()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v record;
begin
  for v in select id from public.mascotas where propietario_id = old.id loop
    perform public.pasar_mascota(v.id, old.id);
  end loop;
  return old;
end;
$$;
revoke execute on function public.pasar_mascotas_al_borrar() from public, anon, authenticated;
drop trigger if exists al_borrar_propietario_pasar_mascotas on public.propietarios;
create trigger al_borrar_propietario_pasar_mascotas
  before delete on public.propietarios
  for each row execute function public.pasar_mascotas_al_borrar();

-- ---------- 5. Funciones que comprobaban «la mascota es mía» ----------
create or replace function public.registrar_fin_busqueda(p_mascota_id uuid, p_volvio boolean)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  if not public.es_mi_mascota(p_mascota_id::text) then
    return;
  end if;
  perform public.apuntar('busqueda_resultado', case when p_volvio then 'volvio' else 'otro' end);
end;
$$;

-- enviar-aviso necesita leer los propietarios de cada mascota
grant select on public.mascota_propietarios to service_role;
