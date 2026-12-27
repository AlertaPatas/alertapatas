-- La carta: privada, y solo para quien acepta cuidar en una emergencia real (SQL 82)
do $$ declare ana uuid; ben uuid; cid uuid; dan uuid; lua uuid; milo uuid; pc uuid; pd uuid; t text; a uuid; tok text; tokd text; v1 timestamptz; v2 timestamptz;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test'); dan:=prueba.usuario('Dan','dan@prueba.test');
  lua:=prueba.mascota(ana,'Lua'); milo:=prueba.mascota(ana,'Milo','gato'); insert into public.mascota_propietarios values(lua,ben,now());
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Cid','cid@prueba.test',cid,'aceptada',now(),1) returning id into pc;
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Dan','dan@prueba.test',dan,'aceptada',now(),2) returning id into pd;
  insert into public.confianza_mascotas(persona_id,mascota_id) select p,m from unnest(array[pc,pd]) p,unnest(array[lua,milo]) m on conflict do nothing;
  select codigo_tarjeta into t from public.propietarios where id=ana;

  perform prueba.como(ana);
  v1:=public.guardar_carta_v2(lua,E' Hola:\nLua es muy buena. ',null); perform public.guardar_carta_v2(milo,'Milo duerme de día.',null);
  perform prueba.igual('se guarda sin espacios sobrantes',(select texto from public.cartas_v2 where mascota_id=lua),E'Hola:\nLua es muy buena.');
  perform prueba.igual('repetir no cambia nada',public.guardar_carta_v2(lua,E'Hola:\nLua es muy buena.',null)::text,v1::text);
  perform prueba.falla('ni se escribe por fuera','update public.cartas_v2 set texto=texto','permission denied');
  perform prueba.falla('demasiado larga',format('select public.guardar_carta_v2(%L,repeat(%L,6001),%L)',lua,'a',v1),'CARTA_LARGA');
  perform prueba.como(ben);
  perform prueba.igual('quien comparte la mascota solo lee la suya',(select count(*)::text from public.cartas_v2),'1');
  v2:=public.guardar_carta_v2(lua,'Hola, soy Ben.',v1);
  perform prueba.como(ana); perform prueba.falla('no se pisan los cambios',format('select public.guardar_carta_v2(%L,%L,%L)',lua,'Otra',v1),'CARTA_CAMBIADA');
  perform public.guardar_carta_v2(lua,'La carta de Lua.',v2);
  perform prueba.como(cid);
  perform prueba.igual('el contacto lee la ficha, no la carta',(select count(*) from public.mascotas where id=lua)||'/'||(select count(*) from public.cartas_v2),'1/0');
  perform prueba.falla('ni la cambia',format('select public.guardar_carta_v2(%L,%L)',lua,'x'),'CARTA_NO_DISPONIBLE');
  perform prueba.como(null); perform prueba.falla('sin sesión, nada','select * from public.cartas_v2','permission denied');
  perform prueba.falla('ni escribir',format('select public.guardar_carta_v2(%L,%L)',lua,'x'),'permission denied');

  -- Simulacro: nunca
  perform prueba.como(ana); a:=public.probar_plan(); perform prueba.servidor();
  select token into tok from public.avisos_cadena where aviso_id=a and persona_id=pc;
  perform prueba.como(null); perform public.responder_alerta_mascotas(tok,'me_encargo',array[lua,milo]);
  perform prueba.igual('en un simulacro no se enseña',public.leer_cartas_v2(tok)::text,'[]');
  perform prueba.como(ana); perform public.estoy_bien(a);

  -- Emergencia real
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente',t,gen_random_uuid(),'Se ha caído'); perform prueba.servidor();
  select id into a from public.avisos where tipo='accidente' and not es_prueba; select token into tok from public.avisos_cadena where aviso_id=a and persona_id=pc;
  perform prueba.como(null); perform prueba.igual('antes de aceptar, no',public.leer_cartas_v2(tok)::text,'[]');
  perform prueba.cierto('ver_alerta no la lleva',public.ver_alerta(tok)::text !~ 'La carta');
  perform public.responder_alerta_mascotas(tok,'me_encargo',array[lua]);
  perform prueba.igual('solo la que cuida',(public.leer_cartas_v2(tok)->0->>'texto')||jsonb_array_length(public.leer_cartas_v2(tok)),'La carta de Lua.1');
  perform prueba.igual('y dice de quién es',public.leer_cartas_v2(tok)->0->>'de','Ana');
  perform prueba.igual('un enlace inventado, nada',public.leer_cartas_v2(repeat('0',64))::text,'[]');
  perform prueba.servidor(); select token into tokd from public.avisos_cadena where aviso_id=a and persona_id=pd;
  perform prueba.cierto('se pregunta al otro por Milo',tokd is not null);
  perform prueba.igual('y no lee la de Lua',public.leer_cartas_v2(tokd)::text,'[]');
  update public.avisos set creado_en=now()-interval '5 days' where id=a;
  perform prueba.como(null); perform prueba.igual('pasados 3 días la alerta caduca y la carta no',coalesce(public.ver_alerta(tok)::text,'nada')||jsonb_array_length(public.leer_cartas_v2(tok)),'nada1');
  perform prueba.servidor(); delete from public.confianza_mascotas where persona_id=pc and mascota_id=lua;
  perform prueba.igual('si deja de ser su contacto, no',public.leer_cartas_v2(tok)::text,'[]');

  perform prueba.servidor(); update public.avisos set creado_en=now() where id=a;
  perform prueba.como(null); perform public.responder_alerta_mascotas(tokd,'me_encargo',array[milo]);
  perform prueba.igual('el segundo lee la de Milo',public.leer_cartas_v2(tokd)->0->>'nombre','Milo');
  perform prueba.como(ana); perform public.estoy_bien(a);
  perform prueba.como(null); perform prueba.igual('con «Estoy bien» se cierra',public.leer_cartas_v2(tokd)::text,'[]');

  perform prueba.como(ana);
  perform public.guardar_carta_v2(milo,'  ',(select actualizada_en from public.cartas_v2 where mascota_id=milo));
  perform prueba.igual('vaciarla la elimina',(select count(*)::text from public.cartas_v2),'1');
  perform prueba.servidor(); delete from public.propietarios where id=ben; perform prueba.igual('la baja de otra persona no la toca',(select count(*)::text from public.cartas_v2),'1');
end $$;
