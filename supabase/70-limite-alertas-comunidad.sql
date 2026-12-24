-- 70: límite de alertas a la Comunidad por cuenta, contra abusos y búsquedas falsas.
--   · Cada cuenta puede alertar a la Comunidad de 3 búsquedas cada 30 días (se cambia en el panel).
--   · Desde la siguiente, la búsqueda funciona igual, pero la alerta a la Comunidad espera a que la
--     apruebe la administración, que recibe un aviso.
--   · Mover la zona de una búsqueda ya avisada no cuenta como otra. Sigue el tope de 3 en 24 horas.
--   · Menos emails a la Comunidad: la notificación tiene preferencia, con un máximo de 200 emails por
--     búsqueda (se cambia en el panel), y «ya está en casa» se envía solo como notificación.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 69 y ANTES de publicar la web. Se puede repetir.
begin;

insert into public.ajustes (clave, valor, minimo, maximo, nombre, explicacion, grupo, orden) values
  ('comunidad_busquedas_mes', 3, 1, 100, 'Búsquedas avisadas por cuenta cada 30 días',
   'A partir de este número, la alerta a la Comunidad espera a que la apruebes.', 'Comunidad AlertaPatas', 6),
  ('comunidad_emails_por_busqueda', 200, 0, 5000, 'Emails por búsqueda',
   'Como mucho, a cuántos miembros sin notificaciones (los más cercanos) se envía un email por cada búsqueda.', 'Comunidad AlertaPatas', 7)
on conflict (clave) do nothing;

-- De qué búsqueda fue cada difusión. Las anteriores a este cambio quedan vacías y no cuentan.
alter table public.difusiones_comunidad_v2 add column if not exists mascota_id uuid;
alter table public.difusiones_comunidad_v2 add column if not exists perdida_desde timestamptz;

create table if not exists public.solicitudes_comunidad_v2 (
  id uuid primary key default gen_random_uuid(),
  -- La ficha puede crearse ya en búsqueda: la referencia se comprueba al terminar.
  mascota_id uuid not null references public.mascotas(id) on delete cascade deferrable initially deferred,
  perdida_desde timestamptz not null,
  titular_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  estado text not null default 'pendiente' check (estado in ('pendiente','aprobada','rechazada')),
  creada_en timestamptz not null default now(),
  avisada_en timestamptz,
  resuelta_en timestamptz,
  unique (mascota_id, perdida_desde)
);
create index if not exists solicitudes_comunidad_titular_v2 on public.solicitudes_comunidad_v2(titular_id);
create index if not exists solicitudes_comunidad_actor_v2 on public.solicitudes_comunidad_v2(actor_id);
alter table public.solicitudes_comunidad_v2 enable row level security;
revoke all on public.solicitudes_comunidad_v2 from public, anon, authenticated;
grant select (mascota_id, perdida_desde, estado) on public.solicitudes_comunidad_v2 to authenticated;
drop policy if exists "Ver las solicitudes de mis mascotas" on public.solicitudes_comunidad_v2;
create policy "Ver las solicitudes de mis mascotas" on public.solicitudes_comunidad_v2 for select to authenticated
  using (public.es_mi_mascota(mascota_id::text));

-- Se ejecuta después de «al_cambiar_modo_perdida» (orden alfabético), que pone perdida_desde.
create or replace function public.limitar_difusion_comunidad_v2()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  actor uuid := coalesce(auth.uid(), new.propietario_id);
  persona uuid; confirmada boolean; solicitud text; repetida boolean;
  tope int := public.ajuste('comunidad_busquedas_mes', 3)::int;
