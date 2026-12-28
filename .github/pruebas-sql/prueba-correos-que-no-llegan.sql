-- Correos que no llegan: el contacto deja de contar y la emergencia sigue con el siguiente (SQL 80 y 85)
create function prueba.aviso_correo(p_id text,p_tipo text,p_email text,p_cuando timestamptz default clock_timestamp(),p_envio text default null) returns text language sql security definer as $$ select public.registrar_estado_correo_v2(p_id,p_tipo,array[p_email],p_cuando,p_envio)::text $$;
-- El número del último correo que salió para una persona en una alerta
create function prueba.envio(p_aviso uuid,p_persona uuid) returns text language sql security definer as $$ select s.proveedor from public.correos_envios_v2 s join public.entregas_aviso_v2 t on t.id=s.entrega_id join public.eventos_aviso_v2 e on e.id=t.evento_id where e.aviso_id=p_aviso and t.persona_id=p_persona order by e.creado_en desc limit 1 $$;
create function prueba.despachar() returns void language plpgsql security definer as $$ declare t record; begin
  perform public.planificar_pendientes_v2(50);
  for t in select * from public.reservar_entregas_v2(50) loop perform public.terminar_envio_v2(t.id,t.lease_id,'aceptada',null,case when t.canal='email' then 'env-'||t.id end); end loop; end $$;
create function prueba.turnos(p_a uuid) returns text language sql security definer as $$ select string_agg(nombre||case when sin_entrega_en is null then '' else '-' end,',' order by paso) from public.avisos_cadena where aviso_id=p_a $$;
create function prueba.canal(p uuid) returns text language sql as $$ select email::text||movil from public.canales_contactos_v2() where persona_id=p $$;
do $$ declare ana uuid; luis uuid; jefa uuid; pl uuid; pm uuid; a uuid; t text; b uuid; begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); luis:=prueba.usuario('Luis','luis@prueba.test'); jefa:=prueba.usuario('Jefa','jefa@prueba.test'); insert into public.administradores(usuario_id) values(jefa);
  perform prueba.mascota(ana,'Luna'); select codigo_tarjeta into t from public.propietarios where id=ana;
  insert into public.personas_confianza(propietario_id,nombre,email,estado,aceptada_en,orden) values(ana,'Mar','Mar@prueba.test ','aceptada',now(),1) returning id into pm;
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Luis','viejo@prueba.test',luis,'aceptada',now(),2) returning id into pl;
  perform prueba.como(ana); perform prueba.igual('al principio se puede avisar',prueba.canal(pm),'truefalse');
  perform prueba.falla('nadie lo anota desde la web','select public.registrar_estado_correo_v2(''x'',''rechazado'',array[''a@b.c''],now())','permission denied');
  perform prueba.falla('ni lee la lista','select * from public.correos_rotos_v2','permission denied');
  perform prueba.falla('ni las cantidades','select * from public.admin_estado_correos_v2()','NO_AUTORIZADO'); perform prueba.servidor();
  -- Emergencia: Mar primero
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente',t,gen_random_uuid(),'x','y','600111222'); perform prueba.servidor();
  select id into a from public.avisos where propietario_id=ana and tipo='accidente'; perform prueba.despachar();
  perform prueba.igual('le toca a Mar',prueba.turnos(a),'Mar');
  perform prueba.igual('un correo de otra persona no cambia nada',prueba.aviso_correo('e0','rechazado','otra@prueba.test')||prueba.turnos(a),'trueMar');
  perform prueba.igual('marcarlo como no deseado no salta el turno',prueba.aviso_correo('e1','no_deseado','mar@prueba.test',clock_timestamp(),prueba.envio(a,pm))||prueba.turnos(a),'trueMar');
  perform prueba.igual('el rechazo de otro correo a la misma dirección no salta el turno',prueba.aviso_correo('e1b','rechazado','mar@prueba.test',clock_timestamp(),'otro-envio')||prueba.aviso_correo('e1c','rechazado','mar@prueba.test')||prueba.turnos(a),'truetrueMar');
  perform prueba.igual('rechazado: sigue con Luis sin esperar',prueba.aviso_correo('e2','rechazado','MAR@prueba.test',clock_timestamp(),prueba.envio(a,pm))||prueba.turnos(a),'trueMar-,Luis');
  perform prueba.igual('repetido, no se cuenta dos veces',prueba.aviso_correo('e2','rechazado','mar@prueba.test'),'false');
  perform prueba.como(ana); perform prueba.igual('Ana lo ve',prueba.canal(pm),'falsefalse'); perform prueba.igual('el correo viejo de Luis no importa: cuenta el de su cuenta',prueba.canal(pl),'truefalse'); perform prueba.servidor();
  -- Luis recibe también en el móvil: aunque falle el correo, sigue su turno
  insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) values(luis,'https://fcm.googleapis.com/prueba','x','y'); perform prueba.despachar();
  perform prueba.igual('con móvil no pierde el turno',prueba.aviso_correo('e3','rechazado','luis@prueba.test',clock_timestamp(),prueba.envio(a,pl))||prueba.turnos(a),'trueMar-,Luis');
  perform prueba.como(ana); perform prueba.igual('y aún se puede avisar',prueba.canal(pl),'falsetrue'); perform prueba.servidor();
  -- Recuperación
  perform prueba.aviso_correo('e4','entregado','mar@prueba.test',now()-interval '1 day'); perform prueba.como(ana); perform prueba.igual('una entrega anterior no lo arregla',prueba.canal(pm),'falsefalse'); perform prueba.servidor();
  perform prueba.aviso_correo('e5','entregado','mar@prueba.test',clock_timestamp()+interval '1 second'); perform prueba.como(ana); perform prueba.igual('una posterior, sí',prueba.canal(pm),'truefalse'); perform prueba.servidor();
  perform prueba.aviso_correo('e6','rechazado','mar@prueba.test',now()-interval '1 hour'); perform prueba.como(ana); perform prueba.igual('un rechazo antiguo que llega tarde no la vuelve a estropear',prueba.canal(pm),'truefalse'); perform prueba.servidor();
  perform prueba.aviso_correo('e7','rechazado','mar@prueba.test',clock_timestamp()+interval '3 seconds'); perform prueba.aviso_correo('e8','no_deseado','mar@prueba.test',clock_timestamp()+interval '2 seconds');
  perform prueba.igual('ni cambia el motivo',(select motivo from public.correos_rotos_v2 where huella=public.huella_email_v2('mar@prueba.test')),'rechazado');
  perform prueba.falla('un tipo raro no vale','select public.registrar_estado_correo_v2(''e9'',''abierto'',array[''a@b.c''],now())','AVISO_NO_VALIDO');
  perform prueba.cierto('sin direcciones guardadas',not exists(select 1 from public.correos_rotos_v2 where huella like '%@%') and not exists(select 1 from public.correos_eventos_v2 where id like '%@%'));
  perform prueba.como(jefa); perform prueba.igual('el panel ve cantidades',(select string_agg(tipo||total,',' order by tipo) from public.admin_estado_correos_v2()),'entregado2,no_deseado2,rechazado7'); perform prueba.servidor();
end $$;
