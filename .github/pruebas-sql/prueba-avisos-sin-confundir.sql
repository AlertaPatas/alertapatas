-- Cada correo con su aviso, versiones de las notificaciones y a quién no se ha podido avisar (SQL 85)
create function prueba.salir(p_aviso uuid,p_como text default 'aceptada') returns text language plpgsql security definer as $$ declare t record; envio text; begin
  perform public.planificar_pendientes_v2(50);
  for t in select r.*,e.aviso_id from public.reservar_entregas_v2(50) r join public.eventos_aviso_v2 e on e.id=r.evento_id loop
    if t.canal='email' and t.aviso_id=p_aviso and t.alcance='contacto' then envio:='env-'||t.id; end if;
    perform public.terminar_envio_v2(t.id,t.lease_id,case when t.canal='email' then p_como else 'aceptada' end,case when p_como='fallida' and t.canal='email' then 'rechazo' end,case when t.canal='email' and p_como='aceptada' then 'env-'||t.id end);
  end loop; return envio; end $$;
create function prueba.turnos(p_a uuid) returns text language sql security definer as $$ select string_agg(nombre||case when sin_entrega_en is null then '' else '-' end,',' order by paso) from public.avisos_cadena where aviso_id=p_a $$;
create function prueba.contacto(p_de uuid,p_nombre text,p_email text,p_orden integer,p_usuario uuid default null) returns uuid language sql security definer as $$
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(p_de,p_nombre,p_email,p_usuario,'aceptada',now(),p_orden) returning id $$;
create function prueba.personas(p_a uuid) returns text language sql as $$ select string_agg(coalesce(x->>'nombre','(comparte)')||':'||(x->>'estado'),',' order by x->>'nombre') from jsonb_array_elements(public.resumen_personas_aviso_v2(p_a)) x $$;
create function prueba.emergencia(p_dueno uuid) returns uuid language plpgsql as $$ declare a uuid; begin
  perform prueba.servidor(); perform public.registrar_aviso_v2('accidente',(select codigo_tarjeta from public.propietarios where id=p_dueno),gen_random_uuid(),'x','y','600111222');
  select id into a from public.avisos where propietario_id=p_dueno and tipo='accidente' and terminado_en is null; return a; end $$;
