-- 73: emergencias. Cambiar de «No puedo» a «Ahora sí puedo ayudar», historia de cada mascota y cierre para todos.
--   · Mientras la emergencia siga abierta, quien dijo que no (o renunció) puede encargarse de las
--     mascotas que sigan sin ayuda. Nunca quita a quien ya se encarga ni reabre nada cerrado.
--   · Se guarda, mascota a mascota, a quién se preguntó, quién aceptó, quién renunció y quién se encargó.
--   · Quien recibió el aviso y después dejó de ser contacto también se entera de que ha terminado,
--     sin nombres ni enlace.
--   · Un fallo de nuestra configuración (clave o dominio) se distingue de una dirección que no existe.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 72 y ANTES de redesplegar «procesar-avisos». Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.falta_consentimiento_v2(uuid,uuid)') is null then raise exception 'Aplica primero el SQL 72'; end if;
end $$;

-- ============ 1. Historia de cada mascota ============
create table if not exists public.avisos_historial_v2(
  id bigint generated always as identity primary key,
  aviso_id uuid not null references public.avisos(id) on delete cascade,
  mascota_id uuid not null,   -- sin referencia: la historia de una emergencia no cambia si se borra la ficha
  contacto text not null,
  accion text not null check(accion in ('pregunta','repregunta','acepta','renuncia','sin_permiso','no_puede')),
  creado_en timestamptz not null default clock_timestamp()
);
create index if not exists avisos_historial_idx on public.avisos_historial_v2(aviso_id,mascota_id,id);
alter table public.avisos_historial_v2 enable row level security;
revoke all on public.avisos_historial_v2 from public,anon,authenticated;

create or replace function public.anotar_cobertura_v2() returns trigger
language plpgsql security definer set search_path='' as $$
declare c public.avisos_cadena;
begin
  if new.cubierta_por is not distinct from old.cubierta_por then return null; end if;
  if old.cubierta_por is not null then
    select * into c from public.avisos_cadena where id=old.cubierta_por;
    insert into public.avisos_historial_v2(aviso_id,mascota_id,contacto,accion) values(new.aviso_id,new.mascota_id,coalesce(c.nombre,'Contacto'),
      case when public.cuidador_elegible_aviso(new.aviso_id,c.persona_id,new.mascota_id) then 'renuncia' else 'sin_permiso' end);
  end if;
  if new.cubierta_por is not null then
    insert into public.avisos_historial_v2(aviso_id,mascota_id,contacto,accion)
      select new.aviso_id,new.mascota_id,x.nombre,'acepta' from public.avisos_cadena x where x.id=new.cubierta_por;
  end if;
  return null;
end $$;
drop trigger if exists anotar_cobertura_v2 on public.avisos_mascotas;
create trigger anotar_cobertura_v2 after update of cubierta_por on public.avisos_mascotas
  for each row execute function public.anotar_cobertura_v2();

create or replace function public.anotar_paso_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    insert into public.avisos_historial_v2(aviso_id,mascota_id,contacto,accion)
      select new.aviso_id,m,new.nombre,case when new.repregunta then 'repregunta' else 'pregunta' end from unnest(new.mascotas_ofrecidas) m;
  elsif new.respuesta is not null and old.respuesta is null then
    -- Las que no ha aceptado, tanto si dice que no como si solo se queda con algunas
    insert into public.avisos_historial_v2(aviso_id,mascota_id,contacto,accion)
      select new.aviso_id,am.mascota_id,new.nombre,'no_puede' from public.avisos_mascotas am
      where am.aviso_id=new.aviso_id and am.mascota_id=any(new.mascotas_ofrecidas) and am.cubierta_por is null;
  end if;
  return null;
end $$;
drop trigger if exists anotar_paso_v2 on public.avisos_cadena;
create trigger anotar_paso_v2 after insert or update of respuesta on public.avisos_cadena
  for each row execute function public.anotar_paso_v2();
revoke all on function public.anotar_cobertura_v2() from public,anon,authenticated;
revoke all on function public.anotar_paso_v2() from public,anon,authenticated;

