-- 62 · V2: denuncias autenticadas y moderación de la difusión, sin invalidar placas físicas.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.admin_resumen_v2()') is null then raise exception 'Aplica primero la migración 61'; end if;
end $$;
alter table public.mascotas add column difusion_bloqueada_en timestamptz;
create table public.denuncias_busqueda_v2(
  id uuid primary key default gen_random_uuid(),
  mascota_id uuid not null references public.mascotas(id) on delete cascade,
  reportante_id uuid references auth.users(id) on delete set null,
  perdida_desde timestamptz not null,
  motivo text not null check(motivo in ('falsa','contenido','datos','otra')),
  creada_en timestamptz not null default now(),
  resuelta_en timestamptz,
  unique(mascota_id,reportante_id,perdida_desde)
);
create index on public.denuncias_busqueda_v2(reportante_id,creada_en);
alter table public.denuncias_busqueda_v2 enable row level security;
revoke all on public.denuncias_busqueda_v2 from public,anon,authenticated;

create function public.denunciar_busqueda_v2(p_codigo text,p_motivo text)
returns boolean language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); m public.mascotas;
begin
  if yo is null or not exists(select 1 from auth.users u where u.id=yo and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false))
    then raise exception 'DENUNCIA_CONFIRMA_EMAIL'; end if;
  if p_motivo is null or p_motivo not in ('falsa','contenido','datos','otra') then raise exception 'DENUNCIA_MOTIVO'; end if;
  select * into m from public.mascotas where codigo_placa=public.codigo_real(p_codigo,'placa');
  if not found or not m.modo_perdida or m.perdida_desde is null then raise exception 'DENUNCIA_NO_DISPONIBLE'; end if;
  if public.es_mi_mascota(m.id::text) then raise exception 'DENUNCIA_PROPIA'; end if;
  perform pg_advisory_xact_lock(hashtextextended('denuncia-busqueda:'||yo::text,0));
  -- Un reintento de la misma denuncia no consume otra cuota.
  if exists(select 1 from public.denuncias_busqueda_v2 d where d.mascota_id=m.id and d.reportante_id=yo and d.perdida_desde=m.perdida_desde) then return true; end if;
  if (select count(*) from public.denuncias_busqueda_v2 d where d.reportante_id=yo and d.creada_en>now()-interval '24 hours')>=3
    then raise exception 'DENUNCIA_LIMITE'; end if;
  insert into public.denuncias_busqueda_v2(mascota_id,reportante_id,perdida_desde,motivo)
  values(m.id,yo,m.perdida_desde,p_motivo);
  return true;
end $$;
create function public.admin_denuncias_busqueda_v2()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.pendientes desc,x.bloqueada desc,x.ultima desc) from (
    select m.id,m.nombre,m.codigo_compartir as codigo,(m.difusion_bloqueada_en is not null) as bloqueada,
      m.modo_perdida,
      count(d.id) filter(where d.resuelta_en is null) as pendientes,
      max(d.creada_en) as ultima,
      coalesce(jsonb_agg(d.motivo) filter(where d.id is not null and d.resuelta_en is null),'[]'::jsonb) as motivos
    from public.mascotas m left join public.denuncias_busqueda_v2 d on d.mascota_id=m.id
    group by m.id
    having m.difusion_bloqueada_en is not null or count(d.id) filter(where d.resuelta_en is null)>0
    order by pendientes desc,bloqueada desc,ultima desc limit 100
  ) x),'[]'::jsonb);
end $$;
create function public.admin_moderar_busqueda_v2(p_mascota uuid,p_accion text)
returns boolean language plpgsql security definer set search_path='' as $$
declare m public.mascotas;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_accion is null or p_accion not in ('retirar','restaurar','descartar') then raise exception 'DENUNCIA_ACCION'; end if;
  select * into m from public.mascotas where id=p_mascota for update;
  if not found then return false; end if;
  if p_accion='retirar' then
    update public.mascotas set difusion_bloqueada_en=coalesce(difusion_bloqueada_en,now()) where id=m.id;
  elsif p_accion='restaurar' then
    update public.mascotas set difusion_bloqueada_en=null where id=m.id;
  end if;
  update public.denuncias_busqueda_v2 set resuelta_en=now() where mascota_id=m.id and resuelta_en is null;
  return true;
