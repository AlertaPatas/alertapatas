-- El camino del contacto: decir que no, cómo recogerla y el teléfono de quien ha tenido la emergencia (SQL 84)
do $$ declare ana uuid; ben uuid; cid uuid; lua uuid; milo uuid; pc uuid; pn uuid; cod text; t text; a uuid; tok text; v1 timestamptz;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test');
  update public.propietarios set telefono='600111222' where id=ana;
  lua:=prueba.mascota(ana,'Lua'); milo:=prueba.mascota(ana,'Milo','gato');
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Cid','cid@prueba.test',cid,'aceptada',now(),1) returning id into pc;
  insert into public.personas_confianza(propietario_id,nombre,email,estado,orden) values(ana,'Nora','nora@prueba.test','pendiente',2) returning id,codigo into pn,cod;
  delete from public.confianza_mascotas where persona_id in (pc,pn);
  insert into public.confianza_mascotas(persona_id,mascota_id) values(pc,lua),(pc,milo),(pn,lua);
  select codigo_tarjeta into t from public.propietarios where id=ana;

  -- Decir que no
  perform prueba.como(ana); perform prueba.falla('la propia, no',format('select public.rechazar_invitacion_v2(%L)',cod),'INVITACION_PROPIA');
  perform prueba.como(null);
  perform prueba.falla('un código inventado, no','select public.rechazar_invitacion_v2(''nada'')','INVITACION_NO_VALIDA');
  perform public.rechazar_invitacion_v2(cod); perform public.rechazar_invitacion_v2(cod);
  perform prueba.igual('la invitación lo recuerda',(select estado||rechazada from public.ver_invitacion(cod)),'pendientetrue');
  perform prueba.servidor();
  perform prueba.igual('un solo aviso, con su mascota',(select string_agg(mensaje||'·'||(mascota_id=lua),',') from public.avisos where tipo='confianza_baja'),'Nora·true');
  perform prueba.igual('sigue guardada',(select count(*)::text from public.confianza_mascotas where persona_id=pn),'1');
  perform prueba.como(ana); perform prueba.cierto('quien invitó lo ve',(select rechazada_en is not null from public.personas_confianza where id=pn));
  update public.personas_confianza set nombre='Nora G.' where id=pn;
  perform prueba.cierto('cambiar el nombre no lo borra',(select rechazada_en is not null from public.personas_confianza where id=pn));
  perform prueba.como(null); perform prueba.igual('puede cambiar de idea',public.aceptar_invitacion_sin_cuenta(cod,'nora@prueba.test'),'aceptada');
  perform prueba.servidor(); perform prueba.igual('y deja de constar',(select estado||(rechazada_en is null) from public.personas_confianza where id=pn),'aceptadatrue');
  perform prueba.como(null); perform prueba.falla('después de aceptar, ya no por aquí',format('select public.rechazar_invitacion_v2(%L)',cod),'INVITACION_NO_VALIDA');
  perform prueba.servidor(); delete from public.personas_confianza where id=pn;

  -- Cómo recogerla
  perform prueba.como(ana); v1:=public.guardar_recogida_v2(lua,' Las llaves las tiene Eva. ',null); perform public.guardar_recogida_v2(milo,'Transportín en la entrada.',null);
  perform prueba.igual('se guarda sin espacios',(select texto from public.recogidas_v2 where mascota_id=lua),'Las llaves las tiene Eva.');
  perform prueba.falla('no se pisan los cambios',format('select public.guardar_recogida_v2(%L,%L,null)',lua,'Otra'),'RECOGIDA_CAMBIADA');
  perform prueba.falla('demasiado largo',format('select public.guardar_recogida_v2(%L,repeat(%L,501),%L)',lua,'a',v1),'RECOGIDA_LARGA');
  perform prueba.falla('ni se escribe por fuera','update public.recogidas_v2 set texto=texto','permission denied');
  perform prueba.como(cid);
  perform prueba.igual('el contacto lee la ficha, no esto',(select count(*) from public.mascotas where id=lua)||'/'||(select count(*) from public.recogidas_v2),'1/0');
  perform prueba.falla('ni lo cambia',format('select public.guardar_recogida_v2(%L,%L)',lua,'x'),'NO_ES_TU_MASCOTA');
  perform prueba.como(ben); perform prueba.igual('otra persona, nada',(select count(*)::text from public.recogidas_v2),'0');
  perform prueba.como(null); perform prueba.falla('sin sesión, nada','select * from public.recogidas_v2','permission denied');

  -- Simulacro: el teléfono sí, cómo recogerla no
  perform prueba.como(ana); a:=public.probar_plan(); perform prueba.servidor();
  select token into tok from public.avisos_cadena where aviso_id=a and persona_id=pc;
  perform prueba.como(null); perform public.responder_alerta_mascotas(tok,'me_encargo',array[lua]);
  perform prueba.igual('en un simulacro no se enseña',public.leer_recogidas_v2(tok)::text,'[]');
  perform prueba.como(ana); perform public.estoy_bien(a);

  -- Emergencia real
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente',t,gen_random_uuid(),'Se ha caído'); perform prueba.servidor();
  select id into a from public.avisos where tipo='accidente' and not es_prueba; select token into tok from public.avisos_cadena where aviso_id=a and persona_id=pc;
  perform prueba.como(null);
  perform prueba.igual('antes de aceptar, solo su teléfono',public.leer_recogidas_v2(tok)::text||(public.ver_alerta(tok)->>'propietario_telefono'),'[]600111222');
  perform prueba.cierto('ver_alerta no lleva cómo recogerla',public.ver_alerta(tok)::text !~ 'llaves');
  perform public.responder_alerta_mascotas(tok,'me_encargo',array[lua]);
  perform prueba.igual('solo la que cuida',(select string_agg((x->>'nombre')||':'||(x->>'texto')||':'||(x->>'id'),',') from jsonb_array_elements(public.leer_recogidas_v2(tok)) x),'Lua:Las llaves las tiene Eva.:'||lua);
  perform prueba.igual('y sigue el teléfono',public.ver_alerta(tok)->>'propietario_telefono','600111222');
  perform prueba.igual('un enlace inventado, nada',public.leer_recogidas_v2(repeat('0',64))::text,'[]');
  perform prueba.como(ana); perform public.estoy_bien(a); perform prueba.como(null);
  perform prueba.igual('con «Estoy bien» se cierra',public.leer_recogidas_v2(tok)::text||coalesce(public.ver_alerta(tok)->>'propietario_telefono','nada'),'[]nada');

  -- Quien dice que no puede deja de ver el teléfono
  perform public.registrar_aviso_v2('accidente',t,gen_random_uuid(),'Otra vez'); perform prueba.servidor();
  select id into a from public.avisos where tipo='accidente' and not es_prueba and terminado_en is null; select token into tok from public.avisos_cadena where aviso_id=a and persona_id=pc;
  perform prueba.como(null); perform public.responder_alerta_mascotas(tok,'no_puedo',array[]::uuid[]);
  perform prueba.igual('si no puede, sin teléfono',coalesce(public.ver_alerta(tok)->>'propietario_telefono','nada'),'nada');

  perform prueba.como(ana); perform public.guardar_recogida_v2(lua,' ',v1);
  perform prueba.igual('vaciarlo lo elimina',(select count(*)::text from public.recogidas_v2),'1');
end $$;
