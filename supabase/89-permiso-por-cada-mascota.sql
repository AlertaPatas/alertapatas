-- 89: cada mascota necesita el sí de quien la va a cuidar.
--   · Hasta ahora, a un contacto que ya había aceptado se le podía añadir otra mascota sin preguntarle ni avisarle.
--     Ahora recibe una solicitud y, mientras no diga que sí, no ve la ficha ni cuenta en el plan.
--   · Se entera por email y, si las tiene activadas, por notificación. Desde el email responde sin entrar en su cuenta,
--     así que también sirve para quien aceptó solo con su email.
--   · El aviso sale a los dos minutos: varias mascotas seguidas van en un solo email, y si se cancela antes no sale ninguno.
--   · Lo que ya cuida cada contacto no cambia: se da por aceptado y no se vuelve a preguntar.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 88. Luego se despliega «procesar-avisos» y se publica la web. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.rechazar_invitacion_v2(text)') is null or to_regprocedure('public.email_de_contacto_v2(uuid)') is null
    then raise exception 'Faltan SQL anteriores (72 a 88)'; end if;
end $$;

-- ============ 1. Sin un sí para esa mascota, no hay permiso ============
insert into public.confianza_consentimientos_v2(propietario_id,persona_id,mascota_id,usuario_id,huella_email,estado,cambiado_por)
  select pc.propietario_id,pc.id,cm.mascota_id,pc.usuario_id,public.huella_email_v2(pc.email),'aceptada',pc.usuario_id
  from public.confianza_mascotas cm join public.personas_confianza pc on pc.id=cm.persona_id and pc.estado='aceptada'
on conflict(persona_id,mascota_id) do nothing;