end $$;
revoke all on function public.denunciar_busqueda_v2(text,text),public.admin_denuncias_busqueda_v2(),
  public.admin_moderar_busqueda_v2(uuid,text) from public,anon,authenticated;
grant execute on function public.denunciar_busqueda_v2(text,text),public.admin_denuncias_busqueda_v2(),
  public.admin_moderar_busqueda_v2(uuid,text) to authenticated;

-- Prevenir otra difusión de la mascota retirada, conservar búsqueda y avisos privados.
create function public.impedir_difusion_retirada_v2()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='UPDATE' and old.difusion_bloqueada_en is not null and new.difusion_bloqueada_en is not null
    and new.modo_perdida and new.avisar_comunidad and new.busqueda_latitud is not null and new.busqueda_longitud is not null
    and (not old.modo_perdida or not old.avisar_comunidad
      or new.busqueda_latitud is distinct from old.busqueda_latitud or new.busqueda_longitud is distinct from old.busqueda_longitud)
    then raise exception 'DIFUSION_RETIRADA'; end if;
  return new;
end $$;
revoke all on function public.impedir_difusion_retirada_v2() from public,anon,authenticated;
create trigger al_impedir_difusion_retirada_v2 before update on public.mascotas
for each row execute function public.impedir_difusion_retirada_v2();

create or replace function public.codigo_real(p_codigo text,p_tipo text)
returns text language sql stable security definer set search_path='' as $$
  select case when exists(select 1 from public.codigos_digitales_retirados_v2 where codigo=upper(p_codigo))
    then null
    when p_tipo='placa' and exists(select 1 from public.mascotas where codigo_compartir=upper(p_codigo) and difusion_bloqueada_en is not null) then null
    when exists(select 1 from public.codigos_fisicos where codigo=upper(p_codigo))
    then (select case f.tipo
      when 'placa' then (select m.codigo_placa from public.mascotas m where m.id=f.mascota_id)
      when 'tarjeta' then (select p.codigo_tarjeta from public.propietarios p where p.id=f.usuario_id)
      when 'cartel' then (select p.codigo_cartel from public.propietarios p where p.id=f.usuario_id)
      end from public.codigos_fisicos f
      where f.codigo=upper(p_codigo) and f.tipo=p_tipo and f.activado_en is not null and f.revocado_en is null)
    else coalesce(case when p_tipo='placa' then
      (select m.codigo_placa from public.mascotas m where m.codigo_compartir=upper(p_codigo)) end, upper(p_codigo))
    end;
$$;


create or replace function public.preparar_alerta_comunidad(p_mascota_id uuid)
returns table (usuario_id uuid, por_email boolean, por_movil boolean, distancia_km real)
language plpgsql
security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  m public.mascotas;
  v_tope_dia int := public.ajuste('comunidad_alertas_dia_max', 10)::int;
  v_max_personas int := public.ajuste('comunidad_personas_por_busqueda', 1000)::int;