-- Al terminar se conserva quién se encargaba entonces, aunque después deje de ser contacto.
CREATE OR REPLACE FUNCTION public.estado_cobertura_aviso(p_aviso uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('individual',a.cobertura_individual,'eliminadas',a.mascotas_eliminadas_v2,'agotada',a.cadena_agotada_en is not null,
    'mascotas',coalesce((
      select jsonb_agg(jsonb_build_object('nombre',am.nombre,'cuidador',c.nombre,
        'estado',case when am.cubierta_por is null then case when am.retirada_en is not null then 'reactivada' else 'pendiente' end
          when a.terminado_en is not null or public.cuidador_elegible_aviso(a.id,c.persona_id,am.mascota_id) then 'confirmada'
          else 'revision' end,
        'historia',(select jsonb_agg(jsonb_build_object('contacto',h.contacto,'accion',h.accion,'creado_en',h.creado_en) order by h.id)
          from public.avisos_historial_v2 h where h.aviso_id=a.id and h.mascota_id=am.mascota_id)) order by am.nombre)
      from public.avisos_mascotas am left join public.avisos_cadena c on c.id=am.cubierta_por
      where am.aviso_id=a.id),'[]'::jsonb))
  from public.avisos a where a.id=p_aviso and a.propietario_id=auth.uid() and a.tipo='accidente';
$function$;
revoke all on function public.estado_cobertura_aviso(uuid) from public,anon;
grant execute on function public.estado_cobertura_aviso(uuid) to authenticated;

-- ============ 2. «Ahora sí puedo ayudar» ============

-- Mascotas que esta persona puede asumir ahora: se le ofrecieron, ya respondió, sigue teniendo permiso y nadie las cuida.
create or replace function public.rectificables_v2(p_aviso uuid,p_persona uuid) returns uuid[]
language sql stable security definer set search_path='' as $$
  select coalesce(array_agg(am.mascota_id order by am.nombre),'{}') from public.avisos_mascotas am join public.avisos a on a.id=am.aviso_id
  where am.aviso_id=p_aviso and a.tipo='accidente' and a.cobertura_individual and a.terminado_en is null and a.creado_en>now()-interval '72 hours'
    and am.cubierta_por is null and public.cuidador_elegible_aviso(a.id,p_persona,am.mascota_id)
    and exists(select 1 from public.avisos_cadena x where x.aviso_id=a.id and x.persona_id=p_persona and x.respuesta is not null
      and am.mascota_id=any(x.mascotas_ofrecidas)); $$;
revoke all on function public.rectificables_v2(uuid,uuid) from public,anon,authenticated;

-- Devuelve el enlace de su última solicitud, que es donde queda anotado el cambio.
create or replace function public.rectificar_respuesta_v2(p_token text,p_mascotas uuid[]) returns text
language plpgsql security definer set search_path='' as $$
declare c public.avisos_cadena; v public.avisos; elegidas uuid[]; nombres text; n integer;
begin
  select coalesce(array_agg(distinct m),'{}') into elegidas from unnest(p_mascotas) x(m) where m is not null;
  if cardinality(elegidas)=0 then raise exception 'ELIGE_MASCOTA'; end if;
  select * into c from public.avisos_cadena where token=p_token;
  if not found or c.persona_id is null then raise exception 'ALERTA_NO_VALIDA'; end if;
  select * into v from public.avisos where id=c.aviso_id for update;   -- el mismo bloqueo que las demás respuestas
  if not found or not v.cobertura_individual then raise exception 'ALERTA_NO_VALIDA'; end if;
  if v.terminado_en is not null then raise exception 'ALERTA_RESUELTA'; end if;
  if v.creado_en<=now()-interval '72 hours' then raise exception 'ALERTA_CADUCADA'; end if;
  select * into c from public.avisos_cadena where aviso_id=v.id and persona_id=c.persona_id order by paso desc limit 1 for update;
  if not found then raise exception 'ALERTA_NO_VALIDA'; end if;
  -- Segundo toque: ya se encarga de todas las elegidas.
  if not exists(select 1 from unnest(elegidas) e(m) where not exists(select 1 from public.avisos_mascotas am
    join public.avisos_cadena x on x.id=am.cubierta_por where am.aviso_id=v.id and am.mascota_id=e.m and x.persona_id=c.persona_id
      and public.cuidador_elegible_aviso(v.id,c.persona_id,e.m))) then return c.token; end if;
  if not elegidas<@public.rectificables_v2(v.id,c.persona_id) then raise exception 'COBERTURA_CAMBIADA'; end if;
  update public.avisos_mascotas set cubierta_por=c.id,aceptada_en=now()
    where aviso_id=v.id and mascota_id=any(elegidas) and cubierta_por is null;
  get diagnostics n=row_count;
  if n<>cardinality(elegidas) then raise exception 'COBERTURA_CAMBIADA'; end if;
  update public.avisos_cadena x set respuesta='me_encargo',respondido_en=now(),
    mascotas_ofrecidas=(select array_agg(distinct m) from unnest(x.mascotas_ofrecidas||elegidas) y(m)),
    mascotas_renunciadas=(select coalesce(array_agg(m),'{}') from unnest(x.mascotas_renunciadas) y(m) where not m=any(elegidas)),
    mascotas_sin_alternativa=(select coalesce(array_agg(m),'{}') from unnest(x.mascotas_sin_alternativa) y(m) where not m=any(elegidas))
    where x.id=c.id;
  if not exists(select 1 from public.avisos_mascotas am left join public.avisos_cadena ac on ac.id=am.cubierta_por
    where am.aviso_id=v.id and (am.cubierta_por is null or not public.cuidador_elegible_aviso(v.id,ac.persona_id,am.mascota_id))) then
    select string_agg(distinct ac.nombre,', ' order by ac.nombre) into nombres
      from public.avisos_mascotas am join public.avisos_cadena ac on ac.id=am.cubierta_por where am.aviso_id=v.id;
    update public.avisos set resuelto_en=now(),resuelto_por=nombres,cadena_agotada_en=null where id=v.id;
    perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v.id,'evento','me_encargo','ronda',v.ronda_cadena));
  else
    perform public.avanzar_cadena(v.id);
  end if;
  return c.token;
