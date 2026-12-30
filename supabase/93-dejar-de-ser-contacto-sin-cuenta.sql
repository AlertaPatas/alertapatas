-- 93: quien aceptó ser contacto solo con su email puede dejar de serlo sin escribirnos.
--   · Sus emails llevan el enlace «Dejar de ser su contacto». Abre la invitación, que pide confirmarlo: abrir el enlace no cambia nada.
--   · El enlace es el de su propia invitación, así que también puede hacerlo desde ella. Si se cambia la dirección del contacto, deja de valer.
--   · Se le quitan todas las mascotas de esa persona, deja de recibir avisos y a ella le llega la alerta de siempre para que elija a alguien.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 92. Luego se despliega «procesar-avisos» y se publica la web. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.reservar_correos_cuenta_v2(integer,boolean)') is null then raise exception 'Falta el SQL 89'; end if;
  if to_regprocedure('public.busqueda_de_contacto_v2(uuid)') is null then raise exception 'Faltan los SQL 90 y 91'; end if;
end $$;

-- «hecho», o «ya_estaba» si se repite la petición.
create or replace function public.dejar_de_ser_contacto_v2(p_codigo text) returns text
language plpgsql security definer set search_path='' as $$
declare pc public.personas_confianza; suyas uuid[];
begin
  select * into pc from public.personas_confianza where codigo=p_codigo for update;
  if not found then return 'ya_estaba'; end if;
  if pc.estado<>'aceptada' then raise exception 'INVITACION_NO_VALIDA'; end if;
  if pc.propietario_id=auth.uid() then raise exception 'INVITACION_PROPIA'; end if;
  if pc.usuario_id is not null then raise exception 'CONTACTO_CON_CUENTA'; end if;
  -- Las que cuida y las que aún no había respondido
  select array_agg(x.mascota_id) into suyas from (
    select cm.mascota_id from public.confianza_mascotas cm where cm.persona_id=pc.id
    union select c.mascota_id from public.confianza_consentimientos_v2 c where c.persona_id=pc.id and c.estado='pendiente') x;
  delete from public.confianza_mascotas where persona_id=pc.id;
  if suyas is not null then
    perform public.anotar_renuncia_v2(pc.id,suyas,'todas');
    perform public.anotar_baja_contacto_v2(pc.propietario_id,pc.nombre,suyas,null);
  end if;
  delete from public.personas_confianza where id=pc.id;
  return 'hecho';
end $$;
revoke all on function public.dejar_de_ser_contacto_v2(text) from public,anon,authenticated;
grant execute on function public.dejar_de_ser_contacto_v2(text) to anon,authenticated;

-- ============ El enlace, para «procesar-avisos» ============
-- Igual que en el SQL 91, más «baja».
CREATE OR REPLACE FUNCTION public.contexto_envio_v2(p_entrega uuid, p_lease uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c jsonb; e public.eventos_aviso_v2; a public.avisos; b public.busquedas_contacto_v2;
begin
  c:=public.contexto_entrega_v2(p_entrega,p_lease);
  if c is null then return null; end if;
  select x.* into e from public.eventos_aviso_v2 x join public.entregas_aviso_v2 t on t.evento_id=x.id where t.id=p_entrega;
  select * into a from public.avisos where id=e.aviso_id;
  if a.tipo='perdida' and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida and m.perdida_desde<=a.creado_en+interval '1 minute') then return null; end if;
  if a.tipo='escaneo' and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida) then return null; end if;
  -- Quién lleva la búsqueda, si la empezó un contacto: cambia lo que se dice a cada persona
  if a.tipo in ('encontrada','escaneo','perdida','en_casa','busqueda_quitada') then
    select x.* into b from public.busquedas_contacto_v2 x where x.mascota_id=a.mascota_id
      and x.perdida_desde<=a.creado_en+interval '1 minute' and coalesce(x.terminada_en,'infinity')>=a.creado_en
      and (x.terminada_en is not null or exists(select 1 from public.busqueda_de_contacto_v2(a.mascota_id)))
      order by x.perdida_desde desc limit 1;
    if found then
      c:=c||jsonb_build_object('busca',jsonb_build_object('nombre',public.nombre_de_quien_busca_v2(b.mascota_id,b.usuario_id),'telefono',b.telefono,
        'soy_yo',exists(select 1 from public.entregas_aviso_v2 t where t.id=p_entrega and t.usuario_id=b.usuario_id),
        'cerrada',a.tipo in ('en_casa','busqueda_quitada') and a.creado_por is not distinct from b.usuario_id));
    end if;
  end if;
  return c||jsonb_build_object(
    -- Para el enlace «Dejar de ser su contacto». Con cuenta se hace desde la cuenta
    'baja',(select pc.codigo from public.entregas_aviso_v2 t join public.personas_confianza pc on pc.id=t.persona_id
      where t.id=p_entrega and t.canal='email' and t.alcance='contacto' and pc.estado='aceptada' and pc.usuario_id is null),
    -- Lo de una misma búsqueda va junto, aunque «se ha perdido» y «ya está en casa» sean alertas distintas
    'grupo',case when a.tipo in ('perdida','en_casa','busqueda_quitada') then 'busqueda-'||a.mascota_id else 'aviso-'||a.id end,
    'version',floor(extract(epoch from e.creado_en)*1000)::bigint,
    'segundos',greatest(60,least(case when a.es_prueba then 3600 else 86400 end,floor(extract(epoch from e.caduca_en-now()))))::integer);
end $function$;
revoke all on function public.contexto_envio_v2(uuid,uuid) from public,anon,authenticated;
grant execute on function public.contexto_envio_v2(uuid,uuid) to service_role;

-- Igual que en el SQL 89, más «baja».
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
      case when t.clase='solicitud_confianza' and pc.usuario_id is null then pc.codigo end baja,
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

-- Para volver atrás: pega otra vez contexto_envio_v2 del SQL 91 y reservar_correos_cuenta_v2 del SQL 89, y ejecuta
-- drop function public.dejar_de_ser_contacto_v2(text);