create or replace function public.falta_consentimiento_v2(p_persona uuid,p_mascota uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select not exists(select 1 from public.confianza_consentimientos_v2 c
    where c.persona_id=p_persona and c.mascota_id=p_mascota and c.estado='aceptada'); $$;
revoke all on function public.falta_consentimiento_v2(uuid,uuid) from public,anon,authenticated;

-- ============ 2. El aviso de la solicitud ============
alter table public.correos_cuenta_v2 add column if not exists persona_id uuid references public.personas_confianza(id) on delete cascade;
create index if not exists correos_cuenta_persona_idx on public.correos_cuenta_v2(persona_id) where persona_id is not null;
alter table public.correos_cuenta_v2 drop constraint if exists correos_cuenta_v2_clase_check;
alter table public.correos_cuenta_v2 add constraint correos_cuenta_v2_clase_check
  check(clase in ('invitacion_propietario','acceso_retirado','contacto_retirado','solicitud_confianza'));

-- La llave del enlace del email. En su propia tabla: quien invita puede leer la fila de su contacto y no debe ver esto.
create table if not exists public.enlaces_confianza_v2(
  persona_id uuid primary key references public.personas_confianza(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''),
  huella text not null,   -- solo vale mientras el contacto siga teniendo la dirección a la que se envió
  caduca_en timestamptz not null default now()+interval '30 days'
);
alter table public.enlaces_confianza_v2 enable row level security;
revoke all on public.enlaces_confianza_v2 from public,anon,authenticated;

-- Las solicitudes sin responder de un contacto. Quien lo pidió tiene que seguir siendo de la familia de la mascota.
create or replace function public.solicitudes_de_contacto_v2(p_persona uuid)
returns table(id uuid,generacion integer,propietario text,mascota text,especie text,pedida_en timestamptz)
language sql stable security definer set search_path='' as $$
  select c.id,c.generacion,p.nombre,m.nombre,m.especie,c.pedida_en
  from public.confianza_consentimientos_v2 c
    join public.personas_confianza pc on pc.id=c.persona_id and pc.estado='aceptada'
    join public.propietarios p on p.id=c.propietario_id join public.mascotas m on m.id=c.mascota_id
  where c.persona_id=p_persona and c.estado='pendiente' and (m.propietario_id=c.propietario_id or exists(
    select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id))
  order by c.pedida_en,c.id; $$;
revoke all on function public.solicitudes_de_contacto_v2(uuid) from public,anon,authenticated;

create or replace function public.mis_solicitudes_confianza_v2()
returns table(id uuid,generacion integer,propietario text,mascota text,especie text,pedida_en timestamptz)
language sql stable security definer set search_path='' as $$
  select s.* from public.personas_confianza pc cross join lateral public.solicitudes_de_contacto_v2(pc.id) s
  where pc.usuario_id=(select auth.uid()) order by s.pedida_en,s.id; $$;
revoke all on function public.mis_solicitudes_confianza_v2() from public,anon;
grant execute on function public.mis_solicitudes_confianza_v2() to authenticated;

-- ============ 3. Pedirlo, cancelarlo y responder ============
create or replace function public.pedir_consentimiento_v2(p_persona uuid,p_mascota uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); pc public.personas_confianza; c public.confianza_consentimientos_v2;
begin
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform 1 from public.mascotas where id=p_mascota for share;
  if not found or not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  select * into pc from public.personas_confianza where id=p_persona and propietario_id=yo for update;
  if not found or pc.estado<>'aceptada' then raise exception 'CONTACTO_NO_VALIDO'; end if;
  if exists(select 1 from public.confianza_mascotas where persona_id=pc.id and mascota_id=p_mascota) then
    return jsonb_build_object('estado','aceptada'); end if;
  if not public.falta_consentimiento_v2(pc.id,p_mascota) then raise exception 'CONSENTIMIENTO_NO_HACE_FALTA'; end if;
  select * into c from public.confianza_consentimientos_v2 where persona_id=pc.id and mascota_id=p_mascota for update;
  if c.estado='pendiente' then return jsonb_build_object('estado','pendiente'); end if;   -- ya se le ha pedido
  if c.estado='bloqueada' or exists(select 1 from public.confianza_consentimientos_v2 x where x.mascota_id=p_mascota and x.estado='bloqueada'
    and (x.usuario_id=pc.usuario_id or x.huella_email=public.huella_email_v2(pc.email))) then raise exception 'CONTACTO_NO_ADMITE_SOLICITUDES'; end if;
  -- Después de un «No, gracias», una semana. Nunca más de tres veces en tres meses por mascota, ni más de diez avisos al día.
  if (c.estado='rechazada' and c.cambiado_en>now()-interval '7 days')
    or (select count(*) from public.confianza_historial_v2 h join public.personas_confianza p on p.id=h.persona_id
      where h.propietario_id=yo and h.mascota_id=p_mascota and h.accion='solicitud' and h.creado_en>now()-interval '90 days'
        and (h.persona_id=pc.id or p.usuario_id=pc.usuario_id))>=3
    or (select count(*) from public.correos_cuenta_v2 k where k.persona_id=pc.id and k.estado<>'omitida' and k.creado_en>now()-interval '24 hours')>=10
    then raise exception 'DEMASIADAS_SOLICITUDES'; end if;
  insert into public.confianza_consentimientos_v2(propietario_id,persona_id,mascota_id,usuario_id,huella_email,estado,generacion,cambiado_por,pedida_en)
    values(yo,pc.id,p_mascota,pc.usuario_id,public.huella_email_v2(pc.email),'pendiente',1,yo,now())
  on conflict(persona_id,mascota_id) do update set estado='pendiente',generacion=public.confianza_consentimientos_v2.generacion+1,
    cambiado_por=yo,cambiado_en=now(),pedida_en=now(),usuario_id=excluded.usuario_id,huella_email=excluded.huella_email
  returning * into c;
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,generacion,actor_id)
    values(yo,pc.id,pc.usuario_id,p_mascota,'solicitud',c.generacion,yo);
  -- Si ya hay un aviso esperando a salir, esta mascota va en él
  if not exists(select 1 from public.correos_cuenta_v2 k where k.persona_id=pc.id and k.estado='pendiente' and k.intentos=0 and k.caduca_en>now()) then
    insert into public.correos_cuenta_v2(clase,persona_id,siguiente_en) values('solicitud_confianza',pc.id,now()+interval '2 minutes');
  end if;
  return jsonb_build_object('estado','pendiente');