end $$;
revoke all on function public.rectificar_respuesta_v2(text,uuid[]) from public;
grant execute on function public.rectificar_respuesta_v2(text,uuid[]) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.ver_alerta(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare resultado jsonb; objetivo uuid; persona uuid;
begin
  resultado:=public.ver_alerta_sin_aportaciones_v2(p_token);
  if resultado is null then return null; end if;
  if resultado->>'terminado_en' is not null then
    return resultado||jsonb_build_object('mensaje',null,'lugar',null,'telefono',null,'latitud',null,'longitud',null,
      'mascotas','[]'::jsonb,'ofrecidas_atendidas','[]'::jsonb);
  end if;
  -- Solo después de haber respondido: mientras falta su respuesta, usa los botones de siempre.
  if resultado->>'respuesta' is not null then
    select aviso_id,persona_id into objetivo,persona from public.avisos_cadena where token=p_token;
    resultado:=resultado||jsonb_build_object('rectificables',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'nombre',m.nombre) order by m.nombre)
      from public.mascotas m where m.id=any(public.rectificables_v2(objetivo,persona))),'[]'::jsonb));
  end if;
  if resultado->>'respuesta'='no_puedo'
    or coalesce((resultado->>'solicitud_sustituida')::boolean,false) then
    return resultado;
  end if;
  -- Comprobar el tipo antes de calcular la longitud (también si falta el campo).
  if jsonb_typeof(resultado->'mascotas') is distinct from 'array' then return resultado; end if;
  if jsonb_array_length(resultado->'mascotas')=0 then return resultado; end if;
  select aviso_id into objetivo from public.avisos_cadena where token=p_token;
  return resultado||jsonb_build_object('aportaciones',coalesce((
    select jsonb_agg(jsonb_build_object('creado_en',x.creado_en,'mensaje',x.mensaje,
      'lugar',x.lugar,'telefono',x.telefono,'latitud',x.latitud,'longitud',x.longitud)
      order by x.creado_en,x.solicitud)
    from public.aportaciones_emergencia_v2 x where x.aviso_id=objetivo
  ),'[]'::jsonb));
end $function$;
revoke all on function public.ver_alerta(text) from public;
grant execute on function public.ver_alerta(text) to anon,authenticated;

