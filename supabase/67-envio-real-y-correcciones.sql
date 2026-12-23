-- 67 · Correcciones finales y envío real de emails y notificaciones.
-- Sirve para cualquier proyecto que ya tenga las migraciones 1 a 66. No lleva guarda V2.
-- Los envíos nacen APAGADOS: hay que poner la dirección de las funciones y encenderlos en
-- la tabla entorno_v2 (en producción lo hace el archivo de publicación).
begin;
do $$ begin
  if to_regprocedure('public.contexto_entrega_prueba_v2(uuid,uuid)') is null
    then raise exception 'Aplica primero las migraciones 1 a 66'; end if;
end $$;

-- ============ 1. Permisos y privacidad ============

-- 75. Quien crea la ficha puede leerla en la misma operación (insert … returning id).
drop policy "Ver mis mascotas" on public.mascotas;
create policy "Ver mis mascotas" on public.mascotas for select
  using (propietario_id=(select auth.uid()) or public.es_mi_mascota(id::text));

-- 63. Anular una placa: solo la persona titular de la ficha o quien la activó.
CREATE OR REPLACE FUNCTION public.revocar_producto(p_codigo text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare f public.codigos_fisicos; instante timestamptz;
begin
  if auth.uid() is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo);
  if f.tipo='placa' and f.mascota_id is not null then
    perform 1 from public.mascotas where id=f.mascota_id for share;
  end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) for update;
  if not found or f.activado_en is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if not coalesce(case when f.tipo='placa' then
      (f.mascota_id is not null and public.es_mi_mascota(f.mascota_id::text) and (f.usuario_id=auth.uid()
        or exists(select 1 from public.mascotas m where m.id=f.mascota_id and m.propietario_id=auth.uid())))
      or (f.mascota_id is null and f.usuario_id=auth.uid() and (f.liberado_en is not null or f.revocado_en is not null))
    else f.usuario_id=auth.uid() end,false) then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if f.revocado_en is not null then return f.revocado_en; end if;
  update public.codigos_fisicos set revocado_en=now(),liberado_en=null where codigo=f.codigo returning revocado_en into instante;
  return instante;
end $function$;

-- 27. «Tarjeta preparada» se recuerda en la cuenta, no en cada aparato. Guarda el código
-- preparado: si se crea otro QR, vuelve a aparecer como pendiente.
alter table public.propietarios add column tarjeta_preparada text
  check(tarjeta_preparada is null or tarjeta_preparada ~ '^[A-Za-z0-9]{1,16}$');
grant update(tarjeta_preparada) on public.propietarios to authenticated;

