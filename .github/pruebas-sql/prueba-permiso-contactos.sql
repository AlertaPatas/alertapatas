-- Vincular contactos aceptados con su cuenta y pedir permiso tras una renuncia (SQL 72)
do $$ declare ana uuid; ben uuid; cid uuid; dani uuid; eva uuid; luna uuid; sol uuid; toby uuid; p uuid; q uuid; c text; s record; n int; a uuid;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test');
  luna:=prueba.mascota(ana,'Luna'); sol:=prueba.mascota(ana,'Sol'); toby:=prueba.mascota(ana,'Toby');

  -- 1. Ya tiene cuenta y acepta solo con su email
  perform prueba.como(ana); p:=gen_random_uuid();
  select x->>'codigo' into c from public.crear_contacto_v2(p,'Ben',null,'  BEN@Prueba.test',null,array[luna,sol,toby]) x;
  perform prueba.como(null);
  perform prueba.igual('acepta sin entrar en su cuenta',public.aceptar_invitacion_sin_cuenta(c,'ben@prueba.test'),'aceptada');
  perform prueba.como(ben);
  perform prueba.igual('ve las tres mascotas sin hacer nada más',(select count(*)::text from public.mascotas),'3');
  perform prueba.igual('repetir la unión no cambia nada',public.vincular_mis_contactos_v2()::text,'0');
  perform public.aceptar_invitacion(c);   -- enlace antiguo con sesión: no da error ni duplica
  perform prueba.servidor();
  perform prueba.igual('una sola fila',(select count(*)::text from public.personas_confianza where usuario_id=ben),'1');

  -- 2. Cuenta sin confirmar, y cuando la confirma
  perform prueba.como(ana);
  select x->>'codigo' into c from public.crear_contacto_v2(gen_random_uuid(),'Dani',null,'dani@prueba.test',null,array[luna]) x;
  perform prueba.como(null); perform public.aceptar_invitacion_sin_cuenta(c,'dani@prueba.test'); perform prueba.servidor();
  dani:=prueba.usuario('Dani','Dani@prueba.test',false);
  perform prueba.como(dani);
  perform prueba.igual('sin confirmar el email no une nada',public.vincular_mis_contactos_v2()::text,'0');
  perform prueba.igual('ni ve la ficha',(select count(*)::text from public.mascotas),'0');
  perform prueba.servidor(); update auth.users set email_confirmed_at=now() where id=dani; perform prueba.como(dani);
  perform prueba.igual('al confirmarlo, sí',(select count(*)::text from public.mascotas),'1');

  -- 3. Dos familias con el mismo contacto, contacto repetido y cambio de email de la cuenta
  perform prueba.servidor(); n:=0;
  insert into public.personas_confianza(propietario_id,nombre,email,estado,aceptada_en) values
    (ana,'Eva','eva@prueba.test','aceptada',now()-interval '2 days'),(ana,'Eva otra vez','EVA@prueba.test ','aceptada',now()),(cid,'Eva','eva@prueba.test','aceptada',now());
  eva:=prueba.usuario('Eva','otra@prueba.test');
  perform prueba.igual('otro email: nada',(select count(*)::text from public.personas_confianza where usuario_id=eva),'0');
  update auth.users set email='eva@prueba.test' where id=eva;
  perform prueba.igual('une una por familia, la más antigua',(select string_agg(nombre,',' order by nombre) from public.personas_confianza where usuario_id=eva),'Eva,Eva');
  -- Nunca cambia de dueño una fila ya unida
  update public.personas_confianza set usuario_id=ben where propietario_id=cid and email='eva@prueba.test';
  perform public.vincular_contactos_de_v2(eva);
  perform prueba.igual('una fila unida a otra cuenta no se toca',(select usuario_id::text from public.personas_confianza where propietario_id=cid),ben::text);
  delete from public.personas_confianza where propietario_id=cid or email ilike 'eva@%';
  -- Invitación anulada: el enlace ya no abre nada
  perform prueba.como(ana);
  q:=gen_random_uuid(); select x->>'codigo' into c from public.crear_contacto_v2(q,'Eva',null,'eva@prueba.test',null,array[luna]) x;
  delete from public.personas_confianza where id=q;
  perform prueba.como(eva); perform prueba.falla('invitación quitada',format('select public.aceptar_invitacion(%L)',c),'INVITACION_NO_VALIDA');

  -- 4. Renuncia solo a Sol
  perform prueba.como(ben); perform public.dejar_de_cuidar(p,sol);
  perform prueba.igual('conserva las otras dos',(select count(*)::text from public.mascotas),'2');
  perform prueba.como(ana);
  perform prueba.falla('Ana no puede volver a ponerlo',format('insert into public.confianza_mascotas(persona_id,mascota_id) values(%L,%L)',p,sol),'CONTACTO_DEBE_ACEPTAR');
  perform prueba.igual('la familia recibe un aviso',(select count(*)::text from public.avisos where tipo='confianza_baja' and mascota_id=sol),'1');
  -- Una asignación que no ha rechazado sigue funcionando igual
  delete from public.confianza_mascotas where persona_id=p and mascota_id=toby;
  insert into public.confianza_mascotas(persona_id,mascota_id) values(p,toby);
  -- Copropietaria con su propia relación con Ben
  perform prueba.servidor(); insert into public.mascota_propietarios(mascota_id,usuario_id) values(sol,cid);
  a:=prueba.mascota(cid,'Kira'); insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en) values(cid,'Ben','ben@prueba.test',ben,'aceptada',now()) returning id into q;
  perform prueba.como(cid);
  perform prueba.falla('la otra familia tampoco',format('insert into public.confianza_mascotas(persona_id,mascota_id) values(%L,%L)',q,sol),'CONTACTO_DEBE_ACEPTAR');
  perform prueba.falla('ni saltándose la web',format('update public.personas_confianza set estado=''aceptada'' where id=%L',q),'permission denied');
  perform prueba.falla('ni leyendo quién ha renunciado','select huella_email from public.confianza_consentimientos_v2','permission denied');

  -- 5. Pedirlo
  perform prueba.como(ana);
  perform prueba.igual('se queda pendiente',public.pedir_consentimiento_v2(p,sol)->>'estado','pendiente');
  perform prueba.igual('pedirlo dos veces no duplica',public.pedir_consentimiento_v2(p,sol)->>'estado','pendiente');
  perform prueba.falla('Ana no puede aceptar por Ben',format('select public.responder_solicitud_confianza_v2((select id from public.confianza_consentimientos_v2 where mascota_id=%L and persona_id=%L),1,''acepto'')',sol,p),'SOLICITUD_YA_NO_VALE');
  perform prueba.falla('ni pedirlo para una mascota ajena',format('select public.pedir_consentimiento_v2(%L,%L)',p,a),'NO_ES_TU_MASCOTA');
  perform prueba.como(ben);
  perform prueba.igual('pendiente no enseña la ficha',(select count(*)::text from public.mascotas where id=sol),'0');
  select * into s from public.mis_solicitudes_confianza_v2();
  perform prueba.igual('Ben ve quién lo pide y para quién',s.propietario||'/'||s.mascota,'Ana/Sol');
  perform prueba.como(eva); perform prueba.igual('Eva no ve nada',(select count(*)::text from public.mis_solicitudes_confianza_v2()),'0');
  perform prueba.falla('ni puede responder',format('select public.responder_solicitud_confianza_v2(%L,1,''acepto'')',s.id),'SOLICITUD_YA_NO_VALE');
  perform prueba.como(ben); perform public.responder_solicitud_confianza_v2(s.id,s.generacion,'no');
  perform prueba.falla('rechazada: la misma solicitud ya no sirve para aceptar',format('select public.responder_solicitud_confianza_v2(%L,%s,''acepto'')',s.id,s.generacion),'SOLICITUD_YA_NO_VALE');
  perform prueba.como(ana); perform prueba.falla('después de un no, una semana',format('select public.pedir_consentimiento_v2(%L,%L)',p,sol),'DEMASIADAS_SOLICITUDES');
  perform prueba.servidor(); update public.confianza_consentimientos_v2 set cambiado_en=now()-interval '8 days' where persona_id=p and mascota_id=sol;
  perform prueba.como(ana); perform public.pedir_consentimiento_v2(p,sol);
  perform prueba.como(ben); perform prueba.falla('la respuesta a la anterior no vale para la nueva',format('select public.responder_solicitud_confianza_v2(%L,%s,''acepto'')',s.id,s.generacion),'SOLICITUD_YA_NO_VALE');
  select * into s from public.mis_solicitudes_confianza_v2(); 
  perform prueba.igual('acepta la nueva',public.responder_solicitud_confianza_v2(s.id,s.generacion,'acepto'),'aceptada');
  perform prueba.igual('y repetirlo da lo mismo',public.responder_solicitud_confianza_v2(s.id,s.generacion,'acepto'),'aceptada');
  perform prueba.igual('ahora sí ve a Sol',(select count(*)::text from public.mascotas where id=sol),'1');
  perform prueba.como(cid); perform prueba.falla('su sí a Ana no es un sí a Cid',format('insert into public.confianza_mascotas(persona_id,mascota_id) values(%L,%L); select public.falta_consentimiento_v2(null,null)',q,luna),'CONTACTO_DEBE_ACEPTAR');

  -- 6. No quiere más solicitudes
  perform prueba.como(ben); perform public.dejar_de_cuidar(p,sol);
  perform prueba.como(ana); perform public.pedir_consentimiento_v2(p,sol);
  perform prueba.como(ben); select * into s from public.mis_solicitudes_confianza_v2(); perform public.responder_solicitud_confianza_v2(s.id,s.generacion,'nunca');
  perform prueba.como(ana); perform prueba.falla('bloqueadas',format('select public.pedir_consentimiento_v2(%L,%L)',p,sol),'CONTACTO_NO_ADMITE_SOLICITUDES');
  perform prueba.como(cid); perform prueba.falla('para toda la familia',format('select public.pedir_consentimiento_v2(%L,%L)',q,sol),'CONTACTO_NO_ADMITE_SOLICITUDES');

  -- 7. Renuncia global y nueva invitación por email
  perform prueba.como(ben); perform public.dejar_de_cuidar(p,null);
  perform prueba.igual('solo pierde lo de Ana',(select count(*)::text from public.personas_confianza where usuario_id=ben),'1');
  perform prueba.falla('no se puede borrar la fila a mano sin avisar',format('with x as (delete from public.personas_confianza where id=%L returning 1) select 1/(select count(*) from x)',q),'division by zero');
  perform prueba.como(ana);
  select x->>'codigo' into c from public.crear_contacto_v2(gen_random_uuid(),'Ben',null,'ben@prueba.test',null,array[luna]) x;
  perform prueba.igual('Ana no puede aceptar en su nombre con el enlace',public.aceptar_invitacion_sin_cuenta(c,'ben@prueba.test'),'confirmar');
  perform prueba.como(ben); perform public.aceptar_invitacion(c);
  perform prueba.igual('Ben sí, desde su cuenta',(select count(*)::text from public.mascotas where id=luna),'1');
  perform prueba.como(ana); select id into p from public.personas_confianza where nombre='Ben';
  perform prueba.falla('y solo para lo que aceptó',format('insert into public.confianza_mascotas(persona_id,mascota_id) values(%L,%L)',p,toby),'CONTACTO_DEBE_ACEPTAR');
  delete from public.confianza_mascotas where persona_id=p; insert into public.confianza_mascotas(persona_id,mascota_id) values(p,luna);
  perform prueba.cierto('Luna sí se puede quitar y poner',true);

  -- 8. La alerta de falta de cobertura no se cierra con una invitación pendiente
  perform prueba.servidor(); delete from public.personas_confianza where propietario_id=ana;
  update public.avisos set creado_en=now()-interval '5 months' where propietario_id=ana and mascota_id is not null;
  n:=(select count(*) from public.avisos where propietario_id=ana and mascota_id is not null);
  insert into public.personas_confianza(propietario_id,nombre) values(ana,'Pendiente');   -- se le asignan todas
  perform public.limpiar_alertas_v2(ana);
  perform prueba.igual('sigue ahí',(select count(*)::text from public.avisos where propietario_id=ana and mascota_id is not null),n::text);
end $$;