begin
  if not new.modo_perdida or not new.avisar_comunidad or new.busqueda_latitud is null or new.busqueda_longitud is null then return new; end if;
  if tg_op='UPDATE' then
    if old.modo_perdida and old.avisar_comunidad
      and new.busqueda_latitud is not distinct from old.busqueda_latitud
      and new.busqueda_longitud is not distinct from old.busqueda_longitud then return new; end if;
  end if;
  if not(new.busqueda_latitud between -90 and 90 and new.busqueda_longitud between -180 and 180) then raise exception 'UBICACION_NO_VALIDA'; end if;

  -- Ambas identidades cuentan, también si se comparte la mascota. Orden fijo.
  for persona in select distinct x from unnest(array[new.propietario_id,actor]) x order by x loop
    perform pg_advisory_xact_lock(hashtextextended('difusion-comunidad:'||persona::text,0));
  end loop;

  -- Mientras espera revisión, o si se rechazó, no se envía nada: tampoco gasta el tope diario.
  select s.estado into solicitud from public.solicitudes_comunidad_v2 s
    where s.mascota_id=new.id and s.perdida_desde=new.perdida_desde;
  if solicitud in ('pendiente','rechazada') then return new; end if;

  for persona in select distinct x from unnest(array[new.propietario_id,actor]) x order by x loop
    select (email_confirmed_at is not null and not coalesce(is_anonymous,false)) into confirmada from auth.users where id=persona;
    if confirmada is distinct from true and exists(
      select 1 from public.difusiones_comunidad_v2 d where d.titular_id=persona or d.actor_id=persona)
      then raise exception 'DIFUSION_CONFIRMA_EMAIL'; end if;
  end loop;

  repetida := solicitud is not null or exists(select 1 from public.difusiones_comunidad_v2 d
    where d.mascota_id=new.id and d.perdida_desde=new.perdida_desde);
  if not repetida then
    for persona in select distinct x from unnest(array[new.propietario_id,actor]) x loop
      if (select count(distinct (d.mascota_id,d.perdida_desde)) from public.difusiones_comunidad_v2 d
        where (d.titular_id=persona or d.actor_id=persona) and d.mascota_id is not null
          and d.creada_en>now()-interval '30 days')>=tope then
        insert into public.solicitudes_comunidad_v2(mascota_id,perdida_desde,titular_id,actor_id)
          values(new.id,new.perdida_desde,new.propietario_id,actor);
        return new;
      end if;
    end loop;
  end if;

  for persona in select distinct x from unnest(array[new.propietario_id,actor]) x loop
    if (select count(*) from public.difusiones_comunidad_v2 d
      where (d.titular_id=persona or d.actor_id=persona) and d.creada_en>now()-interval '24 hours')>=3
      then raise exception 'DIFUSION_LIMITE_DIARIO'; end if;
  end loop;
  insert into public.difusiones_comunidad_v2(titular_id,actor_id,mascota_id,perdida_desde)
    values(new.propietario_id,actor,new.id,new.perdida_desde);
  return new;
end $$;
revoke all on function public.limitar_difusion_comunidad_v2() from public,anon,authenticated;

-- Notificación antes que email: quien tiene un dispositivo con notificaciones no recibe además el
-- email, y los emails de cada búsqueda tienen un máximo, para los miembros más cercanos.
alter table public.alertas_comunidad add column if not exists por_email boolean not null default false;

create or replace function public.emails_libres_comunidad_v2(p_mascota uuid, p_desde timestamptz)
returns integer language sql stable security definer set search_path='' as $$
  select greatest(0, public.ajuste('comunidad_emails_por_busqueda', 200)::int - (select count(*)::int
    from public.alertas_comunidad a where a.mascota_id=p_mascota and a.perdida_desde=p_desde and a.por_email));
$$;
revoke all on function public.emails_libres_comunidad_v2(uuid,timestamptz) from public,anon,authenticated;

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
  v_emails int;   -- los que aún se pueden enviar para esta búsqueda
