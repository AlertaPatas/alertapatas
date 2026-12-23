-- 54 · V2: avisos de mascota compartida, sin duplicar la Comunidad.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.guardar_comunidad_v2(boolean,jsonb,timestamptz,boolean,boolean,integer)') is null then raise exception 'Aplica primero la migración 53'; end if;
end $$;

-- Contactos asignados expresamente a la mascota por quienes conservan su propiedad.
-- Esta función interna no concede acceso a fichas, accidentes ni datos de contacto.
create function public.contactos_vigentes_mascota_v2(p_mascota uuid)
returns table(id uuid,usuario_id uuid,email text)
language sql stable security definer set search_path='' as $$
  select pc.id,pc.usuario_id,pc.email from public.confianza_mascotas cm
    join public.personas_confianza pc on pc.id=cm.persona_id
    join public.mascotas m on m.id=cm.mascota_id
    where cm.mascota_id=p_mascota and pc.estado='aceptada'
      and (pc.usuario_id is not null or nullif(btrim(pc.email),'') is not null)
      and (pc.propietario_id=m.propietario_id or exists(select 1 from public.mascota_propietarios mp
        where mp.mascota_id=m.id and mp.usuario_id=pc.propietario_id));
$$;
revoke all on function public.contactos_vigentes_mascota_v2(uuid) from public,anon,authenticated;

create or replace function public.destinatarios_evento_v2(p_evento uuid)
returns table(destinatario text,usuario_id uuid,persona_id uuid,alcance text)
language sql stable security definer set search_path='' as $$
  with contexto as (
    select e.id evento,e.tipo evento_tipo,e.cadena_id,e.ronda,e.creado_en evento_en,
      a.id aviso,a.tipo aviso_tipo,a.propietario_id,a.mascota_id,a.ronda_cadena,
      a.terminado_en,a.resuelto_en,a.cadena_agotada_en,a.creado_por,a.cobertura_individual,
      (e.tipo='nuevo' and a.mascota_id is not null and a.tipo in ('perdida','en_casa','busqueda_quitada','encontrada')) aviso_de_mascota
    from public.eventos_aviso_v2 e join public.avisos a on a.id=e.aviso_id
    where e.id=p_evento and e.caduca_en>now()
      and (e.tipo in ('nuevo','estoy_bien') or (a.terminado_en is null and e.ronda=a.ronda_cadena))
      and not (e.tipo='nuevo' and a.tipo='accidente' and a.terminado_en is not null)
      and (e.tipo<>'sin_respuesta' or (a.cadena_agotada_en is not null and e.clave=a.id||':sin_respuesta:'||a.ronda_cadena||':'||(select coalesce(max(ac.paso),0) from public.avisos_cadena ac where ac.aviso_id=a.id)))
      and (e.tipo<>'me_encargo' or a.resuelto_en is not null)
      and (e.tipo<>'cobertura_perdida' or a.resuelto_en is null)
  ), mascotas_afectadas as (
    select c.evento,m.id mascota,m.propietario_id titular
    from contexto c join public.mascotas m on
      m.id=c.mascota_id
      or (c.aviso_tipo='accidente' and exists(
        select 1 from public.avisos_mascotas am where am.aviso_id=c.aviso and am.mascota_id=m.id))
      or (c.aviso_tipo='casa' and (m.propietario_id=c.propietario_id or exists(
        select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id)))
    -- El propietario original debe conservar acceso a la mascota, también al reintentar.
    where m.propietario_id=c.propietario_id or exists(
      select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id)
  ), candidatos as (
    select c.propietario_id usuario,null::uuid persona,'propietario' rol,1 prioridad
      from contexto c where c.evento_tipo<>'paso'
    union all
    select ma.titular,null::uuid,'copropietario',2
      from contexto c join mascotas_afectadas ma on ma.evento=c.evento
      where c.evento_tipo<>'paso' and c.aviso_tipo<>'confianza_baja' and ma.titular<>c.propietario_id
    union all
    select mp.usuario_id,null::uuid,'copropietario',2
      from contexto c join mascotas_afectadas ma on ma.evento=c.evento
      join public.mascota_propietarios mp on mp.mascota_id=ma.mascota
      where c.evento_tipo<>'paso' and c.aviso_tipo<>'confianza_baja' and mp.usuario_id<>c.propietario_id
    union all
    select pc.usuario_id,pc.id,'contacto',3
      from contexto c join public.personas_confianza pc on pc.estado='aceptada' and (pc.propietario_id=c.propietario_id
        or (c.aviso_de_mascota and exists(select 1 from public.contactos_vigentes_mascota_v2(c.mascota_id) cm where cm.id=pc.id)))
      where (pc.usuario_id is not null or nullif(btrim(pc.email),'') is not null)
      and (
        (c.evento_tipo='paso' and c.terminado_en is null and c.resuelto_en is null and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.id=c.cadena_id and ac.persona_id=pc.id and ac.respuesta is null
            and am.cubierta_por is null and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)))
        or (c.evento_tipo in ('sin_respuesta','me_encargo','estoy_bien') and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.aviso_id=c.aviso and ac.persona_id=pc.id and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)
            and (c.evento_tipo='estoy_bien'
              or (c.evento_tipo='me_encargo' and ac.respuesta is null)
              or (c.evento_tipo='sin_respuesta' and ac.ronda=c.ronda and ac.respuesta is null and am.cubierta_por is null))))
        or (c.evento_tipo='nuevo' and exists(
          select 1 from mascotas_afectadas ma join public.confianza_mascotas cm on cm.mascota_id=ma.mascota
          join public.mascotas m on m.id=ma.mascota
          where ma.evento=c.evento and cm.persona_id=pc.id
            and (not c.aviso_de_mascota or exists(select 1 from public.contactos_vigentes_mascota_v2(ma.mascota) cv where cv.id=pc.id))
            and (c.aviso_tipo in ('casa','perdida','en_casa','busqueda_quitada')
              or (c.aviso_tipo='encontrada' and m.modo_perdida))))
      )
  ), identificados as (
    select coalesce('u:'||usuario,'p:'||persona) identidad,usuario,persona,rol,prioridad
    from candidatos
    where usuario is not null or persona is not null
  ), por_identidad as (
    select distinct on (i.identidad) i.identidad,i.usuario,i.persona,i.rol,i.prioridad
    from identificados i cross join contexto c
    where not (c.aviso_tipo in ('perdida','en_casa','busqueda_quitada')
      and i.usuario is not distinct from c.creado_por and c.creado_por is not null)
    order by i.identidad,i.prioridad,i.persona nulls first
  ), por_correo as (
    select i.*, case when c.aviso_de_mascota and i.usuario is null
      then 'e:'||encode(extensions.digest(lower(btrim(pc.email)),'sha256'),'hex') else i.identidad end agrupacion
    from por_identidad i cross join contexto c
    left join public.personas_confianza pc on pc.id=i.persona
    where not (c.aviso_de_mascota and i.usuario is null and exists(
      select 1 from auth.users u
      where u.email_confirmed_at is not null and lower(btrim(u.email))=lower(btrim(pc.email))
        and ((c.aviso_tipo in ('perdida','en_casa','busqueda_quitada') and u.id=c.creado_por)
          or exists(select 1 from por_identidad j where j.usuario=u.id))))
  )
  select distinct on (i.agrupacion) i.agrupacion,i.usuario,i.persona,i.rol
  from por_correo i
  order by i.agrupacion,i.prioridad,i.persona nulls first;
