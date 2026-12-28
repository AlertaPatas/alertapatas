-- 60 días y producto físico: apagado no cambia nada; encendido (solo aquí, con datos ficticios) nunca toca lo esencial (SQL 78, 83 y 88)
create function prueba.derecho(p_u uuid,p_t text,p_m uuid default null) returns text language sql security definer as $$ select public.derechos_v2(p_u,p_t,p_m)->>'estado' $$;
create function prueba.dia(p_u uuid,p_dias int) returns void language sql security definer as $$ update public.prueba_cuenta_v2 set primera_mascota_en=now()-make_interval(days=>p_dias) where usuario_id=p_u $$;
create function prueba.reloj(p_u uuid) returns text language sql security definer as $$ select public.inicio_prueba_v2(p_u)::text $$;
create function prueba.objeto(p_t text) returns text language plpgsql security definer as $$ declare a uuid; s uuid:=gen_random_uuid(); begin
  perform public.avisar_objeto_encontrado(p_t,s,'tarjeta','La he visto','Plaza','600123123',null);
  select id into a from public.avisos where solicitud_objeto=s;
  perform public.planificar_pendientes_v2(50);
  return (select string_agg(distinct canal,',' order by canal) from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id where e.aviso_id=a);
end $$;
do $$ declare ana uuid; ben uuid; cid uuid; vieja uuid; luna uuid; sol uuid; t text; placa text; antes text; f text; a uuid;
begin
  vieja:=prueba.usuario('Vieja','vieja@prueba.test');
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test');
  luna:=prueba.mascota(ana,'Luna'); sol:=prueba.mascota(ana,'Sol'); insert into public.mascota_propietarios values(luna,ben,now());
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Cid','cid@prueba.test',cid,'aceptada',now(),1);
  insert into public.confianza_mascotas(persona_id,mascota_id) select p.id,m.id from public.personas_confianza p,public.mascotas m where m.propietario_id=ana on conflict do nothing;
  insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) values(ana,'https://fcm.googleapis.com/prueba','x','y');
  select codigo_tarjeta into t from public.propietarios where id=ana; select codigo_placa into placa from public.mascotas where id=luna;
  -- Apagado
  perform prueba.igual('de fábrica, apagado',(select activo::text||hay_stock||recordatorios from public.comercial_v2),'falsefalsefalse');
  perform prueba.falla('no se enciende sin fecha','update public.comercial_v2 set activo=true','violates check constraint');
  perform prueba.como(ana); update public.propietarios set tarjeta_preparada=t where id=ana;
  perform prueba.falla('nadie lo toca desde la web','update public.comercial_v2 set activo=true','permission denied');
  perform prueba.falla('ni el reloj','select * from public.prueba_cuenta_v2','permission denied');
  perform prueba.falla('ni se pregunta por otra cuenta',format('select public.derechos_v2(%L,%L)',ben,'tarjeta'),'permission denied');
  perform prueba.igual('la web solo sabe que está apagado',public.mis_derechos_v2()::text,'{"activo": false}');
  perform prueba.servidor();
  perform prueba.igual('apagado no corre ningún reloj',public.derechos_v2(ana,'tarjeta')->>'termina_en',null);
  perform prueba.igual('apagado, sin límites',prueba.derecho(ana,'tarjeta'),'sin_limites');
  perform prueba.igual('ni recordatorios',(select count(*)::text from public.recordatorios_pendientes_v2()),'0');
  perform prueba.igual('objeto encontrado, email y móvil',prueba.objeto(t),'email,push');
  antes:=public.ver_placa(placa)::text;

  -- Encendido en esta base de prueba
  perform prueba.mascota(vieja,'Rex'); perform prueba.dia(vieja,730);
  update public.comercial_v2 set activo=true,activo_desde=now()-interval '18 months';
  perform prueba.igual('cuenta anterior: conserva todo',prueba.derecho(vieja,'tarjeta'),'anterior');
  perform prueba.igual('sin mascota propia, no corre: solo contacto o copropietario',prueba.derecho(cid,'tarjeta')||prueba.derecho(ben,'tarjeta')||coalesce(prueba.reloj(cid),'-'),'sin_empezarsin_empezar-');
  perform prueba.igual('con su primera mascota, corre sin preparar nada',prueba.derecho(ana,'tarjeta'),'prueba');
  perform prueba.igual('termina a los 60 días justos',public.derechos_v2(ana,'tarjeta')->>'termina_en',(select to_jsonb(primera_mascota_en+interval '60 days')#>>'{}' from public.prueba_cuenta_v2 where usuario_id=ana));
  -- Eliminar la mascota y crear otra no regala más días
  update public.propietarios set creado_en=now()-interval '300 days' where id=cid; perform prueba.mascota(cid,'Uno');
  perform prueba.igual('contacto desde hace meses: 60 días enteros al añadir su mascota',prueba.derecho(cid,'tarjeta'),'prueba');
  perform prueba.dia(cid,40); f:=prueba.reloj(cid); delete from public.mascotas where nombre='Uno'; perform prueba.mascota(cid,'Dos'); perform prueba.igual('eliminarla y crear otra no lo reinicia',prueba.reloj(cid),f);
  delete from public.mascotas where nombre='Dos';
  perform prueba.como(ana); perform prueba.falla('nadie cambia su fecha','update public.prueba_cuenta_v2 set primera_mascota_en=now()','permission denied');
  perform prueba.falla('ni consulta la de otra cuenta',format('select public.inicio_prueba_v2(%L)',ben),'permission denied'); perform prueba.servidor();
  update public.prueba_cuenta_v2 set iniciada_en=now()-interval '10 days',condiciones_aceptadas_en=now()-interval '10 days' where usuario_id=vieja;
  perform prueba.igual('cuenta anterior ya avisada: cuenta desde el aviso',prueba.derecho(vieja,'tarjeta'),'prueba');
  update public.prueba_cuenta_v2 set iniciada_en=now()-interval '61 days' where usuario_id=vieja; update public.comercial_v2 set hay_stock=true;
  perform prueba.igual('y termina a los 60 del aviso',prueba.derecho(vieja,'tarjeta'),'basico'); update public.comercial_v2 set hay_stock=false; update public.prueba_cuenta_v2 set iniciada_en=null,condiciones_aceptadas_en=null where usuario_id=vieja;
  perform prueba.dia(ana,59); f:=prueba.reloj(ana);
  perform prueba.igual('día 59',prueba.derecho(ana,'tarjeta'),'prueba');
  -- Nada lo reinicia
  perform prueba.como(ana); perform public.rotar_qr_digital_v2('tarjeta',t,null);
  t:=(select codigo_tarjeta from public.propietarios where id=ana);
  update public.propietarios set tarjeta_preparada=t where id=ana; update public.mascotas set placa='impresa' where id=sol;
  perform prueba.servidor(); perform prueba.mascota(ana,'Nube'); update public.mascotas set placa='impresa' where nombre='Nube';
  update auth.users set email_confirmed_at=now(),is_anonymous=false where id=ana;
  perform prueba.igual('otro QR, otro PDF u otra mascota no lo reinician',prueba.reloj(ana),f);
  perform prueba.igual('la mascota compartida sigue el reloj de su titular',prueba.derecho(ana,'placa',luna),'prueba');
  -- Emergencia que empieza el día 59 y cruza el 60
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente',t,gen_random_uuid(),'Se ha caído','Calle','600111222'); perform prueba.servidor();
  select id into a from public.avisos where tipo='accidente';
  perform prueba.dia(ana,60);
  perform prueba.igual('sin nada a la venta, se prorroga',prueba.derecho(ana,'tarjeta'),'prorroga');
  update public.comercial_v2 set hay_stock=true;
  perform prueba.igual('día 60, con producto a la venta: básico',prueba.derecho(ana,'tarjeta'),'basico'); perform prueba.dia(ana,61); perform prueba.igual('día 61: básico',prueba.derecho(ana,'tarjeta'),'basico'); perform prueba.dia(ana,60);
  update public.avisos set creado_en=now()-interval '2 days' where id=a;
  perform prueba.igual('la emergencia abierta conserva lo suyo',public.derechos_aviso_v2(a)->>'estado','prueba');
  -- Lo esencial es idéntico
  perform prueba.como(null);
  perform prueba.igual('la placa enseña exactamente lo mismo que antes',public.ver_placa(placa)::text,antes); perform prueba.cierto('y la tarjeta sigue abriendo',public.ver_tarjeta(t) is not null);
  perform prueba.como(cid); perform prueba.igual('el contacto responde igual',(select count(*)::text from public.mis_encargos_v2()),'1');
  perform public.responder_alerta_mascotas((select token from public.mis_encargos_v2()),'me_encargo',array[luna]);
  perform prueba.servidor(); perform prueba.igual('y se encarga',(select count(cubierta_por)::text from public.avisos_mascotas where aviso_id=a),'1');
  perform prueba.dia(ana,200);
  perform prueba.igual('en básico, objeto encontrado: solo en la web',prueba.objeto(t),null);
  update public.ajustes set valor=1 where clave='basico_no_urgentes'; perform prueba.igual('salvo que se cambie en el panel',prueba.objeto(t),'email,push'); update public.ajustes set valor=0 where clave='basico_no_urgentes';
  perform prueba.como(null); perform public.registrar_aviso_v2('encontrada',placa,gen_random_uuid(),'La tengo',null,'600999111'); perform prueba.servidor(); perform public.planificar_pendientes_v2(50);
  perform prueba.igual('en básico, un hallazgo llega por todo',(select string_agg(distinct x.canal,',' order by x.canal) from public.entregas_aviso_v2 x join public.eventos_aviso_v2 e on e.id=x.evento_id join public.avisos v on v.id=e.aviso_id where v.tipo='encontrada' and x.usuario_id=ana),'email,push');
  perform prueba.como(ana); update public.mascotas set modo_perdida=true where id=luna; perform prueba.cierto('y la búsqueda se activa',(select modo_perdida from public.mascotas where id=luna)); update public.mascotas set modo_perdida=false where id=luna;
  -- Producto físico: solo lo suyo
  perform prueba.servidor(); insert into public.codigos_fisicos(codigo,tipo,activado_en,usuario_id,mascota_id) values('FICTIC23','placa',now(),ana,luna);
  perform prueba.igual('la placa completa a Luna',prueba.derecho(ana,'placa',luna),'fisico');
  perform prueba.igual('no a Sol',prueba.derecho(ana,'placa',sol),'basico');
  perform prueba.igual('ni a la tarjeta',prueba.derecho(ana,'tarjeta'),'basico');
  update public.codigos_fisicos set revocado_en=now() where codigo='FICTIC23'; perform prueba.igual('retirada, deja de contar',prueba.derecho(ana,'placa',luna),'basico');
  insert into public.codigos_fisicos(codigo,tipo,activado_en,usuario_id) values('FICTIC24','tarjeta',now(),ana);
  perform prueba.igual('con tarjeta física, su QR en papel o en el móvil también es completo',prueba.objeto(t),'email,push');
  -- Recordatorios: preparados, apagados, y nunca en plena emergencia
  update public.codigos_fisicos set revocado_en=now(); perform prueba.dia(ana,54);
  perform prueba.igual('recordatorios apagados',(select count(*)::text from public.recordatorios_pendientes_v2()),'0');
  update public.comercial_v2 set recordatorios=true;
  perform prueba.igual('con una emergencia abierta, tampoco',(select count(*)::text from public.recordatorios_pendientes_v2()),'0');
  update public.avisos set terminado_en=now() where id=a;
  perform prueba.igual('día 54: toca el del 53',(select dia::text from public.recordatorios_pendientes_v2()),'53');
  insert into public.recordatorios_prueba_v2 values(ana,53); perform prueba.igual('una sola vez',(select count(*)::text from public.recordatorios_pendientes_v2()),'0');
  -- Apagar lo devuelve todo
  update public.comercial_v2 set activo=false; perform prueba.dia(ana,400); perform prueba.igual('al apagarlo, sin límites',prueba.derecho(ana,'tarjeta'),'sin_limites');
end $$;
