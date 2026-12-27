-- Compartir una mascota: invitación a un correo, enlace libre, retirar accesos y a quién se avisa (SQL 74)
create function prueba.huella_visible(p text) returns text language sql security definer as $$ select para_huella from public.invitaciones_propietario where codigo=p $$;
create function prueba.correos() returns text language sql security definer as $$
  select coalesce(string_agg(x->>'clase'||':'||(x->>'email')||':'||coalesce(x->>'mascota','-')||':'||coalesce(x->>'invita','-'),' ' order by x->>'clase',x->>'email'),'nada')
  from jsonb_array_elements(public.reservar_correos_cuenta_v2(20)) x $$;
create function prueba.hecho() returns void language sql security definer as $$
  select public.finalizar_correo_cuenta_v2(id,'aceptada') from public.correos_cuenta_v2 where estado='pendiente' $$;
create function prueba.novedades() returns text language sql as $$
  select coalesce(string_agg(clase||':'||mascota||':'||coalesce(persona,'-'),' ' order by clase),'nada') from public.mis_novedades_v2() $$;
create function prueba.paso_de(p uuid) returns public.avisos_cadena language sql security definer as $$ select * from public.avisos_cadena where aviso_id=p order by paso limit 1 $$;
do $$ declare ana uuid; ben uuid; cid uuid; eva uuid; dan uuid; sinconf uuid; luna uuid; c text; c2 text; libre text; n int; p uuid; aviso uuid; cod text;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test');
  eva:=prueba.usuario('Eva','eva@prueba.test'); dan:=prueba.usuario('Dan','dan@prueba.test'); sinconf:=prueba.usuario('Falsa','nueva@prueba.test',false);
  luna:=prueba.mascota(ana,'Luna'); delete from public.correos_cuenta_v2;

  -- Quién puede invitar
  perform prueba.como(null);
  perform prueba.falla('sin sesión no se invita',format('select public.invitar_propietario_v2(%L,%L)',luna,'x@prueba.test'),'permission denied');
  perform prueba.como(cid);
  perform prueba.falla('una persona ajena no invita',format('select public.invitar_propietario_v2(%L,%L)',luna,'x@prueba.test'),'NO_ES_TU_MASCOTA');
  perform prueba.como(ana);
  perform prueba.falla('correo mal escrito',format('select public.invitar_propietario_v2(%L,%L)',luna,'ben@prueba'),'EMAIL_NO_VALIDO');
  perform prueba.falla('no a una misma',format('select public.invitar_propietario_v2(%L,%L)',luna,' ANA@prueba.test'),'INVITACION_PROPIA');
  c:=public.invitar_propietario_v2(luna,'  Ben@Prueba.TEST ');
  perform prueba.igual('repetir el mismo día no crea otra ni manda más',public.invitar_propietario_v2(luna,'ben@prueba.test'),c);
  perform prueba.igual('la titular ve la pista, no el correo',(select para||'/'||estado from public.invitaciones_de_mascota_v2(luna)),'b•••@p•••.test/pendiente');
  perform prueba.servidor();
  perform prueba.igual('un solo email',prueba.correos(),'invitacion_propietario:ben@prueba.test:Luna:Ana'); perform prueba.hecho();
  perform prueba.igual('al enviarlo se borra la dirección',(select count(email)::text from public.correos_cuenta_v2),'0');

  -- Quién la ve y quién la acepta
  perform prueba.como(null);
  perform prueba.igual('sin sesión: ni nombres ni mascota',public.ver_invitacion_propietario_v2(c)::text,'{"para": "b•••@p•••.test", "estado": "pendiente", "nominativa": true}');
  perform prueba.igual('la web anterior tampoco la enseña',public.ver_invitacion_propietario(c)::text,null);
  perform prueba.falla('ni se acepta',format('select public.aceptar_invitacion_propietario(%L)',c),'permission denied');
  perform prueba.como(cid);
  perform prueba.igual('otra cuenta con el enlace tampoco',public.ver_invitacion_propietario_v2(c)->>'mascota',null);
  perform prueba.falla('ni la acepta',format('select public.aceptar_invitacion_propietario(%L)',c),'INVITACION_EMAIL_DISTINTO');
  perform prueba.falla('ni la rechaza por la otra persona',format('select public.rechazar_invitacion_propietario_v2(%L)',c),'INVITACION_NO_VALIDA');
  perform prueba.igual('ni la ve en su cuenta',(select count(*)::text from public.mis_invitaciones_propietario_v2()),'0');
  perform prueba.igual('ni en la tabla',(select count(*)::text from public.invitaciones_propietario),'0');
  perform prueba.como(ben);
  perform prueba.igual('su dueño la encuentra en su cuenta',(select invita||' '||mascota||' '||(codigo=c)::text from public.mis_invitaciones_propietario_v2()),'Ana Luna true');
  perform prueba.igual('y con el enlace ve los nombres',public.ver_invitacion_propietario_v2(c)->>'invita','Ana');
  perform public.aceptar_invitacion_propietario(c); perform public.aceptar_invitacion_propietario(c);
  perform prueba.igual('aceptar dos veces es lo mismo que una',(select count(*)::text from public.mascota_propietarios where mascota_id=luna),'1');
  perform prueba.igual('ya no está pendiente',(select count(*)::text from public.mis_invitaciones_propietario_v2()),'0');
  perform prueba.igual('usada, por mí',public.ver_invitacion_propietario_v2(c)::text,'{"mia": true, "estado": "usada"}');
  perform prueba.falla('compartir no da derecho a invitar',format('select public.invitar_propietario_v2(%L,%L)',luna,'x@prueba.test'),'NO_ES_TU_MASCOTA');
  perform prueba.falla('ni a quitar a la titular',format('select public.quitar_copropietario_v2(%L,%L)',luna,ana),'NO_ES_TU_MASCOTA');
  perform prueba.falla('ni a borrar accesos a mano',format('delete from public.mascota_propietarios where mascota_id=%L',luna),'permission denied');
  perform prueba.como(cid);
  perform prueba.igual('usada, para otra persona: sin nombres',public.ver_invitacion_propietario_v2(c)::text,'{"mia": false, "estado": "usada"}');
  perform prueba.falla('y no vale otra vez',format('select public.aceptar_invitacion_propietario(%L)',c),'INVITACION_EMAIL_DISTINTO');
  perform prueba.como(ana);
  perform prueba.igual('la titular se entera',prueba.novedades(),'copropietario_nuevo:Luna:Ben');
  perform public.ver_novedad_v2((select id from public.mis_novedades_v2()));
  perform prueba.igual('y la puede quitar',prueba.novedades(),'nada');

  -- Correo sin confirmar: no basta con que coincida
  c2:=public.invitar_propietario_v2(luna,'nueva@prueba.test');
  perform prueba.como(sinconf);
  perform prueba.falla('correo sin confirmar no acepta',format('select public.aceptar_invitacion_propietario(%L)',c2),'HAY_QUE_ENTRAR');
  perform prueba.igual('ni la ve',(select count(*)::text from public.mis_invitaciones_propietario_v2()),'0');
  perform prueba.servidor(); update auth.users set email_confirmed_at=now() where id=sinconf; perform prueba.como(sinconf);
  perform prueba.igual('al confirmarlo, sí',(select count(*)::text from public.mis_invitaciones_propietario_v2()),'1');
  perform public.rechazar_invitacion_propietario_v2(c2);
  perform prueba.falla('rechazada ya no vale',format('select public.aceptar_invitacion_propietario(%L)',c2),'INVITACION_NO_VALIDA');
  perform prueba.como(ana);
  perform prueba.igual('la titular ve que no la ha aceptado',(select estado from public.invitaciones_de_mascota_v2(luna)),'rechazada');
  perform public.invitar_propietario_v2(luna,'nueva@prueba.test'); 
  perform prueba.servidor(); update public.invitaciones_propietario set rechazada_en=now() where para_pista like 'n%'; perform prueba.como(ana);
  perform public.invitar_propietario_v2(luna,'nueva@prueba.test');
  perform prueba.servidor(); update public.invitaciones_propietario set rechazada_en=now() where para_pista like 'n%'; perform prueba.como(ana);
  perform prueba.falla('no se insiste más de tres veces',format('select public.invitar_propietario_v2(%L,%L)',luna,'nueva@prueba.test'),'DEMASIADAS_SOLICITUDES');

  -- Enlace libre: sigue igual, y una invitación anulada o caducada se distingue sin nombres
  insert into public.invitaciones_propietario(mascota_id,nombre) values(luna,'Propietario') returning codigo into libre;
  perform prueba.falla('no se puede poner la huella a mano',format('insert into public.invitaciones_propietario(mascota_id,nombre,para_huella) values(%L,%L,%L)',luna,'x','y'),'permission denied');
  perform prueba.como(null);
  perform prueba.igual('el enlace libre enseña quién invita',public.ver_invitacion_propietario_v2(libre)->>'mascota','Luna');
  perform prueba.como(ana); perform public.anular_invitacion_propietario_v2(luna,libre);
  perform prueba.igual('anulada ya no sale en la lista de la web anterior',(select count(*)::text from public.invitaciones_propietario where codigo=libre),'0');
  perform prueba.como(cid);
  perform prueba.igual('anulada, sin nombres',public.ver_invitacion_propietario_v2(libre)::text,'{"estado": "anulada"}');
  perform prueba.falla('anulada no se acepta',format('select public.aceptar_invitacion_propietario(%L)',libre),'INVITACION_NO_VALIDA');
  perform prueba.como(ana); insert into public.invitaciones_propietario(mascota_id,nombre) values(luna,'Propietario') returning codigo into libre;
  perform prueba.servidor(); update public.invitaciones_propietario set creado_en=now()-interval '8 days' where codigo=libre; perform prueba.como(cid);
  perform prueba.igual('caducada, sin nombres',public.ver_invitacion_propietario_v2(libre)::text,'{"estado": "caducada"}');
  perform prueba.falla('caducada no se acepta',format('select public.aceptar_invitacion_propietario(%L)',libre),'INVITACION_NO_VALIDA');
  perform prueba.igual('un código inventado no dice nada',public.ver_invitacion_propietario_v2('no-existe')::text,null);

  -- Retirar el acceso: Cid cuida por Ben y por Ana; Eva y pia@ solo por Ben
  perform prueba.servidor(); delete from public.correos_cuenta_v2; delete from public.novedades_cuenta_v2;
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values
    (ben,'Cid','cid@prueba.test',cid,'aceptada',now(),2),(ben,'Eva','eva@prueba.test',eva,'aceptada',now(),1),(ana,'Cid','cid@prueba.test',cid,'aceptada',now(),1);
  insert into public.personas_confianza(propietario_id,nombre,email,estado,aceptada_en,orden) values(ben,'Pia','pia@prueba.test','aceptada',now(),3);
  insert into public.confianza_mascotas(persona_id,mascota_id) select id,luna from public.personas_confianza on conflict do nothing;
  select codigo_tarjeta into cod from public.propietarios where id=ben;
  perform prueba.como(null);
  perform public.registrar_aviso_v2('accidente',cod,gen_random_uuid(),'Se ha caído','Calle Mayor','600111222');
  perform prueba.servidor(); select id into aviso from public.avisos where propietario_id=ben and tipo='accidente';
  perform prueba.igual('emergencia de Ben: se pregunta a Eva',(select string_agg(nombre,',') from public.avisos_cadena where aviso_id=aviso),'Eva');
  perform prueba.como(eva); perform prueba.cierto('Eva ve la ficha',(select count(*)=1 from public.mascotas where id=luna));
  perform public.responder_alerta_mascotas((select token from prueba.paso_de(aviso)),'me_encargo',array[luna]);
  perform prueba.como(cid); 
  perform prueba.falla('un contacto no retira accesos',format('select public.quitar_copropietario_v2(%L,%L)',luna,ben),'NO_ES_TU_MASCOTA');
  perform prueba.como(ana); perform public.quitar_copropietario_v2(luna,ben); perform public.quitar_copropietario_v2(luna,ben);
  perform prueba.servidor();
  perform prueba.igual('se avisa una vez a quien pierde el acceso, sin nombres de nadie',prueba.correos(),'acceso_retirado:ben@prueba.test:Luna:- contacto_retirado:pia@prueba.test:Luna:-');
  perform prueba.como(ben);
  perform prueba.igual('Ben lo ve en su cuenta',prueba.novedades(),'acceso_retirado:Luna:-');
  perform prueba.igual('y ya no ve la ficha',(select count(*)::text from public.mascotas where id=luna),'0');
  perform prueba.falla('ni la cambia',format('do $x$ begin update public.mascotas set nombre=%L where id=%L; if not found then raise exception %L; end if; end $x$','X',luna,'NADA'),'NADA');
  perform prueba.falla('y su enlace usado no la devuelve',format('select public.aceptar_invitacion_propietario(%L)',c),'INVITACION_NO_VALIDA');
  perform prueba.como(eva);
  perform prueba.igual('Eva también lo sabe',prueba.novedades(),'contacto_retirado:Luna:-');
  perform prueba.igual('Eva ya no ve la ficha',(select count(*)::text from public.mascotas where id=luna),'0');
  perform prueba.como(cid);
  perform prueba.igual('Cid sigue cuidando por Ana, sin aviso',prueba.novedades()||(select count(*)::text from public.mascotas where id=luna),'nada1');
  perform prueba.servidor(); perform public.revisar_cadenas();
  perform prueba.igual('en la emergencia abierta de Ben, nadie sigue a cargo de Luna',(select count(cubierta_por)::text from public.avisos_mascotas where aviso_id=aviso),'0');
  perform prueba.como(null);
  perform prueba.cierto('el enlace de Eva existe',(select token from prueba.paso_de(aviso)) is not null);
  perform prueba.cierto('y ya no enseña a Luna',coalesce(public.ver_alerta((select token from prueba.paso_de(aviso)))::text,'') not like '%Luna%');

  -- Irse por decisión propia
  perform prueba.como(ana); c:=public.invitar_propietario_v2(luna,'dan@prueba.test');
  perform prueba.como(dan); perform public.aceptar_invitacion_propietario(c);
  perform prueba.como(ana); perform public.ver_novedad_v2(id) from public.mis_novedades_v2();
  perform prueba.como(dan); perform public.dejar_mascota(luna);
  perform prueba.igual('quien se va no recibe aviso',prueba.novedades(),'nada');
  perform prueba.como(ana);
  perform prueba.igual('la titular sí',prueba.novedades(),'copropietario_fuera:Luna:Dan');

  -- Una invitación anulada antes de salir no se envía; la cola no la ve nadie
  perform prueba.servidor(); perform prueba.hecho(); perform prueba.como(ana);
  c:=public.invitar_propietario_v2(luna,'zoe@prueba.test'); perform public.anular_invitacion_propietario_v2(luna,c);
  perform prueba.falla('la cola no se lee desde la web','select * from public.correos_cuenta_v2','permission denied');
  perform prueba.falla('ni se reserva','select public.reservar_correos_cuenta_v2(5)','permission denied');
  perform prueba.servidor();
  perform prueba.igual('anulada antes de salir: no se envía',prueba.correos(),'nada');
  perform prueba.igual('ni queda la dirección',(select count(email)::text from public.correos_cuenta_v2),'0');
  -- En el entorno de ensayo solo salen a las direcciones de prueba
  perform prueba.como(ana); perform public.invitar_propietario_v2(luna,'kit@prueba.test'); perform prueba.servidor();
  update public.entorno_v2 set solo_para=array['otra@prueba.test'];
  perform prueba.igual('en ensayo no sale a nadie más',prueba.correos(),'nada');
end $$;