end $$;
revoke all on function public.pedir_consentimiento_v2(uuid,uuid) from public,anon;
grant execute on function public.pedir_consentimiento_v2(uuid,uuid) to authenticated;

-- Todo vuelve a como estaba antes de pedirlo: si nunca había respondido nada de esa mascota, no queda rastro en su tarjeta.
create or replace function public.cancelar_consentimiento_v2(p_persona uuid,p_mascota uuid) returns void
language plpgsql security definer set search_path='' as $$
declare c public.confianza_consentimientos_v2; h public.confianza_historial_v2;
begin
  select * into c from public.confianza_consentimientos_v2
    where persona_id=p_persona and mascota_id=p_mascota and propietario_id=auth.uid() and estado='pendiente' for update;
  if not found then return; end if;
  select * into h from public.confianza_historial_v2 x where x.persona_id=c.persona_id and x.mascota_id=c.mascota_id
    and x.accion in ('renuncia','rechazo') order by x.id desc limit 1;
  if h.id is null then delete from public.confianza_consentimientos_v2 where id=c.id;
  else update public.confianza_consentimientos_v2 set estado=case h.accion when 'renuncia' then 'renunciada' else 'rechazada' end,
    cambiado_por=auth.uid(),cambiado_en=h.creado_en,pedida_en=null where id=c.id; end if;
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,generacion,actor_id)
    values(c.propietario_id,c.persona_id,c.usuario_id,c.mascota_id,'cancelada',c.generacion,auth.uid());
end $$;
revoke all on function public.cancelar_consentimiento_v2(uuid,uuid) from public,anon;
grant execute on function public.cancelar_consentimiento_v2(uuid,uuid) to authenticated;

-- Lo común a las dos formas de responder. Quien llama ya ha comprobado que p_persona es quien responde.
create or replace function public.anotar_respuesta_solicitud_v2(p_persona uuid,p_id uuid,p_generacion integer,p_respuesta text) returns text
language plpgsql security definer set search_path='' as $$
declare c public.confianza_consentimientos_v2; pc public.personas_confianza; nuevo text;
begin
  nuevo:=case p_respuesta when 'acepto' then 'aceptada' when 'no' then 'rechazada' when 'nunca' then 'bloqueada' end;
  if nuevo is null then raise exception 'RESPUESTA_NO_VALIDA'; end if;
  select * into c from public.confianza_consentimientos_v2 where id=p_id and persona_id=p_persona;
  if not found then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  perform 1 from public.mascotas where id=c.mascota_id for share;
  select * into pc from public.personas_confianza where id=p_persona and estado='aceptada' for update;
  if not found then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  select * into c from public.confianza_consentimientos_v2 where id=p_id for update;
  if c.generacion=p_generacion and c.estado=nuevo then return nuevo; end if;   -- segundo toque
  if c.estado is distinct from 'pendiente' or c.generacion is distinct from p_generacion then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  -- Quien lo pidió tiene que seguir siendo de la familia de la mascota.
  if not exists(select 1 from public.solicitudes_de_contacto_v2(p_persona) s where s.id=c.id) then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  update public.confianza_consentimientos_v2 set estado=nuevo,cambiado_por=pc.usuario_id,cambiado_en=now() where id=c.id;
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,generacion,actor_id)
    values(c.propietario_id,c.persona_id,pc.usuario_id,c.mascota_id,case nuevo when 'aceptada' then 'aceptacion' when 'rechazada' then 'rechazo' else 'bloqueo' end,c.generacion,pc.usuario_id);
  if nuevo='aceptada' then
    insert into public.confianza_mascotas(persona_id,mascota_id) values(c.persona_id,c.mascota_id) on conflict do nothing;
  else   -- igual que al decir que no a la invitación: quien lo pidió se entera y puede elegir a otra persona
    perform public.anotar_baja_contacto_v2(c.propietario_id,pc.nombre,array[c.mascota_id],pc.usuario_id);
  end if;
  return nuevo;
end $$;
revoke all on function public.anotar_respuesta_solicitud_v2(uuid,uuid,integer,text) from public,anon,authenticated;

