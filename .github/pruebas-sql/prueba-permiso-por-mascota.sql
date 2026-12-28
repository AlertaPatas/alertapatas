-- Un contacto que ya ha aceptado tiene que decir que sí a cada mascota nueva, y se entera por email y notificación (SQL 89)
do $$ declare ana uuid; ben uuid; eva uuid; luna uuid; rayo uuid; nube uuid; kira uuid; p uuid; q uuid; c text; t text; t2 text; s record; j jsonb; v jsonb; n int;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); eva:=prueba.usuario('Eva','eva@prueba.test');
  luna:=prueba.mascota(ana,'Luna','gato'); p:=gen_random_uuid(); q:=gen_random_uuid();
  -- Ben acepta con su cuenta; Pau, solo con su email
  perform prueba.como(ana);
  select x->>'codigo' into c from public.crear_contacto_v2(p,'Ben',null,null,null,array[luna]) x;
  perform prueba.como(ben); perform public.aceptar_invitacion(c);
  perform prueba.igual('la invitación sigue bastando para la primera',(select count(*)::text from public.mascotas),'1');
  perform prueba.como(ana);
  select x->>'codigo' into c from public.crear_contacto_v2(q,'Pau',null,'pau@prueba.test',null,array[luna]) x;
  perform prueba.como(null); perform public.aceptar_invitacion_sin_cuenta(c,'pau@prueba.test');
  perform prueba.servidor(); update public.correos_cuenta_v2 set estado='omitida';
  insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) values(ben,'https://fcm.googleapis.com/x','k','a');

  -- 1. Un caballo nuevo: no se puede asignar sin preguntar
  rayo:=prueba.mascota(ana,'Rayo','caballo'); nube:=prueba.mascota(ana,'Nube');
  perform prueba.como(ana);
  perform prueba.falla('no entra directo',format('insert into public.confianza_mascotas(persona_id,mascota_id) values(%L,%L)',p,rayo),'CONTACTO_DEBE_ACEPTAR');
  perform prueba.falla('ni quien aceptó por email',format('insert into public.confianza_mascotas(persona_id,mascota_id) values(%L,%L)',q,rayo),'CONTACTO_DEBE_ACEPTAR');
  perform prueba.igual('queda pendiente',public.pedir_consentimiento_v2(p,rayo)->>'estado','pendiente');
  perform public.pedir_consentimiento_v2(p,nube); perform public.pedir_consentimiento_v2(p,nube);
  -- Lo que ya aceptó se puede quitar y volver a poner
  delete from public.confianza_mascotas where persona_id=q and mascota_id=luna;
  insert into public.confianza_mascotas(persona_id,mascota_id) values(q,luna);
  perform prueba.falla('Ana no ve la llave del enlace','select token from public.enlaces_confianza_v2','permission denied');
  perform prueba.como(ben); perform prueba.igual('sin aceptar no ve la ficha',(select count(*)::text from public.mascotas where id=rayo),'0');

  -- 2. El aviso
  perform prueba.servidor(); update public.confianza_consentimientos_v2 set pedida_en=now()-interval '1 minute' where mascota_id=rayo;
  perform prueba.igual('un solo aviso para las dos',(select count(*)::text from public.correos_cuenta_v2 where estado='pendiente'),'1');
  perform prueba.igual('espera dos minutos',jsonb_array_length(public.reservar_correos_cuenta_v2(10,true))::text,'0');
  update public.correos_cuenta_v2 set siguiente_en=now() where estado='pendiente';
  perform prueba.igual('la función anterior no lo recibe',jsonb_array_length(public.reservar_correos_cuenta_v2(10))::text,'0');
  j:=public.reservar_correos_cuenta_v2(10,true)->0; t:=j->>'codigo';
  perform prueba.igual('a su cuenta, con las dos mascotas',j->>'email'||'/'||(j->>'invita')||'/'||(j->>'mascotas'),'ben@prueba.test/Ana/["Rayo", "Nube"]');
  perform prueba.igual('y a su móvil',jsonb_array_length(j->'moviles')::text,'1');
  update public.correos_cuenta_v2 set siguiente_en=now() where estado='pendiente';
  j:=public.reservar_correos_cuenta_v2(10,true)->0;
  perform prueba.igual('al reintentar, el mismo enlace y sin repetir la notificación',(j->>'codigo'=t)::text||(j->>'moviles' is null)::text,'truetrue');
  perform public.finalizar_correo_cuenta_v2((j->>'id')::uuid,'aceptada');

  -- 3. Responder desde el enlace, sin sesión
  perform prueba.como(null); v:=public.ver_solicitudes_enlace_v2(t);
  perform prueba.igual('solo nombres',(select string_agg(k,',' order by k) from jsonb_object_keys(v->'solicitudes'->0) k),'generacion,id,mascota,propietario');
  perform prueba.cierto('un enlace inventado no enseña nada',public.ver_solicitudes_enlace_v2('x') is null);
  perform prueba.falla('ni responde',format('select public.responder_solicitud_enlace_v2(''x'',%L,1,''acepto'')',v->'solicitudes'->0->>'id'),'SOLICITUD_YA_NO_VALE');
  perform prueba.igual('acepta a Rayo',public.responder_solicitud_enlace_v2(t,(v->'solicitudes'->0->>'id')::uuid,1,'acepto'),'aceptada');
  perform prueba.igual('repetirlo da lo mismo',public.responder_solicitud_enlace_v2(t,(v->'solicitudes'->0->>'id')::uuid,1,'acepto'),'aceptada');
  perform prueba.igual('y dice que no a Nube',public.responder_solicitud_enlace_v2(t,(v->'solicitudes'->1->>'id')::uuid,1,'no'),'rechazada');
  perform prueba.igual('no queda nada',jsonb_array_length(public.ver_solicitudes_enlace_v2(t)->'solicitudes')::text,'0');
  perform prueba.como(ben); perform prueba.igual('ahora ve a Luna y a Rayo',(select string_agg(nombre,',' order by nombre) from public.mascotas),'Luna,Rayo');
  perform prueba.servidor();
  perform prueba.igual('Ana se entera del no',(select count(*)::text from public.avisos where tipo='confianza_baja' and mascota_id=nube and mensaje='Ben'),'1');
  perform prueba.como(ana);
  perform prueba.falla('y espera una semana',format('select public.pedir_consentimiento_v2(%L,%L)',p,nube),'DEMASIADAS_SOLICITUDES');

  -- 4. Quien aceptó solo con su email
  perform public.pedir_consentimiento_v2(q,rayo);
  perform prueba.servidor(); update public.correos_cuenta_v2 set siguiente_en=now() where estado='pendiente';
  j:=public.reservar_correos_cuenta_v2(10,true)->0; t2:=j->>'codigo';
  perform prueba.igual('le llega a su email',j->>'email','pau@prueba.test');
  perform prueba.cierto('cada contacto tiene su enlace',t2<>t);
  perform prueba.como(null);
  perform prueba.falla('el de Ben no responde por Pau',format('select public.responder_solicitud_enlace_v2(%L,%L,1,''acepto'')',t,public.ver_solicitudes_enlace_v2(t2)->'solicitudes'->0->>'id'),'SOLICITUD_YA_NO_VALE');
  perform public.responder_solicitud_enlace_v2(t2,(public.ver_solicitudes_enlace_v2(t2)->'solicitudes'->0->>'id')::uuid,1,'acepto');
  perform prueba.servidor(); perform prueba.igual('asignada',(select count(*)::text from public.confianza_mascotas where persona_id=q and mascota_id=rayo),'1');
  update public.enlaces_confianza_v2 set caduca_en=now()-interval '1 day' where persona_id=q;
  perform prueba.cierto('caducado, no sirve',public.ver_solicitudes_enlace_v2(t2) is null);
  update auth.users set email='ben2@prueba.test' where id=ben;
  perform prueba.cierto('tras cambiar de email, el enlace del anterior no sirve',public.ver_solicitudes_enlace_v2(t) is null);

  -- 5. Cancelar
  kira:=prueba.mascota(ana,'Kira'); update public.correos_cuenta_v2 set estado='omitida';
  perform prueba.como(ana); perform public.pedir_consentimiento_v2(p,kira); perform public.cancelar_consentimiento_v2(p,kira);
  perform prueba.igual('como si no se hubiera pedido',(select count(*)::text from public.confianza_consentimientos_v2 where mascota_id=kira),'0');
  perform prueba.servidor(); update public.correos_cuenta_v2 set siguiente_en=now() where estado='pendiente';
  perform prueba.igual('y no se envía',jsonb_array_length(public.reservar_correos_cuenta_v2(10,true))::text,'0');
  perform prueba.igual('ni queda esperando',(select count(*)::text from public.correos_cuenta_v2 where estado='pendiente'),'0');
  perform prueba.como(ben); perform public.dejar_de_cuidar(p,rayo);
  perform prueba.como(ana); perform public.pedir_consentimiento_v2(p,rayo); perform public.cancelar_consentimiento_v2(p,rayo);
  perform prueba.igual('si dejó de cuidarla, se recuerda',(select estado from public.confianza_consentimientos_v2 where persona_id=p and mascota_id=rayo),'renunciada');

  -- 6. Lo que ya se cuidaba antes del SQL 89 sigue igual
  perform prueba.servidor();
  perform prueba.igual('toda asignación tiene su sí',(select count(*)::text from public.confianza_mascotas cm join public.personas_confianza pc on pc.id=cm.persona_id and pc.estado='aceptada'
    where public.falta_consentimiento_v2(cm.persona_id,cm.mascota_id)),'0');
end $$;
