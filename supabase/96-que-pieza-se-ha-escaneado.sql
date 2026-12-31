-- 96: la alerta dice qué tarjeta o llavero comprado se ha escaneado («tu llavero «Mochila»»).
--   · Se guarda en la alerta al crearla: si después se cambia el nombre o se retira la pieza, la alerta no cambia.
--   · En el correo y la notificación solo se le dice a la persona titular. Lo impreso no se distingue: todas las copias llevan el mismo QR.
--   · Las tres funciones son las de los SQL 81 y 67 con esos dos datos más.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 95 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.nombrar_pieza_v2(text,text)') is null then raise exception 'Falta el SQL 95'; end if;
end $$;
alter table public.avisos add column if not exists pieza_forma text, add column if not exists pieza_nombre text;
grant select(pieza_forma,pieza_nombre) on public.avisos to authenticated;

CREATE OR REPLACE FUNCTION public.registrar_aviso_v2(p_tipo text, p_codigo text, p_solicitud uuid, p_mensaje text DEFAULT NULL::text, p_lugar text DEFAULT NULL::text, p_telefono text DEFAULT NULL::text, p_latitud double precision DEFAULT NULL::double precision, p_longitud double precision DEFAULT NULL::double precision)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_propietario uuid; v_mascota uuid; v_tipo text; v_anterior public.avisos;
  mensaje_limpio text := left(nullif(btrim(p_mensaje),''),1000);
  lugar_limpio text := left(nullif(btrim(p_lugar),''),200);
  telefono_limpio text := nullif(btrim(p_telefono),'');
  v_casa uuid; v_casa_nombre text; v_forma text; v_pieza text;
  limite numeric; v_aporte public.aportaciones_emergencia_v2; v_incidente uuid;