create or replace function public.responder_solicitud_confianza_v2(p_id uuid,p_generacion integer,p_respuesta text) returns text
language plpgsql security definer set search_path='' as $$
declare v_persona uuid;
begin
  if auth.uid() is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  select pc.id into v_persona from public.confianza_consentimientos_v2 c join public.personas_confianza pc on pc.id=c.persona_id
    where c.id=p_id and pc.usuario_id=auth.uid();
  if v_persona is null then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  return public.anotar_respuesta_solicitud_v2(v_persona,p_id,p_generacion,p_respuesta);
end $$;
revoke all on function public.responder_solicitud_confianza_v2(uuid,integer,text) from public,anon;
grant execute on function public.responder_solicitud_confianza_v2(uuid,integer,text) to authenticated;

-- Desde el enlace del email, sin entrar en la cuenta
create or replace function public.contacto_del_enlace_v2(p_token text) returns uuid
language sql stable security definer set search_path='' as $$
  select e.persona_id from public.enlaces_confianza_v2 e join public.personas_confianza pc on pc.id=e.persona_id and pc.estado='aceptada'
  where e.token=p_token and e.caduca_en>now() and e.huella=public.huella_email_v2(public.email_de_contacto_v2(e.persona_id)); $$;
revoke all on function public.contacto_del_enlace_v2(text) from public,anon,authenticated;

-- Solo el nombre de quien pide y de la mascota. null = el enlace no vale.
create or replace function public.ver_solicitudes_enlace_v2(p_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('contacto',pc.nombre,'propietario',p.nombre,'con_cuenta',pc.usuario_id is not null,
    'solicitudes',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'generacion',s.generacion,'propietario',s.propietario,'mascota',s.mascota) order by s.pedida_en,s.id)
      from public.solicitudes_de_contacto_v2(pc.id) s),'[]'::jsonb))
  from public.personas_confianza pc join public.propietarios p on p.id=pc.propietario_id where pc.id=public.contacto_del_enlace_v2(p_token); $$;

create or replace function public.responder_solicitud_enlace_v2(p_token text,p_id uuid,p_generacion integer,p_respuesta text) returns text
language plpgsql security definer set search_path='' as $$
declare v_persona uuid:=public.contacto_del_enlace_v2(p_token);
begin
  if v_persona is null then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  return public.anotar_respuesta_solicitud_v2(v_persona,p_id,p_generacion,p_respuesta);
end $$;
revoke all on function public.ver_solicitudes_enlace_v2(text),public.responder_solicitud_enlace_v2(text,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.ver_solicitudes_enlace_v2(text),public.responder_solicitud_enlace_v2(text,uuid,integer,text) to anon,authenticated;

-- Al aceptar una invitación queda anotado el sí a cada mascota que enseña.
create or replace function public.al_aceptar_contacto_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  with nuevas as (
    insert into public.confianza_consentimientos_v2 as c(propietario_id,persona_id,mascota_id,usuario_id,huella_email,estado,cambiado_por)
      select new.propietario_id,new.id,cm.mascota_id,new.usuario_id,public.huella_email_v2(new.email),'aceptada',new.usuario_id
      from public.confianza_mascotas cm where cm.persona_id=new.id
    on conflict(persona_id,mascota_id) do update set estado='aceptada',cambiado_en=now(),pedida_en=null where c.estado<>'aceptada'
    returning *)
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,generacion,actor_id)
    select propietario_id,persona_id,usuario_id,mascota_id,'aceptacion',generacion,usuario_id from nuevas;
  if new.usuario_id is null then perform public.vincular_contacto_v2(new.id); end if;
  return null;
end $$;
revoke all on function public.al_aceptar_contacto_v2() from public,anon,authenticated;