$$;
revoke all on function public.destinatarios_evento_v2(uuid) from public,anon,authenticated;
grant execute on function public.destinatarios_evento_v2(uuid) to service_role;

-- Resolver de nuevo la asignación vigente: una cuenta o una dirección compartida
-- puede seguir autorizada por otra familia aunque se retire la relación original.
-- El futuro trabajador debe usar esta resolución justo antes del transporte.
create function public.destino_vigente_entrega_v2(p_entrega uuid)
returns table(usuario_id uuid,persona_id uuid)
language sql stable security definer set search_path='' as $$
  select d.usuario_id,d.persona_id
  from public.entregas_aviso_v2 t
    join public.eventos_aviso_v2 e on e.id=t.evento_id
    join public.avisos a on a.id=e.aviso_id
    join lateral public.destinatarios_evento_v2(t.evento_id) d on d.alcance=t.alcance
      and (d.destinatario=t.destinatario or (
        -- Compatibilidad con una entrega ya planificada por el identificador anterior.
        e.tipo='nuevo' and a.mascota_id is not null and a.tipo in ('perdida','en_casa','busqueda_quitada','encontrada')
        and t.usuario_id is null and t.destinatario='p:'||t.persona_id and d.persona_id=t.persona_id))
      and (d.persona_id is not distinct from t.persona_id or (
        e.tipo='nuevo' and a.mascota_id is not null and a.tipo in ('perdida','en_casa','busqueda_quitada','encontrada')
        and ((d.usuario_id is not null and d.usuario_id=t.usuario_id)
          or (d.usuario_id is null and t.usuario_id is null and t.destinatario like 'e:%' and d.destinatario=t.destinatario))))
    where t.id=p_entrega and (t.canal='email' or exists(
      select 1 from public.suscripciones_push s where s.id=t.suscripcion_id and s.usuario_id=t.usuario_id));
$$;
revoke all on function public.destino_vigente_entrega_v2(uuid) from public,anon,authenticated;
grant execute on function public.destino_vigente_entrega_v2(uuid) to service_role;

create or replace function public.entrega_vigente_v2(p_entrega uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.destino_vigente_entrega_v2(p_entrega));
$$;

-- Reasignar el contacto autorizado para una entrega de mascota sin alterar
-- el identificador de entrega ni su clave idempotente.
create or replace function public.reservar_entregas_v2(p_limite integer default 20)
returns setof public.entregas_aviso_v2 language plpgsql security definer set search_path='' as $$
declare t public.entregas_aviso_v2; n integer; vigente record;
begin
  n:=least(50,greatest(1,coalesce(p_limite,20)));
  for t in select * from public.entregas_aviso_v2 e
    where e.estado in ('pendiente','reintento','en_proceso')
      and e.siguiente_en<=now() and (e.lease_hasta is null or e.lease_hasta<=now())
    order by e.siguiente_en,e.id limit n for update skip locked
  loop
    select * into vigente from public.destino_vigente_entrega_v2(t.id);
    if not found or t.intentos>=5 then
      update public.entregas_aviso_v2 set estado=case when t.intentos>=5 then 'fallida' else 'omitida' end,
        motivo=case when t.intentos>=5 then 'intentos_agotados' else 'ya_no_vigente' end,
        lease_id=null,lease_hasta=null,actualizado_en=now() where id=t.id;
    else
      update public.entregas_aviso_v2 set estado='en_proceso',intentos=intentos+1,
        persona_id=vigente.persona_id,
        lease_id=gen_random_uuid(),lease_hasta=now()+interval '90 seconds',
        actualizado_en=now() where id=t.id returning * into t;
      return next t;
    end if;
  end loop;
end $$;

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
     or m.busqueda_latitud is null or m.perdida_desde is null then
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
  if exists (select 1 from public.mascotas where id = p_mascota_id and modo_perdida) then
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

commit;
