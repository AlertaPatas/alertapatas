-- 44 · V2: planificación y control persistente de entregas.
-- No contiene transporte, secretos, cron de envío ni acceso desde clientes.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.eventos_aviso_v2') is null then raise exception 'Aplica primero la migración 43'; end if;
end $$;

-- El estado aceptada significa que el proveedor aceptó la solicitud, NO que una
-- persona leyó el aviso. La respuesta humana y la cobertura siguen siendo independientes.
create table public.entregas_aviso_v2 (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos_aviso_v2(id) on delete cascade,
  destinatario text not null,
  usuario_id uuid,
  persona_id uuid,
  alcance text not null check(alcance in ('propietario','copropietario','contacto')),
  canal text not null check(canal in ('email','push')),
  suscripcion_id uuid,
  clave text not null unique,
  estado text not null default 'pendiente' check(estado in ('pendiente','en_proceso','reintento','aceptada','fallida','omitida')),
  intentos integer not null default 0 check(intentos between 0 and 5),
  siguiente_en timestamptz not null default now(),
  lease_id uuid,
  lease_hasta timestamptz,
  actualizado_en timestamptz not null default now(),
  motivo text,
  check((canal='push')=(suscripcion_id is not null)),
  check((estado='en_proceso')=(lease_id is not null and lease_hasta is not null)),
  check(usuario_id is not null or persona_id is not null)
);
create index entregas_aviso_v2_pendientes_idx on public.entregas_aviso_v2(siguiente_en)
  where estado in ('pendiente','reintento','en_proceso');
create index entregas_aviso_v2_evento_idx on public.entregas_aviso_v2(evento_id);
alter table public.entregas_aviso_v2 enable row level security;
revoke all on public.entregas_aviso_v2 from public,anon,authenticated;
grant select on public.entregas_aviso_v2 to service_role;

-- Resolver identidades autorizadas, nunca direcciones ni contenido del incidente.
-- El alcance copropietario implica mensaje neutro, sin datos del accidente del titular.
-- Un contacto sin cuenta puede recibir email, pero no push.
create function public.destinatarios_evento_v2(p_evento uuid)
returns table(destinatario text,usuario_id uuid,persona_id uuid,alcance text)
language sql stable security definer set search_path='' as $$
  with contexto as (
    select e.id evento,e.tipo evento_tipo,e.cadena_id,e.ronda,e.creado_en evento_en,
      a.id aviso,a.tipo aviso_tipo,a.propietario_id,a.mascota_id,a.ronda_cadena,
      a.terminado_en,a.resuelto_en,a.cadena_agotada_en,a.creado_por,a.cobertura_individual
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
      from contexto c join public.personas_confianza pc on pc.propietario_id=c.propietario_id and pc.estado='aceptada'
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
            and (c.aviso_tipo in ('casa','perdida','en_casa','busqueda_quitada')
              or (c.aviso_tipo='encontrada' and m.modo_perdida))))
      )
  ), identificados as (
    select coalesce('u:'||usuario,'p:'||persona) identidad,usuario,persona,rol,prioridad
    from candidatos
    where usuario is not null or persona is not null
  )
  select distinct on (i.identidad) i.identidad,i.usuario,i.persona,i.rol
  from identificados i cross join contexto c
  where not (c.aviso_tipo in ('perdida','en_casa','busqueda_quitada')
    and i.usuario is not distinct from c.creado_por and c.creado_por is not null)
  order by i.identidad,i.prioridad,i.persona nulls first;
$$;
revoke all on function public.destinatarios_evento_v2(uuid) from public,anon,authenticated;
grant execute on function public.destinatarios_evento_v2(uuid) to service_role;

-- Solo planifica una vez. Un reintento de planificación no duplica entregas.
create function public.planificar_evento_v2(p_evento uuid)
returns void language plpgsql security definer set search_path='' as $$
declare e public.eventos_aviso_v2;
begin
  select * into e from public.eventos_aviso_v2 where id=p_evento for update;
  if not found or e.planificado_en is not null then return; end if;
  insert into public.entregas_aviso_v2(evento_id,destinatario,usuario_id,persona_id,alcance,canal,suscripcion_id,clave)
  select e.id,d.destinatario,d.usuario_id,d.persona_id,d.alcance,'email',null,e.id||':'||d.destinatario||':email'
    from public.destinatarios_evento_v2(e.id) d
  union all
  select e.id,d.destinatario,d.usuario_id,d.persona_id,d.alcance,'push',s.id,e.id||':'||d.destinatario||':push:'||s.id
    from public.destinatarios_evento_v2(e.id) d join public.suscripciones_push s on s.usuario_id=d.usuario_id
  on conflict(clave) do nothing;
  update public.eventos_aviso_v2 set planificado_en=now() where id=e.id;