begin
  if p_solicitud is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  if p_codigo is null or p_codigo !~ '^[A-Za-z0-9]{1,16}$' then raise exception 'CODIGO_NO_VALIDO'; end if;
  v_tipo := case p_tipo when 'encontrada' then 'placa' when 'accidente' then 'tarjeta' when 'casa' then 'cartel' end;
  if v_tipo is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  -- Bloquear la pieza, si existe, hasta fin de transacción; revocación y nuevas escrituras se serializan.
  perform 1 from public.codigos_fisicos where codigo=upper(p_codigo) for share;
  -- Solo las tarjetas y llaveros comprados tienen nombre propio; en las copias impresas no se sabe cuál es.
  select f.forma,f.nombre into v_forma,v_pieza from public.codigos_fisicos f where f.codigo=upper(p_codigo) and f.tipo='tarjeta';
  if telefono_limpio is not null and (char_length(telefono_limpio)>30 or telefono_limpio !~ '^[+0-9 ()-]+$'
    or char_length(regexp_replace(telefono_limpio,'[^0-9]','','g')) not between 9 and 15) then raise exception 'TELEFONO_NO_VALIDO'; end if;
  if (p_latitud is null) <> (p_longitud is null) or (p_latitud is not null and
     (not (p_latitud between -90 and 90) or not(p_longitud between -180 and 180))) then raise exception 'UBICACION_NO_VALIDA'; end if;
  if v_tipo='placa' then
    select m.id,m.propietario_id into v_mascota,v_propietario from public.mascotas m
      where m.codigo_placa=public.codigo_real(p_codigo,'placa') for share;
    if v_mascota is null then raise exception 'PLACA_NO_VALIDA'; end if;
    if mensaje_limpio is null and telefono_limpio is null and p_latitud is null then raise exception 'AVISO_SIN_DATOS'; end if;
    limite:=public.ajuste('placa_avisos_hora_max',10);
  else
    if v_tipo='tarjeta' then
      select p.id into v_propietario from public.propietarios p where p.codigo_tarjeta=public.codigo_real(p_codigo,'tarjeta');
    else
      select d.propietario_id,d.casa_id,d.nombre into v_propietario,v_casa,v_casa_nombre from public.cartel_destino_v2(p_codigo) d;
    end if;
    if v_propietario is null then
      if v_tipo='tarjeta' then raise exception 'TARJETA_NO_VALIDA'; else raise exception 'CARTEL_NO_VALIDO'; end if;
    end if;
    limite:=public.ajuste('tarjeta_avisos_hora_max',5);
  end if;
  -- Un UUID de solicitud serializa reintentos incluso si se intenta reutilizar con otro destino.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_solicitud::text,0));
  perform 1 from public.propietarios where id=v_propietario for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  if v_tipo='tarjeta' and not exists(select 1 from public.propietarios where id=v_propietario and codigo_tarjeta=public.codigo_real(p_codigo,'tarjeta')) then raise exception 'TARJETA_NO_VALIDA'; end if;
  select * into v_aporte from public.aportaciones_emergencia_v2 where solicitud=p_solicitud;
  if found then
    if p_tipo='accidente' and exists(select 1 from public.avisos where id=v_aporte.aviso_id and propietario_id=v_propietario)
      and v_aporte.mensaje is not distinct from mensaje_limpio and v_aporte.lugar is not distinct from lugar_limpio
      and v_aporte.telefono is not distinct from telefono_limpio and v_aporte.latitud is not distinct from p_latitud
      and v_aporte.longitud is not distinct from p_longitud then return; end if;
    raise exception 'SOLICITUD_YA_REGISTRADA';
  end if;
  if v_tipo='cartel' and not exists(select 1 from public.cartel_destino_v2(p_codigo) d where d.propietario_id=v_propietario and d.casa_id is not distinct from v_casa) then raise exception 'CARTEL_NO_VALIDO'; end if;
  select * into v_anterior from public.avisos where solicitud_publica=p_solicitud;
  if found then
    if v_anterior.propietario_id=v_propietario and v_anterior.mascota_id is not distinct from v_mascota
      and v_anterior.casa_id is not distinct from v_casa and v_anterior.tipo=p_tipo and v_anterior.mensaje is not distinct from mensaje_limpio
      and v_anterior.lugar is not distinct from lugar_limpio and v_anterior.telefono is not distinct from telefono_limpio
      and v_anterior.latitud is not distinct from p_latitud and v_anterior.longitud is not distinct from p_longitud
    then return; end if;
    raise exception 'SOLICITUD_YA_REGISTRADA';
  end if;
  -- Un segundo escaneo de la tarjeta no reinicia la cadena. Se conserva cada
  -- declaración por separado, con su fecha, sin corregir ni sobrescribir la anterior.
  -- No mezclar con un simulacro iniciado voluntariamente desde la cuenta.
  if p_tipo='accidente' then
    select id into v_incidente from public.avisos
      where propietario_id=v_propietario and tipo='accidente' and not es_prueba
        and terminado_en is null and creado_en>now()-interval '72 hours'
      order by creado_en desc,id desc limit 1 for update;
    if found then
      -- Límite defensivo de almacenamiento por incidente; nunca bloquea el
      -- inicio de otro incidente tras el cierre o la caducidad de esta ventana.
      if (select count(*) from public.aportaciones_emergencia_v2 where aviso_id=v_incidente)>=100
        then raise exception 'LIMITE_APORTACIONES'; end if;
      insert into public.aportaciones_emergencia_v2(solicitud,aviso_id,mensaje,lugar,telefono,latitud,longitud)
        values(p_solicitud,v_incidente,mensaje_limpio,lugar_limpio,telefono_limpio,p_latitud,p_longitud);
      -- Como mucho seis avisos por hora: los demás datos quedan guardados en la emergencia.
      if (select count(*) from public.eventos_aviso_v2 where aviso_id=v_incidente and tipo='aportacion'
        and creado_en>now()-interval '1 hour')<6 then
        perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v_incidente,'evento','aportacion','solicitud',p_solicitud));
      end if;
      return;
    end if;
  end if;
  if p_tipo<>'accidente' and (select count(*) from public.avisos where propietario_id=v_propietario and tipo=p_tipo
    and mascota_id is not distinct from v_mascota and casa_id is not distinct from v_casa and creado_en>now()-interval '1 hour')>=limite
  then raise exception 'DEMASIADOS_AVISOS'; end if;
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,lugar,telefono,latitud,longitud,es_prueba,solicitud_publica,casa_id,casa_nombre,pieza_forma,pieza_nombre)
  values(v_propietario,v_mascota,p_tipo,mensaje_limpio,lugar_limpio,telefono_limpio,p_latitud,p_longitud,false,p_solicitud,v_casa,v_casa_nombre,v_forma,v_pieza);
end $function$;