-- 83. Con la emergencia cerrada, el enlace solo dice que ha terminado.
CREATE OR REPLACE FUNCTION public.ver_alerta(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare resultado jsonb; objetivo uuid;
begin
  resultado:=public.ver_alerta_sin_aportaciones_v2(p_token);
  if resultado is null then return null; end if;
  if resultado->>'terminado_en' is not null then
    return resultado||jsonb_build_object('mensaje',null,'lugar',null,'telefono',null,'latitud',null,'longitud',null,
      'mascotas','[]'::jsonb,'ofrecidas_atendidas','[]'::jsonb);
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

-- 91. Un identificador de mascota no se reutiliza: abriría las fotos de la ficha anterior.
create table public.ids_mascota_usados_v2(id uuid primary key);
alter table public.ids_mascota_usados_v2 enable row level security;
revoke all on public.ids_mascota_usados_v2 from public,anon,authenticated;
insert into public.ids_mascota_usados_v2(id) select mascota_id from public.bajas_mascotas_v2 on conflict do nothing;
create function public.proteger_id_mascota_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    insert into public.ids_mascota_usados_v2(id) values(old.id) on conflict do nothing;
    return old;
  end if;
  if exists(select 1 from public.ids_mascota_usados_v2 u where u.id=new.id) then raise exception 'MASCOTA_NO_DISPONIBLE'; end if;
  return new;
end $$;
revoke all on function public.proteger_id_mascota_v2() from public,anon,authenticated;
create trigger proteger_id_mascota_v2 before insert on public.mascotas for each row execute function public.proteger_id_mascota_v2();
create trigger anotar_id_mascota_v2 after delete on public.mascotas for each row execute function public.proteger_id_mascota_v2();

CREATE OR REPLACE FUNCTION public.puede_leer_foto_v2(p_ruta text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select auth.uid() is not null and exists(select 1 from public.propietarios p where p.id=auth.uid()) and (
    exists(select 1 from public.mascotas m
      where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',p_ruta))
        and (public.es_mi_mascota(m.id::text) or public.cuido_de_mascota(m.id::text)))
    or ((split_part(p_ruta,'/',1)=auth.uid()::text or public.es_mi_mascota(split_part(p_ruta,'/',2)))
      and not exists(select 1 from public.fotos_pendientes_borrado_v2 q where q.ruta=p_ruta)
      and not exists(select 1 from public.mascotas m
        where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',p_ruta))))
  );
$function$;

-- 96. El teléfono de un contacto se comprueba igual que el tuyo.
create function public.validar_telefono_contacto_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and new.telefono is not distinct from old.telefono then return new; end if;
  new.telefono:=nullif(btrim(new.telefono),'');
  if not public.telefono_valido_v2(new.telefono) then raise exception 'TELEFONO_NO_VALIDO'; end if;
  return new;
end $$;
revoke all on function public.validar_telefono_contacto_v2() from public,anon,authenticated;
create trigger validar_telefono_contacto_v2 before insert or update of telefono on public.personas_confianza
  for each row execute function public.validar_telefono_contacto_v2();

-- 88. Al cambiar de titular, los avisos recientes de esa mascota pasan con la ficha,
-- también los que aún no se habían enviado.
CREATE OR REPLACE FUNCTION public.pasar_mascota(p_mascota uuid, p_quien uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.mascotas; siguiente uuid; inicio_busqueda timestamptz;
  transferidos uuid[];
begin
  select * into m from public.mascotas where id=p_mascota and propietario_id=p_quien for update;
  if not found then return false; end if;
  select usuario_id into siguiente from public.mascota_propietarios
    where mascota_id=m.id and usuario_id<>p_quien order by creado_en,usuario_id limit 1 for update;
  if not found then return false; end if;

  -- El nuevo titular no ha consentido mostrar SU número en una placa pública.
  update public.mascotas set propietario_id=siguiente,telefono_en_placa='nunca'
    where id=m.id;
  delete from public.mascota_propietarios where mascota_id=m.id and usuario_id=siguiente;
  delete from public.invitaciones_propietario where mascota_id=m.id and invitado_por=p_quien;

  -- Conservar solo los avisos operativos de la búsqueda en curso. Los detalles
  -- personales del antiguo titular, accidentes, objetos y bajas de contactos no pasan.
  update public.avisos set propietario_id=siguiente,leido=false
    where mascota_id=m.id and propietario_id=p_quien and tipo in ('encontrada','escaneo') and not m.modo_perdida
      and creado_en>now()-interval '72 hours';
  if m.modo_perdida then
    inicio_busqueda:=coalesce(m.perdida_desde,(select max(creado_en) from public.avisos
      where mascota_id=m.id and tipo='perdida'));
    with afectados as (
      update public.avisos set propietario_id=siguiente,leido=false,
        creado_por=case when creado_por=p_quien then null else creado_por end
      where mascota_id=m.id and propietario_id=p_quien
        and tipo in ('encontrada','escaneo','perdida')
        and (inicio_busqueda is null or creado_en>=inicio_busqueda)
      returning id
    ) select coalesce(array_agg(id),'{}'::uuid[]) into transferidos from afectados;
    -- No reenviar entregas del titular anterior tras el cambio. La nueva alerta
    -- informa de la transferencia, y el historial de la búsqueda sigue accesible.
    update public.eventos_aviso_v2 set caduca_en=least(caduca_en,now())
      where aviso_id=any(transferidos)
        and not exists(select 1 from public.avisos a where a.id=aviso_id and a.tipo='encontrada');
    update public.avisos_personales set leido=false,oculto=false
      where usuario_id=siguiente and aviso_id=any(transferidos);
  end if;
  -- «La han encontrado» sin entregar todavía: que se vuelva a repartir a la familia actual.
  update public.eventos_aviso_v2 e set planificado_en=null from public.avisos a
    where a.id=e.aviso_id and a.mascota_id=m.id and a.propietario_id=siguiente and a.tipo='encontrada' and e.caduca_en>now()
      and not exists(select 1 from public.entregas_aviso_v2 t where t.evento_id=e.id and t.estado='aceptada');
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,creado_por)
    values(siguiente,m.id,'traspaso_mascota',
      'La ficha y sus cuidados se conservan. Revisa los contactos de confianza y el teléfono que deseas mostrar en la placa.',null);
  return true;
end $function$;

-- 100. Un solo aviso por persona, con todas las mascotas, y no uno por cada una.
-- Con varias mascotas, sus nombres van en «lugar» (este tipo de aviso no tiene lugar).
create function public.anotar_baja_contacto_v2(p_propietario uuid,p_nombre text,p_mascotas uuid[],p_creado_por uuid)
returns void language sql security definer set search_path='' as $$
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,lugar,creado_por)
  select p_propietario,case when count(*)=1 then (array_agg(m.id))[1] end,'confianza_baja',left(p_nombre,80),
    case when count(*)>1 then left(string_agg(m.nombre,', ' order by m.nombre),200) end,p_creado_por
  from public.mascotas m where m.id=any(p_mascotas) having count(*)>0;
$$;
revoke all on function public.anotar_baja_contacto_v2(uuid,text,uuid[],uuid) from public,anon,authenticated;
CREATE OR REPLACE FUNCTION public.dejar_de_cuidar(p_persona uuid, p_mascota uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pc public.personas_confianza;
  quitadas uuid[];
begin
  select * into pc from public.personas_confianza
  where id = p_persona and usuario_id = auth.uid();
  if not found then
    raise exception 'NO_ERES_DE_CONFIANZA';
  end if;

  with fuera as (
    delete from public.confianza_mascotas
    where persona_id = pc.id and (p_mascota is null or mascota_id = p_mascota)
    returning mascota_id
  ) select array_agg(mascota_id) into quitadas from fuera;
  perform public.anotar_baja_contacto_v2(pc.propietario_id, pc.nombre, quitadas, auth.uid());

  if not exists (select 1 from public.confianza_mascotas where persona_id = pc.id) then
    delete from public.personas_confianza where id = pc.id;
  end if;
end;
$function$;

create or replace function public.avisar_baja_cuenta_contacto_v2() returns trigger
language plpgsql security definer set search_path='' as $$
declare pc record;
begin
  for pc in select p.propietario_id,p.nombre,array_agg(cm.mascota_id) mascotas
    from public.personas_confianza p join public.confianza_mascotas cm on cm.persona_id=p.id
    where p.usuario_id=old.id and p.estado='aceptada' and p.propietario_id<>old.id
    group by p.id,p.propietario_id,p.nombre
  loop
    perform public.anotar_baja_contacto_v2(pc.propietario_id,pc.nombre,pc.mascotas,null);
  end loop;
  return old;
end $$;

-- 86. Si quien invita no puso el email, la dirección se confirma con un enlace antes de aceptar.
create table public.confirmaciones_email_v2(
  id uuid primary key default gen_random_uuid(),
  persona_id uuid not null references public.personas_confianza(id) on delete cascade,
  email text not null check(char_length(email)<=120),
  codigo_invitacion text not null,
  token text not null unique default replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-',''),
  creado_en timestamptz not null default now(),
  caduca_en timestamptz not null default now()+interval '7 days',
  estado text not null default 'pendiente' check(estado in ('pendiente','aceptada','fallida')),
  intentos integer not null default 0,
  siguiente_en timestamptz not null default now(),
  confirmada_en timestamptz
);
create index confirmaciones_email_persona_idx on public.confirmaciones_email_v2(persona_id,creado_en);
alter table public.confirmaciones_email_v2 enable row level security;
revoke all on public.confirmaciones_email_v2 from public,anon,authenticated;

-- Devuelve «aceptada» o «confirmar». La web anterior no mira el resultado, pero sigue funcionando.
drop function public.aceptar_invitacion_sin_cuenta(text,text);
create function public.aceptar_invitacion_sin_cuenta(p_codigo text,p_email text)
returns text language plpgsql security definer set search_path='' as $$
declare v_email text:=lower(trim(p_email)); v public.personas_confianza;
begin
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email)>120 then raise exception 'EMAIL_NO_VALIDO'; end if;
  select * into v from public.personas_confianza where codigo=p_codigo for update;
  if not found or v.estado<>'pendiente' then raise exception 'INVITACION_NO_VALIDA'; end if;
  if nullif(btrim(v.email),'') is not null then
    if lower(trim(v.email))<>v_email then raise exception 'INVITACION_EMAIL_DISTINTO'; end if;
    update public.personas_confianza set estado='aceptada',aceptada_en=now(),email=v_email where id=v.id;
    return 'aceptada';
  end if;
  -- Repetir enseguida con la misma dirección no manda otro email.
  if exists(select 1 from public.confirmaciones_email_v2 c where c.persona_id=v.id and c.email=v_email
    and c.codigo_invitacion=v.codigo and c.creado_en>now()-interval '2 minutes') then return 'confirmar'; end if;
  if (select count(*) from public.confirmaciones_email_v2 c where c.persona_id=v.id and c.creado_en>now()-interval '24 hours')>=5
    then raise exception 'DEMASIADOS_EMAILS'; end if;
  insert into public.confirmaciones_email_v2(persona_id,email,codigo_invitacion) values(v.id,v_email,v.codigo);
  perform public.despertar_trabajador_v2();
  return 'confirmar';
end $$;
revoke all on function public.aceptar_invitacion_sin_cuenta(text,text) from public,anon,authenticated;
grant execute on function public.aceptar_invitacion_sin_cuenta(text,text) to anon,authenticated;

create function public.confirmar_email_invitacion_v2(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.confirmaciones_email_v2; v public.personas_confianza;
begin
  select * into c from public.confirmaciones_email_v2 where token=p_token;
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
  select * into v from public.personas_confianza where id=c.persona_id for update;
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
  if v.estado='aceptada' and lower(btrim(v.email))=c.email then null;   -- segundo toque en el mismo enlace
  elsif v.estado<>'pendiente' or v.codigo<>c.codigo_invitacion or c.caduca_en<=now() then raise exception 'INVITACION_NO_VALIDA';
  else
    update public.personas_confianza set estado='aceptada',aceptada_en=now(),email=c.email where id=v.id;
    update public.confirmaciones_email_v2 set confirmada_en=now() where id=c.id;
  end if;
  return jsonb_build_object('email',c.email,'propietario',(select p.nombre from public.propietarios p where p.id=v.propietario_id));
end $$;
revoke all on function public.confirmar_email_invitacion_v2(text) from public,anon,authenticated;
grant execute on function public.confirmar_email_invitacion_v2(text) to anon,authenticated;

-- ============ 2. Emergencias ============

-- 2. Un escaneo real no es una prueba. Solo «Probar tu plan» crea avisos de prueba.
alter table public.avisos drop constraint aviso_solicitud_publica_tipo;
alter table public.avisos add constraint aviso_solicitud_publica_tipo
  check(solicitud_publica is null or tipo in ('encontrada','accidente','casa'));

-- 82. Un escaneo nuevo sobre una emergencia abierta avisa de la información nueva.
alter table public.eventos_aviso_v2 drop constraint eventos_aviso_v2_tipo_check;
alter table public.eventos_aviso_v2 add constraint eventos_aviso_v2_tipo_check
  check(tipo in ('nuevo','paso','sin_respuesta','me_encargo','estoy_bien','cobertura_perdida','aportacion'));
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
  limite numeric; v_aporte public.aportaciones_emergencia_v2; v_incidente uuid;
begin
  if p_solicitud is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  if p_codigo is null or p_codigo !~ '^[A-Za-z0-9]{1,16}$' then raise exception 'CODIGO_NO_VALIDO'; end if;
  v_tipo := case p_tipo when 'encontrada' then 'placa' when 'accidente' then 'tarjeta' when 'casa' then 'cartel' end;
  if v_tipo is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  -- Bloquear la pieza, si existe, hasta fin de transacción; revocación y nuevas escrituras se serializan.
  perform 1 from public.codigos_fisicos where codigo=upper(p_codigo) for share;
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
    select p.id into v_propietario from public.propietarios p where
      (v_tipo='tarjeta' and p.codigo_tarjeta=public.codigo_real(p_codigo,'tarjeta'))
      or (v_tipo='cartel' and p.codigo_cartel=public.codigo_real(p_codigo,'cartel') and p.cartel_qr<>'ninguno');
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
  if v_tipo='cartel' and not exists(select 1 from public.propietarios where id=v_propietario and cartel_qr<>'ninguno' and codigo_cartel=public.codigo_real(p_codigo,'cartel')) then raise exception 'CARTEL_NO_VALIDO'; end if;
  select * into v_anterior from public.avisos where solicitud_publica=p_solicitud;
  if found then
    if v_anterior.propietario_id=v_propietario and v_anterior.mascota_id is not distinct from v_mascota
      and v_anterior.tipo=p_tipo and v_anterior.mensaje is not distinct from mensaje_limpio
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
    and mascota_id is not distinct from v_mascota and creado_en>now()-interval '1 hour')>=limite
  then raise exception 'DEMASIADOS_AVISOS'; end if;
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,lugar,telefono,latitud,longitud,es_prueba,solicitud_publica)
  values(v_propietario,v_mascota,p_tipo,mensaje_limpio,lugar_limpio,telefono_limpio,p_latitud,p_longitud,false,p_solicitud);
end $function$;

CREATE OR REPLACE FUNCTION public.llamar_enviar_aviso(p_cuerpo jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  a public.avisos; c public.avisos_cadena; clase text; identidad text; turno integer;
begin
  if p_cuerpo ? 'cadena_id' then
    select * into strict c from public.avisos_cadena where id=(p_cuerpo->>'cadena_id')::uuid;
    select * into strict a from public.avisos where id=c.aviso_id;
    clase:='paso'; turno:=c.ronda; identidad:='paso:'||c.id;
  else
    select * into strict a from public.avisos where id=(p_cuerpo->>'aviso_id')::uuid;
    clase:=coalesce(p_cuerpo->>'evento','nuevo'); turno:=a.ronda_cadena;
    identidad:=a.id||':'||clase;
    if clase='aportacion' then identidad:=identidad||':'||(p_cuerpo->>'solicitud')::uuid; end if;
    if clase in ('sin_respuesta','me_encargo','cobertura_perdida') then
      identidad:=identidad||':'||turno;
      -- En la misma ronda, una persona nueva puede recibir otro turno y no responder.
      -- El máximo de paso diferencia agotamientos, sin duplicar la misma transición.
      if clase='sin_respuesta' then
        identidad:=identidad||':'||(select coalesce(max(paso),0) from public.avisos_cadena where aviso_id=a.id);
      end if;
    end if;
  end if;
  insert into public.eventos_aviso_v2(aviso_id,cadena_id,tipo,ronda,clave,caduca_en)
    values(a.id,c.id,clase,turno,identidad,
      case when clase in ('nuevo','estoy_bien') then now()+interval '24 hours'
        else greatest(now(),a.creado_en+interval '72 hours') end)
    on conflict(clave) do nothing;
  perform public.despertar_trabajador_v2();
end $function$;

-- 84. Las tres funciones antiguas entran por la nueva: reconocen un reintento y comparten límites.
-- Solo las usan páginas de la web anterior que sigan abiertas en algún móvil.
create function public.aviso_desde_web_anterior_v2(p_tipo text,p_codigo text,p_mensaje text,p_lugar text,p_telefono text,p_lat double precision,p_lon double precision)
returns void language plpgsql security definer set search_path='' as $$
declare v_mensaje text:=nullif(btrim(p_mensaje),''); v_tel text:=nullif(btrim(p_telefono),'');
  con_mapa boolean:=coalesce(p_lat between -90 and 90 and p_lon between -180 and 180,false);
begin
  -- Un teléfono mal escrito no impide avisar: se conserva dentro del mensaje.
  if v_tel is not null and (char_length(v_tel)>30 or v_tel !~ '^[+0-9 ()-]+$'
    or char_length(regexp_replace(v_tel,'[^0-9]','','g')) not between 9 and 15) then
    v_mensaje:=concat_ws(' · ',v_mensaje,'Teléfono indicado: '||left(v_tel,60)); v_tel:=null;
  end if;
  if p_tipo='encontrada' and v_mensaje is null and v_tel is null and not con_mapa then v_mensaje:='No ha dejado más datos.'; end if;
  perform public.registrar_aviso_v2(p_tipo,p_codigo,
    md5(concat_ws('|',p_tipo,upper(p_codigo),v_mensaje,p_lugar,v_tel,p_lat,p_lon,floor(extract(epoch from now())/300)))::uuid,
    v_mensaje,p_lugar,v_tel,case when con_mapa then p_lat end,case when con_mapa then p_lon end);
end $$;
revoke all on function public.aviso_desde_web_anterior_v2(text,text,text,text,text,double precision,double precision) from public,anon,authenticated;
create or replace function public.avisar_accidente(p_codigo text,p_mensaje text default null,p_lugar text default null,p_telefono text default null,
  p_latitud double precision default null,p_longitud double precision default null)
returns void language sql security definer set search_path='' as $$
  select public.aviso_desde_web_anterior_v2('accidente',p_codigo,p_mensaje,p_lugar,p_telefono,p_latitud,p_longitud); $$;
create or replace function public.avisar_casa(p_codigo text,p_mensaje text default null,p_telefono text default null,
  p_latitud double precision default null,p_longitud double precision default null)
returns void language sql security definer set search_path='' as $$
  select public.aviso_desde_web_anterior_v2('casa',p_codigo,p_mensaje,null,p_telefono,p_latitud,p_longitud); $$;
create or replace function public.avisar_encontrada(p_codigo text,p_mensaje text default null,p_telefono text default null,
  p_latitud double precision default null,p_longitud double precision default null)
returns void language sql security definer set search_path='' as $$
  select public.aviso_desde_web_anterior_v2('encontrada',p_codigo,p_mensaje,null,p_telefono,p_latitud,p_longitud); $$;

-- 77. Si no hay forma de avisar a un contacto, la cadena pasa al siguiente sin esperar.
alter table public.avisos_cadena add column sin_entrega_en timestamptz;
CREATE OR REPLACE FUNCTION public.avanzar_cadena(p_aviso uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.avisos;
  ultimo public.avisos_cadena;
  candidato record;
  ofrecidas uuid[];
  v_paso smallint;
  v_id uuid;
  espera integer;
  eliminadas integer;
  nombres text;
begin
  select * into v from public.avisos where id = p_aviso for update;
  if not found or v.tipo <> 'accidente' or not v.cobertura_individual or v.terminado_en is not null
     then return; end if;
  -- Quitar del conjunto activo solo fichas que han desaparecido realmente.
  -- No confundir la revocación del acceso con la eliminación de la mascota.
  delete from public.avisos_mascotas am where am.aviso_id=v.id
    and not exists(select 1 from public.mascotas m where m.id=am.mascota_id);
  get diagnostics eliminadas=row_count;
  if eliminadas>0 then
    update public.avisos set mascotas_eliminadas_v2=mascotas_eliminadas_v2+eliminadas where id=v.id;
  end if;
  if not exists(select 1 from public.avisos_mascotas am where am.aviso_id=v.id) then
    -- El accidente puede seguir activo, aunque no tenga mascotas asociadas.
    update public.avisos set resuelto_en=null,resuelto_por=null,cadena_agotada_en=null
      where id=v.id and (resuelto_en is not null or resuelto_por is not null or cadena_agotada_en is not null);
    update public.eventos_aviso_v2 set caduca_en=now() where aviso_id=v.id and caduca_en>now()
      and tipo in ('paso','sin_respuesta','me_encargo','cobertura_perdida');
    return;
  end if;
  if eliminadas>0 and not exists(
    select 1 from public.avisos_mascotas am left join public.avisos_cadena ac on ac.id=am.cubierta_por
    where am.aviso_id=v.id and (am.cubierta_por is null or not public.cuidador_elegible_aviso(v.id,ac.persona_id,am.mascota_id))
  ) then
    select string_agg(distinct ac.nombre, ', ' order by ac.nombre) into nombres
      from public.avisos_mascotas am join public.avisos_cadena ac on ac.id=am.cubierta_por where am.aviso_id=v.id;
    update public.avisos set resuelto_en=coalesce(resuelto_en,now()),resuelto_por=nombres,cadena_agotada_en=null where id=v.id;
    if v.resuelto_en is null and v.creado_en>now()-interval '72 hours' then
      perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v.id,'evento','me_encargo','ronda',v.ronda_cadena));
    end if;
    return;
  end if;
  if v.creado_en<=now()-interval '72 hours' then return; end if;
  -- Revalidar aunque la cadena anterior hubiese terminado por cobertura completa.
  update public.avisos_mascotas am set cubierta_por=null,aceptada_en=null,retirada_en=now()
    where am.aviso_id=v.id and am.cubierta_por is not null
      and not exists(select 1 from public.avisos_cadena ac where ac.id=am.cubierta_por
        and public.cuidador_elegible_aviso(v.id,ac.persona_id,am.mascota_id));
  if found then
    perform public.reabrir_cadena_v2(v.id);
    select * into v from public.avisos where id=p_aviso;
  end if;
  if v.resuelto_en is not null then return; end if;
  -- Bloqueo del aviso + comprobación del último paso dentro del bloqueo: cron simultáneo
  -- no puede saltarse el tiempo de espera ni crear dos pasos.
  select * into ultimo from public.avisos_cadena c where c.aviso_id = v.id and c.ronda=v.ronda_cadena order by c.paso desc limit 1;
  select espera_cadena_min into espera from public.propietarios where id = v.propietario_id;
  if ultimo.id is not null and ultimo.respuesta is null and ultimo.sin_entrega_en is null
     and ultimo.avisado_en > now() - make_interval(mins => coalesce(espera,15))
     and exists (select 1 from public.avisos_mascotas am
       where am.aviso_id = v.id and am.cubierta_por is null
         and am.mascota_id = any(ultimo.mascotas_ofrecidas)
         and public.cuidador_elegible_aviso(v.id,ultimo.persona_id,am.mascota_id)) then return; end if;

  select pc.id, pc.nombre into candidato from public.personas_confianza pc
  where pc.propietario_id = v.propietario_id and pc.estado = 'aceptada'
    and not exists (select 1 from public.avisos_cadena c where c.aviso_id = v.id and c.persona_id = pc.id and c.ronda=v.ronda_cadena)
    and exists (select 1 from public.avisos_mascotas am where am.aviso_id = v.id and am.cubierta_por is null
      and public.cuidador_elegible_aviso(v.id,pc.id,am.mascota_id)
      and not exists (select 1 from public.avisos_cadena anterior
        where anterior.aviso_id=v.id and anterior.persona_id=pc.id and anterior.respuesta is not null
        and am.mascota_id=any(anterior.mascotas_ofrecidas)))
  order by pc.orden,pc.creado_en,pc.id limit 1;

  if not found then
    if v.cadena_agotada_en is not null then return; end if;
    update public.avisos set cadena_agotada_en = now() where id = v.id;
    perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v.id,'evento','sin_respuesta','ronda',v.ronda_cadena));
    return;
  end if;
  select array_agg(am.mascota_id order by am.mascota_id) into ofrecidas from public.avisos_mascotas am
    where am.aviso_id = v.id and am.cubierta_por is null and public.cuidador_elegible_aviso(v.id,candidato.id,am.mascota_id)
    and not exists(select 1 from public.avisos_cadena anterior
       where anterior.aviso_id=v.id and anterior.persona_id=candidato.id and anterior.respuesta is not null
       and am.mascota_id=any(anterior.mascotas_ofrecidas));
  if coalesce(cardinality(ofrecidas),0) = 0 then return; end if; -- permisos cambiaron durante la consulta; cron reintentará
  select coalesce(max(paso),0)+1 into v_paso from public.avisos_cadena where aviso_id = v.id;
  -- Un contacto nuevo reanuda la misma ronda: no repetir los que ya recibieron su turno.
  if v.cadena_agotada_en is not null then
    update public.avisos set cadena_agotada_en=null,agotada_enviado_en=null where id=v.id;
  end if;
  insert into public.avisos_cadena(aviso_id,persona_id,nombre,paso,mascotas_ofrecidas,ronda)
    values (v.id,candidato.id,candidato.nombre,v_paso,ofrecidas,v.ronda_cadena) returning id into v_id;
  perform public.llamar_enviar_aviso(jsonb_build_object('cadena_id',v_id));