-- ============ 3. Cierre para quien recibió el aviso y ya no es contacto ============
CREATE OR REPLACE FUNCTION public.destinatarios_evento_v2(p_evento uuid)
 RETURNS TABLE(destinatario text, usuario_id uuid, persona_id uuid, alcance text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with contexto as (
    select e.id evento,e.tipo evento_tipo,e.cadena_id,e.ronda,e.creado_en evento_en,
      a.id aviso,a.tipo aviso_tipo,a.propietario_id,a.mascota_id,a.ronda_cadena,
      a.terminado_en,a.resuelto_en,a.cadena_agotada_en,a.creado_por,a.cobertura_individual,a.es_prueba,a.creado_en aviso_en,
      (e.tipo='nuevo' and a.mascota_id is not null and a.tipo in ('perdida','en_casa','busqueda_quitada','encontrada')) aviso_de_mascota
    from public.eventos_aviso_v2 e join public.avisos a on a.id=e.aviso_id
    where e.id=p_evento and e.caduca_en>now()
      and (e.tipo in ('nuevo','estoy_bien') or (a.terminado_en is null and (e.tipo='aportacion' or e.ronda=a.ronda_cadena)))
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
              or (c.evento_tipo='sin_respuesta' and ac.ronda=c.ronda and not ac.repregunta and ac.respuesta is null and am.cubierta_por is null))))
        -- Información nueva: a quien tiene mascotas a su cargo o aún puede ayudar. Pasadas doce
        -- horas puede ser otro accidente: también a quien dijo que no podía.
        or (c.evento_tipo='aportacion' and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.aviso_id=c.aviso and ac.persona_id=pc.id and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)
            and (c.evento_en>c.aviso_en+interval '12 hours' or am.cubierta_por=ac.id
              or (am.cubierta_por is null and ac.respuesta is null))))
        or (c.evento_tipo='nuevo' and exists(
          select 1 from mascotas_afectadas ma join public.confianza_mascotas cm on cm.mascota_id=ma.mascota
          join public.mascotas m on m.id=ma.mascota
          where ma.evento=c.evento and cm.persona_id=pc.id
            and (not c.aviso_de_mascota or exists(select 1 from public.contactos_vigentes_mascota_v2(ma.mascota) cv where cv.id=pc.id))
            and (c.aviso_tipo in ('casa','perdida','en_casa','busqueda_quitada')
              or (c.aviso_tipo='encontrada' and m.modo_perdida))))
      )
    union all
    -- Le llegó el aviso, pero ya no puede ver las mascotas (dejó de ser contacto, o se borraron): solo se le dice que ha terminado.
    select distinct t.usuario_id,pc.id,'contacto',4
      from contexto c join public.eventos_aviso_v2 pe on pe.aviso_id=c.aviso and pe.tipo in ('paso','sin_respuesta')
      join public.entregas_aviso_v2 t on t.evento_id=pe.id and t.alcance='contacto' and t.estado='aceptada'
      left join public.personas_confianza pc on pc.id=t.persona_id and pc.propietario_id=c.propietario_id and pc.estado='aceptada'
      where c.evento_tipo='estoy_bien' and c.aviso_tipo='accidente' and (t.usuario_id is not null or nullif(btrim(pc.email),'') is not null)
  ), identificados as (
    select coalesce('u:'||usuario,'p:'||persona) identidad,usuario,persona,rol,prioridad
    from candidatos cross join contexto c
    where (usuario is not null or persona is not null)
      -- En un simulacro solo se avisa a los contactos. Quien pulsa «Estoy bien» ya lo sabe.
      and (rol='contacto' or not c.es_prueba)
      and not (rol='propietario' and c.evento_tipo='estoy_bien')
      and not (rol='copropietario' and c.evento_tipo='aportacion')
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
$function$;
revoke all on function public.destinatarios_evento_v2(uuid) from public,anon,authenticated;
grant execute on function public.destinatarios_evento_v2(uuid) to service_role;

CREATE OR REPLACE FUNCTION public.contexto_entrega_v2(p_entrega uuid, p_lease uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.entregas_aviso_v2; e public.eventos_aviso_v2; a public.avisos; d record; m public.mascotas;
  ap public.aportaciones_emergencia_v2; paso public.avisos_cadena; dueno public.propietarios;
  v_email text; v_movil jsonb; de_mascota boolean; completo boolean; nombres text[]; permitidos text[]; v_solas text[]; v_repreguntados text[]; neutro boolean:=false;
begin
  select * into t from public.entregas_aviso_v2 where id=p_entrega and lease_id=p_lease
    and estado='en_proceso' and lease_hasta>now()+interval '15 seconds';
  if not found then return null; end if;
  select * into d from public.destino_vigente_entrega_v2(t.id);
  if not found then return null; end if;
  select * into e from public.eventos_aviso_v2 where id=t.evento_id;
  select * into a from public.avisos where id=e.aviso_id;
  select * into dueno from public.propietarios where id=a.propietario_id;
  if d.usuario_id is not null then
    -- Una búsqueda sin cuenta («He perdido a mi mascota») todavía no ha confirmado su email.
    select lower(btrim(case when u.email_confirmed_at is not null and nullif(u.email,'') is not null then u.email
      when coalesce(u.is_anonymous,false) then coalesce(nullif(u.email,''),nullif(u.email_change,'')) end)) into v_email
      from auth.users u where u.id=d.usuario_id;
  else
    select lower(btrim(p.email)) into v_email from public.personas_confianza p where p.id=d.persona_id and p.estado='aceptada';
  end if;
  select solo_para into permitidos from public.entorno_v2;
  if permitidos is not null and not coalesce(v_email=any(permitidos),false) then return null; end if;
  if t.canal='push' then
    select jsonb_build_object('endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth) into v_movil
      from public.suscripciones_push s where s.id=t.suscripcion_id and s.usuario_id=d.usuario_id;
    if v_movil is null then return null; end if;
  elsif nullif(v_email,'') is null then return null; end if;
  if a.mascota_id is not null then select * into m from public.mascotas where id=a.mascota_id; end if;
  neutro:=t.alcance='contacto' and a.tipo='accidente' and e.tipo='estoy_bien' and not exists(
    select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=a.id and am.mascota_id=any(ac.mascotas_ofrecidas)
    where ac.aviso_id=a.id and ac.persona_id=d.persona_id and public.cuidador_elegible_aviso(a.id,d.persona_id,am.mascota_id));
  if t.alcance='contacto' and a.tipo='accidente' and not neutro then
    select p.* into paso from public.avisos_cadena p
      where p.aviso_id=a.id and p.persona_id=d.persona_id and (e.cadena_id is null or p.id=e.cadena_id)
        and (e.tipo in ('estoy_bien','aportacion') or p.ronda=e.ronda)
      order by p.paso desc limit 1;
    if paso.token is null then return null; end if;
  end if;
  if e.tipo='aportacion' then
    select * into ap from public.aportaciones_emergencia_v2 where solicitud=split_part(e.clave,':',3)::uuid;
    if not found then return null; end if;
  end if;
  de_mascota:=a.tipo in ('encontrada','perdida','en_casa','busqueda_quitada','traspaso_mascota');
  completo:=(t.alcance<>'copropietario' or de_mascota) and e.tipo in ('nuevo','paso','sin_respuesta','aportacion') and a.tipo<>'objeto_encontrado';
  if t.alcance='copropietario' and not de_mascota then
    select array_agg(x.nombre order by x.nombre) into nombres from public.mascotas x
      where (x.propietario_id=d.usuario_id or exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=x.id and mp.usuario_id=d.usuario_id))
        and (x.propietario_id=a.propietario_id or exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=x.id and mp.usuario_id=a.propietario_id));
  end if;
  if paso.id is not null and e.tipo in ('paso','sin_respuesta') then
    select array_agg(am.nombre order by am.nombre) into v_solas from public.avisos_mascotas am
      where am.aviso_id=a.id and am.cubierta_por is null and am.mascota_id=any(paso.mascotas_ofrecidas)
        and public.cuidador_elegible_aviso(a.id,paso.persona_id,am.mascota_id)
        and not public.queda_otra_persona_v2(a.id,paso.persona_id,am.mascota_id);
  elsif t.alcance='propietario' and e.tipo='sin_respuesta' then
    select array_agg(x.nombre order by x.paso) into v_repreguntados from public.avisos_cadena x
      where x.aviso_id=a.id and x.ronda=e.ronda and x.repregunta and x.respuesta is null and x.sin_entrega_en is null;
  end if;
  return jsonb_build_object('cierre_neutro',neutro,'repregunta',coalesce(paso.repregunta,false),'sin_alternativa',to_jsonb(v_solas),
    'repreguntados',to_jsonb(v_repreguntados),'entrega',t.id,'canal',t.canal,'alcance',t.alcance,'tipo_evento',e.tipo,
    'email',v_email,'movil',v_movil,'token',paso.token,'se_encargaba',coalesce(paso.respuesta='me_encargo',false),
    'propietario',case when neutro or (t.alcance='copropietario' and not de_mascota) then null else dueno.nombre end,
    'espera',coalesce(dueno.espera_cadena_min,15),
    'mascota',m.nombre,'codigo_placa',m.codigo_placa,'mascotas',to_jsonb(nombres),
    'aviso',jsonb_build_object('id',a.id,'tipo',a.tipo,'es_prueba',a.es_prueba,'resuelto_por',
        case when neutro or t.alcance='copropietario' then null else a.resuelto_por end,
      'mensaje',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.mensaje else ap.mensaje end end,
      'lugar',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.lugar else ap.lugar end end,
      'telefono',case when completo then case when ap.solicitud is null then a.telefono else ap.telefono end end,
      'latitud',case when completo then case when ap.solicitud is null then a.latitud else ap.latitud end end,
      'longitud',case when completo then case when ap.solicitud is null then a.longitud else ap.longitud end end,
      'creado_en',coalesce(ap.creado_en,a.creado_en)));
end $function$;
revoke all on function public.contexto_entrega_v2(uuid,uuid) from public,anon,authenticated;
grant execute on function public.contexto_entrega_v2(uuid,uuid) to service_role;

-- ============ 4. Fallos de configuración ============
-- «configuracion»: el proveedor rechaza nuestra clave o nuestro dominio. No es culpa de la dirección
-- ni del móvil: se sigue intentando, cada vez más despacio, por si se arregla antes de que caduque.
CREATE OR REPLACE FUNCTION public.finalizar_entrega_v2(p_id uuid, p_lease uuid, p_resultado text, p_motivo text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.entregas_aviso_v2; espera integer; urgente boolean; v_paso uuid;
begin
  if p_resultado is null or p_resultado not in ('aceptada','reintento','fallida','omitida')
    or (p_motivo is not null and p_motivo not in ('temporal','sin_destino','rechazo','ya_no_vigente','timeout','dispositivo_retirado','configuracion'))
    then raise exception 'RESULTADO_NO_VALIDO'; end if;
  select * into t from public.entregas_aviso_v2 where id=p_id and lease_id=p_lease
    and estado='en_proceso' and lease_hasta>now() for update;
  if not found then return false; end if;
  select public.prioridad_aviso_v2(a.tipo,a.es_prueba)=0,e.cadena_id into urgente,v_paso
    from public.eventos_aviso_v2 e join public.avisos a on a.id=e.aviso_id where e.id=t.evento_id;
  -- 15 s, 30 s, 1 min, 2 min… hasta 2 minutos en una emergencia y 10 en lo demás.
  espera:=least(case when urgente then 120 else 600 end,15*power(2,least(t.intentos-1,10))::integer);
  if p_motivo='configuracion' then espera:=least(1800,60*power(2,least(t.intentos-1,10))::integer); end if;
  update public.entregas_aviso_v2 set estado=p_resultado,motivo=p_motivo,
    siguiente_en=case when p_resultado='reintento' then now()+make_interval(secs=>espera) else siguiente_en end,
    lease_id=null,lease_hasta=null,actualizado_en=now() where id=t.id;
  -- 95. El móvil ya no acepta notificaciones: se retira, y la persona puede volver a activarlas.
  if p_motivo='dispositivo_retirado' then delete from public.suscripciones_push where id=t.suscripcion_id; end if;
  -- Si ningún canal funciona, no hacer esperar a los siguientes contactos (este puede responder igual si le llega después).
  if v_paso is not null and (p_resultado in ('fallida','omitida') or p_motivo='configuracion') and not exists(select 1 from public.entregas_aviso_v2 x
    where x.evento_id=t.evento_id and x.estado not in ('fallida','omitida') and not (x.estado='reintento' and x.motivo='configuracion')) then
    update public.avisos_cadena set sin_entrega_en=now() where id=v_paso and respuesta is null and sin_entrega_en is null;
  end if;
  return true;
end $function$;
revoke all on function public.finalizar_entrega_v2(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.finalizar_entrega_v2(uuid,uuid,text,text) to service_role;

-- Qué está pasando con los envíos, para el panel: cuántos y por qué, sin direcciones ni enlaces.
create or replace function public.admin_estado_envios_v2() returns table(canal text,estado text,motivo text,total bigint,ultimo timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;
  return query select t.canal,t.estado,t.motivo,count(*),max(t.actualizado_en) from public.entregas_aviso_v2 t
    where t.actualizado_en>now()-interval '7 days' group by 1,2,3 order by 1,2,3;
end $$;
revoke all on function public.admin_estado_envios_v2() from public,anon;
grant execute on function public.admin_estado_envios_v2() to authenticated;

commit;