begin
  select * into m from public.mascotas where id = p_mascota_id;
  if not found or not m.modo_perdida or not m.avisar_comunidad
     or m.busqueda_latitud is null or m.perdida_desde is null or m.difusion_bloqueada_en is not null then
    return;
  end if;
  -- Pendiente de revisión o rechazada (SQL 70): no se avisa a nadie.
  if exists(select 1 from public.solicitudes_comunidad_v2 s
    where s.mascota_id=m.id and s.perdida_desde=m.perdida_desde and s.estado<>'aprobada') then
    return;
  end if;

  v_emails := public.emails_libres_comunidad_v2(m.id, m.perdida_desde);

  return query
  with dentro as (   -- la zona más cercana de cada miembro que tiene la mascota dentro
    select z.usuario_id,
           min(public.distancia_km(z.latitud, z.longitud, m.busqueda_latitud, m.busqueda_longitud)) as km
    from public.comunidad_zonas z
    where public.distancia_km(z.latitud, z.longitud, m.busqueda_latitud, m.busqueda_longitud) <= z.radio_km
    group by z.usuario_id
  ), cerca as (
    select d.usuario_id, d.km, c.por_email,
      c.por_movil and exists(select 1 from public.suscripciones_push s where s.usuario_id=d.usuario_id) as movil
    from dentro d
    join public.comunidad_miembros c on c.usuario_id = d.usuario_id
    where c.activo
      and not exists(select 1 from public.alertas_comunidad y
        where y.mascota_id=m.id and y.usuario_id=d.usuario_id and y.perdida_desde=m.perdida_desde)
      and d.usuario_id <> m.propietario_id
      and not exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=d.usuario_id)
      and not exists(select 1 from public.contactos_vigentes_mascota_v2(m.id) pc
        where pc.usuario_id=d.usuario_id or (pc.usuario_id is null and exists(
          select 1 from auth.users u where u.id=d.usuario_id and u.email_confirmed_at is not null
            and lower(btrim(u.email))=lower(btrim(pc.email)))))
      and (select count(*) from public.alertas_comunidad a
           where a.usuario_id = d.usuario_id and a.enviada_en > now() - interval '24 hours')
          < least(c.max_al_dia, v_tope_dia)
  ), elegidos as (
    select c.usuario_id, c.km, c.movil,
      row_number() over (partition by c.movil order by c.km, c.usuario_id) as orden
    from cerca c where c.movil or c.por_email
  ), nuevos as (
    insert into public.alertas_comunidad (mascota_id, usuario_id, perdida_desde, distancia_km, por_email)
    select m.id, c.usuario_id, m.perdida_desde, c.km::real, not c.movil
    from elegidos c
    where c.movil or c.orden <= v_emails
    order by c.km,c.usuario_id
    limit v_max_personas
    on conflict (mascota_id, usuario_id, perdida_desde) do nothing
    returning alertas_comunidad.usuario_id, alertas_comunidad.distancia_km, alertas_comunidad.por_email
  )
  select n.usuario_id, n.por_email, not n.por_email, n.distancia_km from nuevos n;
end;
$$;
revoke all on function public.preparar_alerta_comunidad(uuid) from public,anon,authenticated;
grant execute on function public.preparar_alerta_comunidad(uuid) to service_role;

-- Si ninguna notificación ha podido llegar a un miembro que también eligió email, se le envía por
-- email, dentro del mismo máximo.
create or replace function public.emails_reserva_comunidad_v2(p_mascota_id uuid, p_usuarios uuid[])
returns table (usuario_id uuid, distancia_km real)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
begin
  return query
  update public.alertas_comunidad a set por_email=true
    where a.id in (
      select x.id from public.alertas_comunidad x
        join public.mascotas m on m.id=x.mascota_id and m.perdida_desde=x.perdida_desde and m.modo_perdida
        join public.comunidad_miembros c on c.usuario_id=x.usuario_id and c.activo and c.por_email
      where x.mascota_id=p_mascota_id and x.usuario_id=any(p_usuarios) and not x.por_email
      order by x.distancia_km, x.usuario_id
      limit (select public.emails_libres_comunidad_v2(m2.id, m2.perdida_desde) from public.mascotas m2 where m2.id=p_mascota_id))
    returning a.usuario_id, a.distancia_km;
end $$;
revoke all on function public.emails_reserva_comunidad_v2(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.emails_reserva_comunidad_v2(uuid,uuid[]) to service_role;

-- «Ya está en casa» se envía solo como notificación.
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
  select v.usuario_id, false, true
  from avisados x join public.comunidad_miembros v on v.usuario_id = x.usuario_id
  where v.activo and v.por_movil
    and exists(select 1 from public.suscripciones_push s where s.usuario_id=v.usuario_id)
    and not exists(select 1 from public.mascotas m where m.id=p_mascota_id and m.propietario_id=v.usuario_id)
    and not exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=p_mascota_id and mp.usuario_id=v.usuario_id)
    and not exists(select 1 from public.contactos_vigentes_mascota_v2(p_mascota_id) pc
      where pc.usuario_id=v.usuario_id or (pc.usuario_id is null and exists(
        select 1 from auth.users u where u.id=v.usuario_id and u.email_confirmed_at is not null
          and lower(btrim(u.email))=lower(btrim(pc.email)))));