create or replace function public.avisar_objeto_encontrado(
  p_codigo text, p_solicitud uuid, p_objeto text, p_mensaje text default null,
  p_lugar text default null, p_telefono text default null, p_email text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_propietario uuid;
  v_telefono text := nullif(btrim(coalesce(p_telefono,'')), '');
  v_email text := nullif(btrim(coalesce(p_email,'')), '');
  v_objeto text; v_forma text; v_pieza text;
begin
  -- Mismo QR de tarjeta/llavero; bloquear esta fila serializa los límites y reintentos.
  select id into v_propietario from public.propietarios
    where codigo_tarjeta = public.codigo_real(p_codigo,'tarjeta') for update;
  if v_propietario is null then raise exception 'TARJETA_NO_VALIDA'; end if;
  if p_solicitud is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  if v_telefono is null and v_email is null then raise exception 'CONTACTO_OBJETO_NECESARIO'; end if;
  if v_telefono is not null and (char_length(v_telefono)>30
     or v_telefono !~ '^[+0-9 ()-]+$'
     or char_length(regexp_replace(v_telefono,'[^0-9]','','g')) not between 9 and 15)
    then raise exception 'TELEFONO_NO_VALIDO'; end if;
  if v_email is not null and (char_length(v_email)>120
    or v_email !~ '^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
    then raise exception 'EMAIL_NO_VALIDO'; end if;
  select f.forma,f.nombre into v_forma,v_pieza from public.codigos_fisicos f where f.codigo=upper(p_codigo) and f.tipo='tarjeta';
  v_objeto := case p_objeto when 'cartera' then 'Cartera' when 'llaves' then 'Llaves'
    when 'mochila' then 'Mochila o bolso' when 'tarjeta' then 'Tarjeta o llavero'
    when 'otro' then 'Otro objeto' else null end;
  if v_objeto is null then raise exception 'OBJETO_NO_VALIDO'; end if;
  -- Reintentar el mismo envío no duplica; tampoco se finge que cambios posteriores se guardaron.
  if exists (select 1 from public.avisos where propietario_id=v_propietario
      and tipo='objeto_encontrado' and solicitud_objeto=p_solicitud) then
    if not exists (select 1 from public.avisos where propietario_id=v_propietario
      and tipo='objeto_encontrado' and solicitud_objeto=p_solicitud
      and mensaje is not distinct from left(v_objeto || coalesce(': ' || nullif(btrim(p_mensaje),''),''),1000)
      and lugar is not distinct from left(nullif(btrim(p_lugar),''),200)
      and telefono is not distinct from v_telefono and email_contacto is not distinct from v_email)
      then raise exception 'OBJETO_YA_REGISTRADO'; end if;
    return;
  end if;
  if (select count(*) from public.avisos where propietario_id=v_propietario
    and tipo='objeto_encontrado' and creado_en > now()-interval '1 hour') >= 5
    then raise exception 'DEMASIADOS_OBJETOS'; end if;
  insert into public.avisos(propietario_id,tipo,mensaje,lugar,telefono,email_contacto,solicitud_objeto,es_prueba,pieza_forma,pieza_nombre)
  values(v_propietario,'objeto_encontrado',left(v_objeto || coalesce(': ' || nullif(btrim(p_mensaje),''),''),1000),
    left(nullif(btrim(p_lugar),''),200),v_telefono,v_email,p_solicitud,false,v_forma,v_pieza);
end $$;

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
    'aviso',jsonb_build_object('id',a.id,'tipo',a.tipo,'es_prueba',a.es_prueba,'casa',case when t.alcance<>'copropietario' then a.casa_nombre end,
      'pieza',case when t.alcance='propietario' then a.pieza_forma end,'pieza_nombre',case when t.alcance='propietario' then a.pieza_nombre end,'resuelto_por',
        case when neutro or t.alcance='copropietario' then null else a.resuelto_por end,
      'mensaje',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.mensaje else ap.mensaje end end,
      'lugar',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.lugar else ap.lugar end end,
      'telefono',case when completo then case when ap.solicitud is null then a.telefono else ap.telefono end end,
      'latitud',case when completo then case when ap.solicitud is null then a.latitud else ap.latitud end end,
      'longitud',case when completo then case when ap.solicitud is null then a.longitud else ap.longitud end end,
      'creado_en',coalesce(ap.creado_en,a.creado_en)));
end $function$;
commit;

-- Para volver atrás: repetir las dos funciones del SQL 81 y avisar_objeto_encontrado del 67. Las columnas pueden quedarse.