end $function$;

-- 85. El error de una emergencia no frena a las demás.
CREATE OR REPLACE FUNCTION public.revisar_cadenas()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v record;
begin
  for v in select a.id from public.avisos a where a.tipo='accidente' and a.cobertura_individual
    and a.terminado_en is null and (
      exists(select 1 from public.avisos_mascotas am where am.aviso_id=a.id
        and not exists(select 1 from public.mascotas m where m.id=am.mascota_id))
      or (a.creado_en>now()-interval '72 hours'
        and exists(select 1 from public.avisos_mascotas am where am.aviso_id=a.id)
        and ((a.resuelto_en is null and (a.cadena_agotada_en is null or exists (
      select 1 from public.personas_confianza pc
      where pc.propietario_id=a.propietario_id and pc.estado='aceptada'
        and not exists(select 1 from public.avisos_cadena c
          where c.aviso_id=a.id and c.persona_id=pc.id and c.ronda=a.ronda_cadena)
        and exists(select 1 from public.avisos_mascotas am
          where am.aviso_id=a.id and am.cubierta_por is null
            and public.cuidador_elegible_aviso(a.id,pc.id,am.mascota_id)
            and not exists(select 1 from public.avisos_cadena anterior
              where anterior.aviso_id=a.id and anterior.persona_id=pc.id
                and anterior.respuesta is not null and am.mascota_id=any(anterior.mascotas_ofrecidas)))
    ))) or exists (
      select 1 from public.avisos_mascotas am left join public.avisos_cadena ac on ac.id=am.cubierta_por
      where am.aviso_id=a.id and am.cubierta_por is not null
      and not public.cuidador_elegible_aviso(a.id,ac.persona_id,am.mascota_id)))))
    order by a.id
  loop
    begin
      perform public.avanzar_cadena(v.id);
    exception when others then
      raise warning 'revisar_cadenas: aviso % no ha podido avanzar (%)',v.id,sqlstate;
    end;
  end loop;