do $$ declare ana uuid; ben uuid; eva uuid; m uuid; a uuid; b uuid; c uuid; ea text; eb text; r record; x jsonb; y jsonb; otra uuid; begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); eva:=prueba.usuario('Eva','eva@prueba.test');
  m:=prueba.mascota(ana,'Luna'); perform prueba.mascota(ben,'Toby');
  -- La misma dirección es contacto de dos personas con una emergencia a la vez
  perform prueba.contacto(ana,'Mar','mar@prueba.test',1); perform prueba.contacto(ana,'Luis','luis@prueba.test',2);
  perform prueba.contacto(ben,'Mar','mar@prueba.test',1); perform prueba.contacto(ben,'Rut','rut@prueba.test',2);
  a:=prueba.emergencia(ana); b:=prueba.emergencia(ben);
  perform public.planificar_pendientes_v2(50);
  for r in select t.*,e.aviso_id from public.reservar_entregas_v2(50) t join public.eventos_aviso_v2 e on e.id=t.evento_id loop
    x:=public.contexto_envio_v2(r.id,r.lease_id);
    if r.aviso_id=a and r.alcance='contacto' then ea:='env-'||r.id; perform prueba.igual('grupo de la alerta',x->>'grupo','aviso-'||a); perform prueba.cierto('con versión y caducidad',(x->>'version')::bigint>1.7e12 and (x->>'segundos')::int between 60 and 86400);
      -- El rechazo llega antes de que se anote el envío
      perform public.registrar_estado_correo_v2('w1','rechazado',array['mar@prueba.test'],clock_timestamp(),ea); perform prueba.igual('todavía no se sabe de quién es',prueba.turnos(a),'Mar');
    elsif r.aviso_id=b and r.alcance='contacto' then eb:='env-'||r.id; end if;
    perform public.terminar_envio_v2(r.id,r.lease_id,'aceptada',null,'env-'||r.id);
  end loop;
  perform prueba.igual('al anotarlo, solo se salta el turno de esa emergencia',prueba.turnos(a)||' '||prueba.turnos(b),'Mar-,Luis Mar');
  perform prueba.igual('la entrega queda como fallida',(select t.estado||t.motivo from public.entregas_aviso_v2 t join public.correos_envios_v2 s on s.entrega_id=t.id where s.proveedor=ea),'fallidarechazo');
  perform public.registrar_estado_correo_v2('w2','entregado',array['mar@prueba.test'],clock_timestamp(),eb);
  perform public.registrar_estado_correo_v2('w3','rechazado',array['mar@prueba.test'],now()-interval '1 hour',eb);
  perform prueba.igual('un rechazo anterior a su entrega no cuenta',prueba.turnos(b),'Mar');
  perform prueba.cierto('ni estropea la dirección',not exists(select 1 from public.correos_rotos_v2));
  perform prueba.igual('sin volver a enviarlo',(select count(*)::text from public.correos_envios_v2 where proveedor=ea),'1');
  -- Una reserva caducada no pierde el número del correo
  perform public.terminar_envio_v2((select t.id from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id where e.aviso_id=a and t.alcance='contacto' order by e.creado_en desc limit 1),gen_random_uuid(),'aceptada',null,'env-suelto');
  perform prueba.cierto('número anotado aunque caduque la reserva',exists(select 1 from public.correos_envios_v2 where proveedor='env-suelto' and entrega_id is not null));

  -- A quién no hemos podido avisar
  perform public.planificar_pendientes_v2(50); perform prueba.como(ana); perform prueba.igual('Mar no, Luis en ello',prueba.personas(a),'Luis:en_curso,Mar:sin_aviso');
  perform prueba.como(ben); perform prueba.igual('nadie más lo ve',public.resumen_personas_aviso_v2(a)::text,null); perform prueba.igual('la de Ben',prueba.personas(b),'Mar:enviado');
  perform prueba.como(null); perform prueba.falla('ni sin sesión',format('select public.resumen_personas_aviso_v2(%L)',a),'permission denied'); perform prueba.servidor();
  perform prueba.falla('la web no puede anotar envíos',format('set role authenticated; select public.terminar_envio_v2(%L,%L,%L)',a,a,'aceptada'),'permission denied'); reset role;
  perform prueba.salir(a);
  perform prueba.como(ana); perform prueba.igual('Luis avisado',prueba.personas(a),'Luis:enviado,Mar:sin_aviso');
  -- El cierre siempre es posterior
  perform public.estoy_bien(a); perform prueba.servidor();
  perform prueba.cierto('el cierre lleva la versión más alta',(select (array_agg(tipo order by creado_en desc))[1]='estoy_bien' from public.eventos_aviso_v2 where aviso_id=a));

  -- Un móvil que falla no alarma si el email ha salido; solo móvil y falla, sí
  perform prueba.servidor(); delete from public.personas_confianza where propietario_id=ana;
  perform prueba.contacto(ana,'Eva',null,1,eva); insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) values(eva,'https://fcm.googleapis.com/prueba','x','y');
  c:=prueba.emergencia(ana); perform public.planificar_pendientes_v2(50);
  for r in select * from public.reservar_entregas_v2(50) loop perform public.terminar_envio_v2(r.id,r.lease_id,case r.canal when 'push' then 'fallida' else 'aceptada' end,case r.canal when 'push' then 'rechazo' end,null); end loop;
  perform prueba.como(ana); perform prueba.igual('móvil averiado con email',prueba.personas(c),'Eva:enviado'); perform prueba.servidor();
  update public.entregas_aviso_v2 t set estado='fallida' from public.eventos_aviso_v2 e where e.id=t.evento_id and e.aviso_id=c;
  perform prueba.como(ana); perform prueba.igual('ninguna vía',prueba.personas(c),'Eva:sin_aviso'); perform prueba.servidor();

  -- Una búsqueda: «se ha perdido» y «ya está en casa» van en el mismo grupo, y el primero no sale si ya terminó
  update public.mascotas set modo_perdida=true where id=m; perform public.planificar_pendientes_v2(50);
  select t.* into r from public.reservar_entregas_v2(50) t join public.eventos_aviso_v2 e on e.id=t.evento_id join public.avisos v on v.id=e.aviso_id where v.tipo='perdida' limit 1;
  x:=public.contexto_envio_v2(r.id,r.lease_id); perform prueba.igual('grupo de la búsqueda',x->>'grupo','busqueda-'||m);
  update public.mascotas set modo_perdida=false where id=m;
  perform prueba.igual('ya no se busca: no sale',public.contexto_envio_v2(r.id,r.lease_id)::text,null);
end $$;