end;
$$;
revoke all on function public.preparar_alerta_en_casa(uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.preparar_alerta_en_casa(uuid,timestamptz) to service_role;

-- A quién avisar de que hay una alerta por revisar. Solo responde una vez por solicitud.
create or replace function public.preparar_revision_comunidad_v2(p_mascota_id uuid)
returns table (usuario_id uuid)
language plpgsql security definer set search_path='' as $$
begin
  update public.solicitudes_comunidad_v2 s set avisada_en=now()
    from public.mascotas m
    where s.mascota_id=p_mascota_id and s.estado='pendiente' and s.avisada_en is null
      and m.id=s.mascota_id and m.modo_perdida and m.avisar_comunidad and m.perdida_desde=s.perdida_desde
      and m.difusion_bloqueada_en is null;
  if not found then return; end if;
  return query select a.usuario_id from public.administradores a;
end $$;
revoke all on function public.preparar_revision_comunidad_v2(uuid) from public,anon,authenticated;
grant execute on function public.preparar_revision_comunidad_v2(uuid) to service_role;

-- Panel de administración: solo las que siguen en búsqueda.
create or replace function public.admin_solicitudes_comunidad_v2()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.creada_en) from (
    select s.id, m.id as mascota_id, m.nombre, m.codigo_compartir as codigo, s.creada_en, u.email,
      (select count(distinct (d.mascota_id,d.perdida_desde)) from public.difusiones_comunidad_v2 d
        where (d.titular_id=s.titular_id or d.actor_id=s.titular_id) and d.mascota_id is not null
          and d.creada_en>now()-interval '30 days') as recientes
    from public.solicitudes_comunidad_v2 s
      join public.mascotas m on m.id=s.mascota_id and m.perdida_desde=s.perdida_desde
      join auth.users u on u.id=s.titular_id
    where s.estado='pendiente' and m.modo_perdida and m.avisar_comunidad and m.difusion_bloqueada_en is null
    order by s.creada_en limit 100
  ) x),'[]'::jsonb);
end $$;

-- 'aprobar' envía la alerta, 'rechazar' no la envía y 'retirar' además quita la búsqueda del mapa.
-- Devuelve false si ya no se puede: resuelta antes o la mascota ya no está en búsqueda.
create or replace function public.admin_resolver_solicitud_comunidad_v2(p_id uuid,p_accion text)
returns boolean language plpgsql security definer set search_path='' as $$
declare s public.solicitudes_comunidad_v2; m public.mascotas;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_accion is null or p_accion not in ('aprobar','rechazar','retirar') then raise exception 'SOLICITUD_ACCION'; end if;
  -- Primero la mascota y después la solicitud, como al activar la búsqueda.
  select x.* into m from public.mascotas x join public.solicitudes_comunidad_v2 y on y.mascota_id=x.id where y.id=p_id for update of x;
  if not found then return false; end if;
  select * into s from public.solicitudes_comunidad_v2 where id=p_id for update;
  if not found or s.estado<>'pendiente' or not m.modo_perdida or not m.avisar_comunidad
    or m.perdida_desde is distinct from s.perdida_desde or m.difusion_bloqueada_en is not null then return false; end if;
  update public.solicitudes_comunidad_v2 set resuelta_en=now(),
    estado=case p_accion when 'aprobar' then 'aprobada' else 'rechazada' end where id=s.id;
  if p_accion='aprobar' then
    insert into public.difusiones_comunidad_v2(titular_id,actor_id,mascota_id,perdida_desde)
      values(s.titular_id,s.actor_id,m.id,m.perdida_desde);
    perform public.llamar_funcion_v2('alertar-comunidad',jsonb_build_object('mascota_id',m.id,'tipo','busqueda'),20000);
  elsif p_accion='retirar' then
    perform public.admin_moderar_busqueda_v2(m.id,'retirar');
  end if;
  return true;
end $$;
revoke all on function public.admin_solicitudes_comunidad_v2(),
  public.admin_resolver_solicitud_comunidad_v2(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_solicitudes_comunidad_v2(),
  public.admin_resolver_solicitud_comunidad_v2(uuid,text) to authenticated;

commit;