end $function$;

-- ============ 3. A quién se avisa ============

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
              or (c.evento_tipo='sin_respuesta' and ac.ronda=c.ronda and ac.respuesta is null and am.cubierta_por is null))))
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

-- 87. Un contacto que crea su cuenta entre medias sigue siendo la misma persona.
CREATE OR REPLACE FUNCTION public.destino_vigente_entrega_v2(p_entrega uuid)
 RETURNS TABLE(usuario_id uuid, persona_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select d.usuario_id,d.persona_id
  from public.entregas_aviso_v2 t
    join public.eventos_aviso_v2 e on e.id=t.evento_id
    join public.avisos a on a.id=e.aviso_id
    join lateral public.destinatarios_evento_v2(t.evento_id) d on d.alcance=t.alcance
      and (d.destinatario=t.destinatario or (
        t.usuario_id is null and t.destinatario='p:'||t.persona_id and d.persona_id=t.persona_id))
      and (d.persona_id is not distinct from t.persona_id or (
        e.tipo='nuevo' and a.mascota_id is not null and a.tipo in ('perdida','en_casa','busqueda_quitada','encontrada')
        and ((d.usuario_id is not null and d.usuario_id=t.usuario_id)
          or (d.usuario_id is null and t.usuario_id is null and t.destinatario like 'e:%' and d.destinatario=t.destinatario))))
    where t.id=p_entrega and (t.canal='email' or exists(
      select 1 from public.suscripciones_push s where s.id=t.suscripcion_id and s.usuario_id=t.usuario_id));
$function$;

-- ============ 4. Envío real ============

-- Una sola fila. solo_para permite probar con envíos reales a unas pocas direcciones.
create table public.entorno_v2(
  unica boolean primary key default true check(unica),
  envios_activos boolean not null default false,
  url_funciones text check(url_funciones ~ '^https?://[^/]+/functions/v1$'),
  secreto text not null default encode(extensions.gen_random_bytes(32),'hex'),
  solo_para text[],
  trabajador uuid,
  trabajador_hasta timestamptz,
  ultimo_trabajo_en timestamptz,
  check(not envios_activos or url_funciones is not null)
);
insert into public.entorno_v2(unica) values(true);
alter table public.entorno_v2 enable row level security;
revoke all on public.entorno_v2 from public,anon,authenticated;

-- Llama a una función del servidor sin frenar nunca lo que se está guardando.
create function public.llamar_funcion_v2(p_nombre text,p_cuerpo jsonb,p_espera integer default 60000)
returns void language plpgsql security definer set search_path='' as $$
declare x public.entorno_v2;
begin
  select * into x from public.entorno_v2;
  if not coalesce(x.envios_activos,false) then return; end if;
  perform net.http_post(url:=x.url_funciones||'/'||p_nombre,body:=p_cuerpo,
    headers:=jsonb_build_object('Content-Type','application/json','x-ap-trabajador',x.secreto),
    timeout_milliseconds:=p_espera);
exception when others then
  raise warning 'llamar_funcion_v2 %: %',p_nombre,sqlstate;
end $$;

create function public.despertar_trabajador_v2() returns void
language sql security definer set search_path='' as $$
  select public.llamar_funcion_v2('procesar-avisos','{}'::jsonb); $$;

create function public.hay_envios_pendientes_v2() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.eventos_aviso_v2 where planificado_en is null and caduca_en>now())
    or exists(select 1 from public.entregas_aviso_v2 where estado in ('pendiente','reintento','en_proceso')
      and siguiente_en<=now() and (lease_hasta is null or lease_hasta<=now()))
    or exists(select 1 from public.confirmaciones_email_v2 where estado='pendiente' and siguiente_en<=now() and caduca_en>now()); $$;

