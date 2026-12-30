-- Escanear la placa de una mascota en búsqueda: notificación a su familia, sin email y sin contactos (SQL 90)
do $$ declare ana uuid; ben uuid; eva uuid; m uuid; p uuid; a uuid; r record; x jsonb; n int:=0; codigo text; begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); eva:=prueba.usuario('Eva','eva@prueba.test');
  m:=prueba.mascota(ana,'Luna'); select codigo_placa into codigo from public.mascotas where id=m;
  insert into public.mascota_propietarios(mascota_id,usuario_id) values(m,ben);
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Eva','eva@prueba.test',eva,'aceptada',now(),1) returning id into p;
  insert into public.confianza_mascotas(persona_id,mascota_id) values(p,m) on conflict do nothing;
  insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) select u,'https://fcm.googleapis.com/'||u,'x','y' from unnest(array[ana,ben,eva]) u;
  perform public.registrar_escaneo(codigo);
  perform prueba.igual('en casa no avisa',(select count(*)::text from public.avisos where tipo='escaneo'),'0');
  update public.mascotas set modo_perdida=true,perdida_desde=now() where id=m;
  perform public.registrar_escaneo(codigo); perform public.registrar_escaneo(codigo);
  perform prueba.igual('dos seguidos, una alerta',(select count(*)::text from public.avisos where tipo='escaneo'),'1');
  select id into a from public.avisos where tipo='escaneo';
  perform public.planificar_pendientes_v2(50);
  perform prueba.igual('solo notificación y solo a su familia',(select string_agg(t.canal||':'||t.alcance,',' order by t.alcance desc) from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id where e.aviso_id=a),'push:propietario,push:copropietario');
  for r in select t.*,e.aviso_id from public.reservar_entregas_v2(50) t join public.eventos_aviso_v2 e on e.id=t.evento_id loop
    continue when r.aviso_id<>a; n:=n+1;
    x:=public.contexto_envio_v2(r.id,r.lease_id);
    perform prueba.igual('con su nombre',x->>'mascota','Luna'); perform prueba.igual('y su tipo',x->'aviso'->>'tipo','escaneo');
    update public.mascotas set modo_perdida=false where id=m;
    perform prueba.cierto('si ya está en casa, no sale',public.contexto_envio_v2(r.id,r.lease_id) is null);
    update public.mascotas set modo_perdida=true where id=m;
  end loop;
  perform prueba.igual('las dos se han podido enviar',n::text,'2');
  -- Lo demás sigue llegando por email
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje) values(ana,m,'encontrada','x') returning id into a;
  perform public.planificar_pendientes_v2(50);
  perform prueba.cierto('«la han encontrado» sigue con email',exists(select 1 from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id where e.aviso_id=a and t.canal='email' and t.alcance='propietario'));
end $$;