end $$;
revoke all on function public.planificar_evento_v2(uuid) from public,anon,authenticated;
grant execute on function public.planificar_evento_v2(uuid) to service_role;

-- Revalidar antes de reservar y de enviar: si se retiró la autorización, se cerró
-- la emergencia o cambió el propietario del móvil, la entrega ya no es válida.
create function public.entrega_vigente_v2(p_entrega uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(
    select 1 from public.entregas_aviso_v2 t
    join lateral public.destinatarios_evento_v2(t.evento_id) d on
      d.destinatario=t.destinatario and d.alcance=t.alcance and d.persona_id is not distinct from t.persona_id
    where t.id=p_entrega and (t.canal='email' or exists(
      select 1 from public.suscripciones_push s where s.id=t.suscripcion_id and s.usuario_id=t.usuario_id))
  );
$$;
revoke all on function public.entrega_vigente_v2(uuid) from public,anon,authenticated;
grant execute on function public.entrega_vigente_v2(uuid) to service_role;

-- Reservas de 90 segundos. El trabajador deberá aplicar timeout inferior y volver
-- a comprobar autorización y lease justo antes de llamar al proveedor.
create function public.reservar_entregas_v2(p_limite integer default 20)
returns setof public.entregas_aviso_v2 language plpgsql security definer set search_path='' as $$
declare t public.entregas_aviso_v2; n integer;
begin
  n:=least(50,greatest(1,coalesce(p_limite,20)));
  for t in select * from public.entregas_aviso_v2 e
    where e.estado in ('pendiente','reintento','en_proceso')
      and e.siguiente_en<=now() and (e.lease_hasta is null or e.lease_hasta<=now())
    order by e.siguiente_en,e.id limit n for update skip locked
  loop
    if not public.entrega_vigente_v2(t.id) or t.intentos>=5 then
      update public.entregas_aviso_v2 set estado=case when t.intentos>=5 then 'fallida' else 'omitida' end,
        motivo=case when t.intentos>=5 then 'intentos_agotados' else 'ya_no_vigente' end,
        lease_id=null,lease_hasta=null,actualizado_en=now() where id=t.id;
    else
      update public.entregas_aviso_v2 set estado='en_proceso',intentos=intentos+1,
        lease_id=gen_random_uuid(),lease_hasta=now()+interval '90 seconds',
        actualizado_en=now() where id=t.id returning * into t;
      return next t;
    end if;
  end loop;
end $$;
revoke all on function public.reservar_entregas_v2(integer) from public,anon,authenticated;
grant execute on function public.reservar_entregas_v2(integer) to service_role;

-- Solo la reserva vigente puede terminar. Los códigos de motivo son cerrados:
-- no almacenar errores del proveedor que puedan contener direcciones o tokens.
create function public.finalizar_entrega_v2(p_id uuid,p_lease uuid,p_resultado text,p_motivo text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare t public.entregas_aviso_v2; final text;
begin
  if p_resultado is null or p_resultado not in ('aceptada','reintento','fallida','omitida')
    or (p_motivo is not null and p_motivo not in ('temporal','sin_destino','rechazo','ya_no_vigente','timeout','intentos_agotados'))
    then raise exception 'RESULTADO_NO_VALIDO'; end if;
  select * into t from public.entregas_aviso_v2 where id=p_id and lease_id=p_lease
    and estado='en_proceso' and lease_hasta>now() for update;
  if not found then return false; end if;
  final:=case when p_resultado='reintento' and t.intentos>=5 then 'fallida' else p_resultado end;
  update public.entregas_aviso_v2 set estado=final,
    motivo=case when final='fallida' and p_resultado='reintento' then 'intentos_agotados' else p_motivo end,
    siguiente_en=case when final='reintento' then now()+make_interval(secs=>30*power(2,t.intentos-1)::integer) else siguiente_en end,
    lease_id=null,lease_hasta=null,actualizado_en=now() where id=t.id;
  return true;
end $$;
revoke all on function public.finalizar_entrega_v2(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.finalizar_entrega_v2(uuid,uuid,text,text) to service_role;
commit;