-- La red de seguridad: cada minuto, si queda algo por enviar.
create function public.revisar_envios_v2() returns void
language plpgsql security definer set search_path='' as $$
begin if public.hay_envios_pendientes_v2() then perform public.despertar_trabajador_v2(); end if; end $$;

-- 97. Fotos retiradas: se eliminan del almacén una vez por hora.
create function public.revisar_limpieza_v2() returns void
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.fotos_pendientes_borrado_v2 where limpiada_en is null and retirada_en<now()-interval '1 hour')
    or exists(select 1 from public.bajas_cuenta_v2 where completada_en<now()-interval '7 days') then
    perform public.llamar_funcion_v2('eliminar-cuenta','{"accion":"limpiar"}'::jsonb);
  end if;
  delete from public.confirmaciones_email_v2 where caduca_en<now()-interval '7 days';
end $$;

create function public.comprobar_trabajador_v2(p_secreto text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select extensions.digest(x.secreto,'sha256')=extensions.digest(p_secreto,'sha256') from public.entorno_v2 x),false); $$;

-- Un solo trabajador a la vez, para no superar el ritmo que admite el proveedor de email.
create function public.tomar_turno_avisos_v2(p_trabajador uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.entorno_v2 set trabajador=p_trabajador,trabajador_hasta=now()+interval '60 seconds',ultimo_trabajo_en=now()
    where envios_activos and (trabajador is null or trabajador=p_trabajador or trabajador_hasta<=now());
  return found;
end $$;
-- Devuelve true si entró trabajo mientras se terminaba: hay que dar otra vuelta.
create function public.soltar_turno_avisos_v2(p_trabajador uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  update public.entorno_v2 set trabajador=null,trabajador_hasta=null where trabajador=p_trabajador;
  return found and public.hay_envios_pendientes_v2();
end $$;

-- Lo urgente primero: emergencias, búsquedas, el resto y los simulacros.
create function public.prioridad_aviso_v2(p_tipo text,p_prueba boolean) returns integer
language sql immutable set search_path='' as $$
  select case when p_prueba then 3 when p_tipo in ('accidente','casa') then 0
    when p_tipo in ('encontrada','perdida') then 1 else 2 end; $$;

CREATE OR REPLACE FUNCTION public.planificar_evento_v2(p_evento uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Contacto sin email ni móvil con notificaciones: no hacer esperar a los siguientes.
  if e.tipo='paso' and not exists(select 1 from public.entregas_aviso_v2 t where t.evento_id=e.id) then
    update public.avisos_cadena set sin_entrega_en=now() where id=e.cadena_id and respuesta is null and sin_entrega_en is null;
  end if;
  update public.eventos_aviso_v2 set planificado_en=now() where id=e.id;
end $function$;

create function public.planificar_pendientes_v2(p_limite integer default 50) returns integer
language plpgsql security definer set search_path='' as $$
declare v_evento uuid; n integer:=0;
begin
  for v_evento in select e.id from public.eventos_aviso_v2 e join public.avisos a on a.id=e.aviso_id
    where e.planificado_en is null and e.caduca_en>now()
    order by public.prioridad_aviso_v2(a.tipo,a.es_prueba),e.creado_en,e.id
    limit least(100,greatest(1,coalesce(p_limite,50))) for update of e skip locked
  loop
    begin
      perform public.planificar_evento_v2(v_evento); n:=n+1;
    exception when others then raise warning 'planificar_pendientes_v2: % (%)',v_evento,sqlstate;
    end;
  end loop;
  return n;
end $$;

-- 77. Se reintenta mientras el aviso siga siendo útil. «Fallida» es solo un rechazo definitivo.
alter table public.entregas_aviso_v2 drop constraint entregas_aviso_v2_intentos_check;
alter table public.entregas_aviso_v2 add constraint entregas_aviso_v2_intentos_check check(intentos>=0);
create or replace function public.reservar_entregas_v2(p_limite integer default 20)
returns setof public.entregas_aviso_v2 language plpgsql security definer set search_path='' as $$
declare t public.entregas_aviso_v2; vigente record;
begin
  for t in select x.* from public.entregas_aviso_v2 x
      join public.eventos_aviso_v2 e on e.id=x.evento_id join public.avisos a on a.id=e.aviso_id
    where x.estado in ('pendiente','reintento','en_proceso')
      and x.siguiente_en<=now() and (x.lease_hasta is null or x.lease_hasta<=now())
    order by public.prioridad_aviso_v2(a.tipo,a.es_prueba),x.siguiente_en,x.id
    limit least(50,greatest(1,coalesce(p_limite,20))) for update of x skip locked
  loop
    select * into vigente from public.destino_vigente_entrega_v2(t.id);
    if not found then
      update public.entregas_aviso_v2 set estado='omitida',motivo='ya_no_vigente',
        lease_id=null,lease_hasta=null,actualizado_en=now() where id=t.id;
    else
      update public.entregas_aviso_v2 set estado='en_proceso',intentos=intentos+1,persona_id=vigente.persona_id,
        lease_id=gen_random_uuid(),lease_hasta=now()+interval '90 seconds',actualizado_en=now() where id=t.id returning * into t;
      return next t;
    end if;
  end loop;
end $$;

create or replace function public.finalizar_entrega_v2(p_id uuid,p_lease uuid,p_resultado text,p_motivo text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare t public.entregas_aviso_v2; espera integer; urgente boolean; v_paso uuid;
begin
  if p_resultado is null or p_resultado not in ('aceptada','reintento','fallida','omitida')
    or (p_motivo is not null and p_motivo not in ('temporal','sin_destino','rechazo','ya_no_vigente','timeout','dispositivo_retirado'))
    then raise exception 'RESULTADO_NO_VALIDO'; end if;
  select * into t from public.entregas_aviso_v2 where id=p_id and lease_id=p_lease
    and estado='en_proceso' and lease_hasta>now() for update;
  if not found then return false; end if;
  select public.prioridad_aviso_v2(a.tipo,a.es_prueba)=0,e.cadena_id into urgente,v_paso
    from public.eventos_aviso_v2 e join public.avisos a on a.id=e.aviso_id where e.id=t.evento_id;
  -- 15 s, 30 s, 1 min, 2 min… hasta 2 minutos en una emergencia y 10 en lo demás.
  espera:=least(case when urgente then 120 else 600 end,15*power(2,least(t.intentos-1,10))::integer);
  update public.entregas_aviso_v2 set estado=p_resultado,motivo=p_motivo,
    siguiente_en=case when p_resultado='reintento' then now()+make_interval(secs=>espera) else siguiente_en end,
    lease_id=null,lease_hasta=null,actualizado_en=now() where id=t.id;
  -- 95. El móvil ya no acepta notificaciones: se retira, y la persona puede volver a activarlas.
  if p_motivo='dispositivo_retirado' then delete from public.suscripciones_push where id=t.suscripcion_id; end if;
  if v_paso is not null and p_resultado in ('fallida','omitida') and not exists(select 1 from public.entregas_aviso_v2 x
    where x.evento_id=t.evento_id and x.estado not in ('fallida','omitida')) then
    update public.avisos_cadena set sin_entrega_en=now() where id=v_paso and respuesta is null and sin_entrega_en is null;
  end if;
  return true;
end $$;

-- Todo lo que necesita el mensaje, comprobado justo antes de enviarlo. Los datos del accidente
-- solo salen para la persona afectada y sus contactos; quien comparte la mascota recibe un texto sin detalles.
create function public.contexto_entrega_v2(p_entrega uuid,p_lease uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare t public.entregas_aviso_v2; e public.eventos_aviso_v2; a public.avisos; d record; m public.mascotas;
  ap public.aportaciones_emergencia_v2; paso public.avisos_cadena; dueno public.propietarios;
  v_email text; v_movil jsonb; de_mascota boolean; completo boolean; nombres text[]; permitidos text[];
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
  if t.alcance='contacto' and a.tipo='accidente' then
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
  return jsonb_build_object('entrega',t.id,'canal',t.canal,'alcance',t.alcance,'tipo_evento',e.tipo,
    'email',v_email,'movil',v_movil,'token',paso.token,'se_encargaba',coalesce(paso.respuesta='me_encargo',false),
    'propietario',case when t.alcance='copropietario' and not de_mascota then null else dueno.nombre end,
    'espera',coalesce(dueno.espera_cadena_min,15),
    'mascota',m.nombre,'codigo_placa',m.codigo_placa,'mascotas',to_jsonb(nombres),
    'aviso',jsonb_build_object('id',a.id,'tipo',a.tipo,'es_prueba',a.es_prueba,'resuelto_por',
        case when t.alcance='copropietario' then null else a.resuelto_por end,
      'mensaje',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.mensaje else ap.mensaje end end,
      'lugar',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.lugar else ap.lugar end end,
      'telefono',case when completo then case when ap.solicitud is null then a.telefono else ap.telefono end end,
      'latitud',case when completo then case when ap.solicitud is null then a.latitud else ap.latitud end end,
      'longitud',case when completo then case when ap.solicitud is null then a.longitud else ap.longitud end end,
      'creado_en',coalesce(ap.creado_en,a.creado_en)));
end $$;

-- Emails para confirmar la dirección de un contacto (86).
create function public.reservar_confirmaciones_v2(p_limite integer default 10) returns jsonb
language plpgsql security definer set search_path='' as $$
declare resultado jsonb;
begin
  with lote as (
    select c.id from public.confirmaciones_email_v2 c join public.personas_confianza p on p.id=c.persona_id
      where c.estado='pendiente' and c.siguiente_en<=now() and c.caduca_en>now()
        and p.estado='pendiente' and p.codigo=c.codigo_invitacion
      order by c.creado_en,c.id limit least(20,greatest(1,coalesce(p_limite,10))) for update of c skip locked
  ), tomadas as (
    update public.confirmaciones_email_v2 c set intentos=c.intentos+1,
      siguiente_en=now()+make_interval(secs=>least(600,60*power(2,least(c.intentos,5))::integer))
      from lote where c.id=lote.id returning c.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'email',c.email,'token',c.token,
    'contacto',p.nombre,'propietario',d.nombre)),'[]'::jsonb) into resultado
    from tomadas c join public.personas_confianza p on p.id=c.persona_id join public.propietarios d on d.id=p.propietario_id
    where (select x.solo_para is null or c.email=any(x.solo_para) from public.entorno_v2 x);
  return resultado;
end $$;
create function public.finalizar_confirmacion_v2(p_id uuid,p_resultado text) returns void
language sql security definer set search_path='' as $$
  update public.confirmaciones_email_v2 set estado=p_resultado where id=p_id and p_resultado in ('aceptada','fallida'); $$;

-- La Comunidad usa la misma configuración, sin direcciones escritas en el código.
CREATE OR REPLACE FUNCTION public.avisar_a_comunidad()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  cuerpo jsonb;
begin
  if new.modo_perdida and new.avisar_comunidad and new.busqueda_latitud is not null
     and (not old.modo_perdida or not old.avisar_comunidad
          or new.busqueda_latitud is distinct from old.busqueda_latitud
          or new.busqueda_longitud is distinct from old.busqueda_longitud) then
    cuerpo := jsonb_build_object('mascota_id', new.id, 'tipo', 'busqueda');
  elsif old.modo_perdida and not new.modo_perdida and old.perdida_desde is not null then
    cuerpo := jsonb_build_object('mascota_id', new.id, 'tipo', 'en_casa', 'perdida_desde', old.perdida_desde);
  else
    return new;
  end if;

  perform public.llamar_funcion_v2('alertar-comunidad',cuerpo,20000);
  return new;
exception when others then
  raise warning 'avisar_a_comunidad: %', sqlerrm;
  return new;
end;
$function$;

-- El resumen de envíos que ve cada titular. «Con retraso»: tres intentos o más sin conseguirlo.
CREATE OR REPLACE FUNCTION public.resumen_entregas_aviso_v2(p_aviso uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with propio as (
    select a.id from public.avisos a where a.id=p_aviso and a.propietario_id=auth.uid()
  ), eventos as (
    select e.id,e.planificado_en,e.tipo,
      case e.tipo when 'estoy_bien' then 'cierre' when 'nuevo' then 'inicio' else 'seguimiento' end fase,
      (e.caduca_en>now()) disponible
    from public.eventos_aviso_v2 e join propio p on p.id=e.aviso_id
    -- El inicio de un simulacro no se envía a nadie: empieza con el primer contacto.
    where not (e.tipo='nuevo' and exists(select 1 from public.avisos a where a.id=e.aviso_id and a.es_prueba))
  ), fases as (
    select e.fase,count(*) eventos,
      count(*) filter(where e.planificado_en is null and e.disponible) por_planificar,
      count(*) filter(where e.planificado_en is null and not e.disponible) sin_planificar,
      count(*) filter(where e.planificado_en is not null and not exists(
        select 1 from public.entregas_aviso_v2 t where t.evento_id=e.id)) sin_entregas
    from eventos e group by e.fase
  ), canales as (
    select e.fase,t.canal,
      count(*) filter(where t.estado='aceptada') aceptadas,
      count(*) filter(where t.estado='fallida') fallidas,
      count(*) filter(where t.estado='omitida') omitidas,
      count(*) filter(where t.estado in ('pendiente','reintento','en_proceso') and e.disponible) pendientes,
      count(*) filter(where t.estado in ('pendiente','reintento','en_proceso') and not e.disponible) detenidas,
      count(*) filter(where t.estado='reintento' and t.intentos>=3 and e.disponible) con_retraso
    from eventos e join public.entregas_aviso_v2 t on t.evento_id=e.id
    group by e.fase,t.canal
  )
  select case when exists(select 1 from propio) then jsonb_build_object(
    'fases',coalesce((select jsonb_agg(to_jsonb(f) order by f.fase) from fases f),'[]'::jsonb),
    'canales',coalesce((select jsonb_agg(to_jsonb(c) order by c.fase,c.canal) from canales c),'[]'::jsonb)
  ) else null end;
$function$;

-- Ya no hacen falta la ventana ni las listas del simulacro aislado (SQL 64 y 65).
drop function public.autorizar_envio_prueba_v2(uuid,uuid,text,text);
drop function public.contexto_entrega_prueba_v2(uuid,uuid);
drop function public.reservar_entregas_prueba_v2(integer);
drop function public.planificar_pruebas_pendientes_v2(integer);
drop function public.evento_en_ventana_prueba_v2(uuid);
drop table public.transporte_dispositivos_v2,public.transporte_emails_v2,public.transporte_cuentas_v2,public.transporte_ventana_v2;
alter table public.entregas_aviso_v2 drop column huella_envio;

revoke all on function public.llamar_funcion_v2(text,jsonb,integer),public.despertar_trabajador_v2(),public.hay_envios_pendientes_v2(),
  public.revisar_envios_v2(),public.revisar_limpieza_v2(),public.comprobar_trabajador_v2(text),public.tomar_turno_avisos_v2(uuid),
  public.soltar_turno_avisos_v2(uuid),public.prioridad_aviso_v2(text,boolean),public.planificar_pendientes_v2(integer),
  public.contexto_entrega_v2(uuid,uuid),public.reservar_confirmaciones_v2(integer),public.finalizar_confirmacion_v2(uuid,text)
  from public,anon,authenticated;
grant execute on function public.comprobar_trabajador_v2(text),public.tomar_turno_avisos_v2(uuid),public.soltar_turno_avisos_v2(uuid),
  public.planificar_pendientes_v2(integer),public.contexto_entrega_v2(uuid,uuid),
  public.reservar_confirmaciones_v2(integer),public.finalizar_confirmacion_v2(uuid,text) to service_role;

-- Tareas programadas. No llaman a nada mientras envios_activos sea false.
select cron.schedule('enviar-avisos','* * * * *','select public.revisar_envios_v2()');
select cron.schedule('limpiar-fotos','17 * * * *','select public.revisar_limpieza_v2()');

-- Los objetos encontrados se guardaban siempre como prueba y su dueño no recibía ningún aviso.
create or replace function public.avisar_objeto_encontrado(
  p_codigo text, p_solicitud uuid, p_objeto text, p_mensaje text default null,
  p_lugar text default null, p_telefono text default null, p_email text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_propietario uuid;
  v_telefono text := nullif(btrim(coalesce(p_telefono,'')), '');
  v_email text := nullif(btrim(coalesce(p_email,'')), '');
  v_objeto text;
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
  insert into public.avisos(propietario_id,tipo,mensaje,lugar,telefono,email_contacto,solicitud_objeto,es_prueba)
  values(v_propietario,'objeto_encontrado',left(v_objeto || coalesce(': ' || nullif(btrim(p_mensaje),''),''),1000),
    left(nullif(btrim(p_lugar),''),200),v_telefono,v_email,p_solicitud,false);
end $$;


-- Quien tenga abierta la web anterior recibe un mensaje que se entiende.
create or replace function public.responder_alerta(p_token text,p_respuesta text)
returns void language plpgsql security definer set search_path = '' as $$
begin raise exception 'Hemos actualizado la web. Recarga esta página y vuelve a responder.'; end $$;

commit;
