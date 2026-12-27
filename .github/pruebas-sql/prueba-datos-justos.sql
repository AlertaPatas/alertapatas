-- Qué ve cada persona: titular, copropietario, contacto, ajena y sin sesión (SQL 75 y 76)
create function prueba.ve(p text) returns text language plpgsql as $$ declare r text; begin execute p into r; return coalesce(r,'nada'); end $$;
do $$ declare ana uuid; ben uuid; cid uuid; dan uuid; eva uuid; luna uuid; a uuid; casa uuid; hallada uuid; t text; cartel text; placa text; tok text; q text; quien record;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test'); dan:=prueba.usuario('Dan','dan@prueba.test');
  update public.propietarios set telefono='600000001' where id=ana; update public.propietarios set telefono='600000002' where id=ben;
  luna:=prueba.mascota(ana,'Luna'); insert into public.mascota_propietarios values(luna,ben,now());
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Cid','cid@prueba.test',cid,'aceptada',now(),1);
  insert into public.confianza_mascotas(persona_id,mascota_id) select id,luna from public.personas_confianza on conflict do nothing;
  select codigo_tarjeta,codigo_cartel into t,cartel from public.propietarios where id=ana; select codigo_placa into placa from public.mascotas where id=luna;
  perform prueba.como(null);
  perform public.registrar_aviso_v2('accidente',t,gen_random_uuid(),'Se ha caído','Calle Mayor 3','699111222',40.4,-3.7);
  perform public.registrar_aviso_v2('casa',cartel,gen_random_uuid(),'Sale humo',null,'699333444');
  perform public.registrar_aviso_v2('encontrada',placa,gen_random_uuid(),'La tengo en casa',null,'699555666');
  perform prueba.servidor();
  select id into a from public.avisos where tipo='accidente'; select id into casa from public.avisos where tipo='casa'; select id into hallada from public.avisos where tipo='encontrada';
  select token into tok from public.avisos_cadena;

  -- Perfiles: nadie lee el de otra persona; la consulta da solo nombre y, al contacto, el teléfono
  for quien in select * from (values(ana,'600000001','Ana:600000001'),(ben,'','Ana:-'),(cid,'','Ana:600000001'),(dan,'','nada')) x(u,propio,relacion) loop
    perform prueba.como(quien.u);
    if quien.u<>ana then perform prueba.igual('perfil de Ana cerrado',(select count(*)::text from public.propietarios where id=ana),'0'); end if;
    perform prueba.igual('el propio sí',(select count(*)::text from public.propietarios where id=quien.u),'1');
    perform prueba.igual('lo justo de Ana',prueba.ve(format('select nombre||%L||coalesce(telefono,%L) from public.personas_relacionadas_v2(array[%L]::uuid[])',':','-',ana)),quien.relacion);
  end loop;
  perform prueba.como(cid);
  perform prueba.igual('Cid no tiene relación con Ben',(select count(*)::text from public.personas_relacionadas_v2(array[ben])),'0');
  perform prueba.como(null);
  perform prueba.falla('sin sesión, nada',format('select * from public.personas_relacionadas_v2(array[%L]::uuid[])',ana),'permission denied');
  perform prueba.falla('ni detalles',format('select * from public.detalles_avisos_v2(array[%L]::uuid[])',a),'permission denied');
  perform prueba.falla('ni saber si es administración','select public.es_admin()','permission denied');
  perform prueba.igual('la placa pública sigue leyéndose sin sesión',public.ver_placa(placa)->>'nombre','Luna');

  -- Alertas abiertas
  q:=format('select string_agg(x.telefono,%L order by x.telefono) from public.detalles_avisos_v2(array[%L,%L,%L]::uuid[]) x',',',a,casa,hallada);
  perform prueba.como(ana); perform prueba.igual('Ana ve todo lo suyo',prueba.ve(q),'699111222,699333444,699555666');
  perform prueba.como(ben); perform prueba.igual('Ben, quien la ha encontrado y nada más',prueba.ve(q),'699555666');
  perform prueba.como(cid); perform prueba.igual('Cid, mientras hace falta, todo',prueba.ve(q),'699111222,699333444,699555666');
  perform prueba.igual('y su enlace personal',(select (e.token=tok)::text||e.persona||e.telefono from public.mis_encargos_v2() e),'trueAna600000001');
  perform prueba.igual('sigue viendo que hay una alerta',(select count(*)::text from public.avisos),'3');
  perform prueba.como(dan); perform prueba.igual('Dan nada',prueba.ve(q),'nada');
  perform prueba.igual('ni alertas ni encargos',(select count(*) from public.avisos)||'/'||(select count(*) from public.mis_encargos_v2()),'0/0');
  for quien in select unnest(array[ana,ben,cid]) u loop perform prueba.como(quien.u);
    perform prueba.falla('los datos de quien avisó no salen de la tabla','select telefono from public.avisos','permission denied');
    perform prueba.falla('ni el enlace personal de un contacto','select token from public.avisos_cadena','permission denied');
  end loop;

  -- «Ya está resuelta» de un contacto es solo suya
  perform prueba.como(cid);
  insert into public.avisos_personales(aviso_id,usuario_id,leido,oculto) values(hallada,cid,true,true);
  perform prueba.falla('no puede marcarla por otra persona',format('insert into public.avisos_personales(aviso_id,usuario_id,oculto) values(%L,%L,true)',hallada,ana),'row-level security');
  perform prueba.falla('ni cerrarla para todos',format('update public.avisos set resuelto_en=now() where id=%L',hallada),'permission denied');
  perform prueba.falla('ni dar por terminada la emergencia',format('update public.avisos set terminado_en=now() where id=%L',a),'permission denied');
  perform prueba.como(ana);
  perform prueba.igual('Ana la sigue viendo sin resolver',(select count(*)::text from public.avisos_personales)||(select (resuelto_en is null)::text from public.avisos where id=hallada),'0true');

  -- Al terminar, el contacto deja de ver los datos de quien avisó y Ana conserva su historia
  perform prueba.servidor(); update public.avisos set terminado_en=now(),resuelto_en=now() where id=a; update public.avisos set creado_en=now()-interval '4 days' where id in(casa,hallada);
  perform prueba.como(cid); perform prueba.igual('Cid ya no',prueba.ve(q),'nada');
  perform prueba.igual('ni tiene encargo',(select count(*)::text from public.mis_encargos_v2()),'0');
  perform prueba.como(null); perform prueba.cierto('ni por su enlace',public.ver_alerta(tok)::text !~ '699111222|Calle Mayor|Se ha caído|Luna');
  perform prueba.como(ana); perform prueba.igual('Ana sí',prueba.ve(q),'699111222,699333444,699555666');
  -- En una búsqueda larga, sigue haciendo falta
  perform prueba.servidor(); update public.mascotas set modo_perdida=true where id=luna; update public.mascotas set perdida_desde=now()-interval '5 days' where id=luna;
  perform prueba.como(cid); perform prueba.igual('en búsqueda, el hallazgo se ve',prueba.ve(q),'699555666');

  -- Quien estaba escribiendo cuando se cambió el código no puede enviar con el antiguo
  perform prueba.como(ana);
  perform public.rotar_qr_digital_v2('placa',placa,luna); perform public.rotar_qr_digital_v2('tarjeta',t,null);
  perform prueba.como(null);
  perform prueba.falla('formulario abierto con la placa anterior',format('select public.registrar_aviso_v2(%L,%L,gen_random_uuid(),%L)','encontrada',placa,'La veo'),'PLACA_NO_VALIDA');
  perform prueba.falla('y con la tarjeta anterior',format('select public.registrar_aviso_v2(%L,%L,gen_random_uuid(),%L)','accidente',t,'Ayuda'),'TARJETA_NO_VALIDA');
  perform prueba.igual('la placa anterior no enseña nada',public.ver_placa(placa)::text,null);

  -- Fotos: enlace nuevo solo con permiso en ese momento
  perform prueba.servidor(); update public.mascotas set modo_perdida=false,fotos=jsonb_build_array(jsonb_build_object('ruta',ana||'/'||luna||'/b.jpg','visibilidad','busqueda','perfil',false)) where id=luna;
  q:=format('select public.es_foto_publica(%L)::text',ana||'/'||luna||'/b.jpg');
  perform prueba.como(null); perform prueba.igual('foto «solo en búsqueda», en casa: cerrada',prueba.ve(q),'false');
  perform prueba.servidor(); update public.mascotas set modo_perdida=true where id=luna; perform prueba.como(null); perform prueba.igual('en búsqueda: abierta',prueba.ve(q),'true');
  perform prueba.servidor(); update public.mascotas set modo_perdida=false where id=luna; perform prueba.como(null); perform prueba.igual('al volver a casa: cerrada',prueba.ve(q),'false');
  q:=format('select public.puede_leer_foto_v2(%L)::text',ana||'/'||luna||'/b.jpg');
  perform prueba.como(ben); perform prueba.igual('Ben, que la comparte, sí',prueba.ve(q),'true');
  perform prueba.como(cid); perform prueba.igual('Cid, que la cuida, sí',prueba.ve(q),'true');
  perform prueba.como(dan); perform prueba.igual('Dan no',prueba.ve(q),'false');
  perform prueba.como(ana); perform public.quitar_copropietario_v2(luna,ben);
  perform prueba.como(ben); perform prueba.igual('Ben, sin acceso, tampoco',prueba.ve(q),'false');
  perform prueba.como(cid); perform public.dejar_de_cuidar((select id from public.personas_confianza where usuario_id=cid),luna); perform prueba.igual('Cid, tras dejarlo, tampoco',prueba.ve(q),'false');
end $$;