-- ============ 4. La cola, para «procesar-avisos» ============
-- p_solicitudes: la versión anterior de «procesar-avisos» no conoce este aviso y mandaría otro texto. Hasta que se
-- despliegue la nueva, que lo pide, las solicitudes esperan en la cola.
drop function if exists public.reservar_correos_cuenta_v2(integer);
create or replace function public.reservar_correos_cuenta_v2(p_limite integer default 10,p_solicitudes boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare resultado jsonb;
begin
  -- Una invitación que ya no vale no se envía.
  update public.correos_cuenta_v2 c set estado='omitida',email=null
    where c.estado='pendiente' and c.clase='invitacion_propietario' and not exists(
      select 1 from public.invitaciones_propietario i join public.mascotas m on m.id=i.mascota_id and m.propietario_id=i.invitado_por
      where i.codigo=c.codigo and i.aceptada_en is null and i.anulada_en is null and i.rechazada_en is null and i.creado_en>now()-interval '7 days');
  -- Ni una solicitud cancelada o ya respondida.
  update public.correos_cuenta_v2 c set estado='omitida'
    where c.estado='pendiente' and c.clase='solicitud_confianza' and c.siguiente_en<=now()
      and not exists(select 1 from public.solicitudes_de_contacto_v2(c.persona_id));
  with lote as (
    select c.id from public.correos_cuenta_v2 c where c.estado='pendiente' and c.siguiente_en<=now() and c.caduca_en>now()
      and (coalesce(p_solicitudes,false) or c.clase<>'solicitud_confianza')
      order by c.creado_en,c.id limit least(20,greatest(1,coalesce(p_limite,10))) for update skip locked
  ), tomados as (
    update public.correos_cuenta_v2 c set intentos=c.intentos+1,
      siguiente_en=now()+make_interval(secs=>least(3600,60*power(2,least(c.intentos,6))::integer))
      from lote where c.id=lote.id returning c.*
  ), enlaces as (
    insert into public.enlaces_confianza_v2 as e(persona_id,huella)
      select distinct t.persona_id,public.huella_email_v2(public.email_de_contacto_v2(t.persona_id)) from tomados t
      where t.clase='solicitud_confianza' and public.huella_email_v2(public.email_de_contacto_v2(t.persona_id)) is not null
    on conflict(persona_id) do update set huella=excluded.huella,caduca_en=excluded.caduca_en,
      token=case when e.huella=excluded.huella and e.caduca_en>now() then e.token else excluded.token end
    returning e.persona_id,e.token
  ), listos as (
    select t.id,t.clase,coalesce(t.codigo,l.token) codigo,
      coalesce(t.mascota,m.nombre) mascota,coalesce(p.nombre,q.nombre) invita,
      nullif(btrim(coalesce(t.email,u.email,public.email_de_contacto_v2(t.persona_id))),'') email,
      (select jsonb_agg(s.mascota order by s.pedida_en,s.id) from public.solicitudes_de_contacto_v2(t.persona_id) s) mascotas,
      -- La notificación, una sola vez: los reintentos son del email
      case when t.clase='solicitud_confianza' and t.intentos=1 then (select jsonb_agg(jsonb_build_object('endpoint',x.endpoint,'p256dh',x.p256dh,'auth',x.auth))
        from public.suscripciones_push x where x.usuario_id=pc.usuario_id) end moviles
    from tomados t left join auth.users u on u.id=t.usuario_id
      left join public.invitaciones_propietario i on i.codigo=t.codigo
      left join public.mascotas m on m.id=i.mascota_id left join public.propietarios p on p.id=i.invitado_por
      left join public.personas_confianza pc on pc.id=t.persona_id left join public.propietarios q on q.id=pc.propietario_id
      left join enlaces l on l.persona_id=t.persona_id
  )
  select coalesce(jsonb_agg(to_jsonb(l)),'[]'::jsonb) into resultado from listos l
    where (l.email is not null or l.moviles is not null) and (select x.solo_para is null or l.email=any(x.solo_para) from public.entorno_v2 x);
  return resultado;
end $$;
revoke all on function public.reservar_correos_cuenta_v2(integer,boolean) from public,anon,authenticated;
grant execute on function public.reservar_correos_cuenta_v2(integer,boolean) to service_role;
commit;

-- Para volver atrás: pega otra vez del SQL 72 falta_consentimiento_v2, al_aceptar_contacto_v2, pedir_, cancelar_, mis_solicitudes_ y
-- responder_solicitud_confianza_v2, y del SQL 74 reservar_correos_cuenta_v2 (elimina antes la nueva). Las tablas pueden quedarse.