begin
  select * into m from public.mascotas where id = p_mascota_id;
  if not found or not m.modo_perdida or not m.avisar_comunidad
     or m.busqueda_latitud is null or m.perdida_desde is null or m.difusion_bloqueada_en is not null then
    return;
  end if;

  return query
  with dentro as (   -- la zona más cercana de cada miembro que tiene la mascota dentro
    select z.usuario_id,
           min(public.distancia_km(z.latitud, z.longitud, m.busqueda_latitud, m.busqueda_longitud)) as km
    from public.comunidad_zonas z
    where public.distancia_km(z.latitud, z.longitud, m.busqueda_latitud, m.busqueda_longitud) <= z.radio_km
    group by z.usuario_id
  ), cerca as (
    select d.usuario_id, c.por_email, c.por_movil, d.km
    from dentro d
    join public.comunidad_miembros c on c.usuario_id = d.usuario_id
    where c.activo and (c.por_email or c.por_movil)
      and d.usuario_id <> m.propietario_id
      and not exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=d.usuario_id)
      and not exists(select 1 from public.contactos_vigentes_mascota_v2(m.id) pc
        where pc.usuario_id=d.usuario_id or (pc.usuario_id is null and exists(
          select 1 from auth.users u where u.id=d.usuario_id and u.email_confirmed_at is not null
            and lower(btrim(u.email))=lower(btrim(pc.email)))))
      and (select count(*) from public.alertas_comunidad a
           where a.usuario_id = d.usuario_id and a.enviada_en > now() - interval '24 hours')
          < least(c.max_al_dia, v_tope_dia)
  ), nuevos as (
    insert into public.alertas_comunidad (mascota_id, usuario_id, perdida_desde, distancia_km)
    select m.id, c.usuario_id, m.perdida_desde, c.km::real
    from cerca c
    order by c.km,c.usuario_id
    limit v_max_personas
    on conflict (mascota_id, usuario_id, perdida_desde) do nothing
    returning alertas_comunidad.usuario_id, alertas_comunidad.distancia_km
  )
  select n.usuario_id, c.por_email, c.por_movil, n.distancia_km
  from nuevos n join cerca c on c.usuario_id = n.usuario_id;
end;
$$;

create or replace function public.preparar_alerta_en_casa(p_mascota_id uuid, p_perdida_desde timestamptz)
returns table (usuario_id uuid, por_email boolean, por_movil boolean)
language plpgsql
security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if exists (select 1 from public.mascotas where id = p_mascota_id and (modo_perdida or difusion_bloqueada_en is not null)) then
    return;   -- sigue en búsqueda: no hay buena noticia todavía
  end if;
  return query
  with avisados as (
    update public.alertas_comunidad a set en_casa_en = now()
    where a.mascota_id = p_mascota_id and a.perdida_desde = p_perdida_desde and a.en_casa_en is null
    returning a.usuario_id
  )
  select v.usuario_id, v.por_email, v.por_movil
  from avisados x join public.comunidad_miembros v on v.usuario_id = x.usuario_id
  where v.activo
    and not exists(select 1 from public.mascotas m where m.id=p_mascota_id and m.propietario_id=v.usuario_id)
    and not exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=p_mascota_id and mp.usuario_id=v.usuario_id)
    and not exists(select 1 from public.contactos_vigentes_mascota_v2(p_mascota_id) pc
      where pc.usuario_id=v.usuario_id or (pc.usuario_id is null and exists(
        select 1 from auth.users u where u.id=v.usuario_id and u.email_confirmed_at is not null
          and lower(btrim(u.email))=lower(btrim(pc.email)))));

end;
$$;

create or replace function public.mascotas_en_busqueda()
returns jsonb
language sql
stable
security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'nombre', m.nombre,
           'especie', m.especie,
           'codigo', m.codigo_compartir,
           'desde', m.perdida_desde,
           'latitud', round(m.zona_latitud::numeric, 3),
           'longitud', round(m.zona_longitud::numeric, 3),
           'foto', (select f ->> 'ruta' from jsonb_array_elements(m.fotos) f
                    where (f ->> 'perfil')::boolean and f ->> 'visibilidad' = 'todos' limit 1)
         ) order by m.perdida_desde desc), '[]'::jsonb)
  from (
    select * from public.mascotas
    where modo_perdida and avisar_comunidad and difusion_bloqueada_en is null
      and zona_latitud is not null and zona_longitud is not null
      and perdida_desde > now() - interval '30 days'
    order by perdida_desde desc
    limit 300
  ) m;
$$;
revoke execute on function public.mascotas_en_busqueda() from public;
grant execute on function public.mascotas_en_busqueda() to anon, authenticated;

commit;
