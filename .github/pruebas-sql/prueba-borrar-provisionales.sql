-- Las cuentas provisionales sin uso se eliminan solas, con sus fotos y sus datos, y ninguna otra (SQL 92)
create function prueba.envejecer(p_usuario uuid,p_dias int) returns void language plpgsql security definer as $$ begin
  update auth.users set created_at=now()-make_interval(days=>p_dias),updated_at=now()-make_interval(days=>p_dias),last_sign_in_at=now()-make_interval(days=>p_dias) where id=p_usuario;
  set local session_replication_role=replica;   -- sin disparadores: actualizado_en se pondría en hoy
  update public.mascotas set actualizado_en=now()-make_interval(days=>p_dias) where propietario_id=p_usuario;
  update public.avisos set creado_en=now()-make_interval(days=>p_dias) where propietario_id=p_usuario;
  set local session_replication_role=origin;
end $$;
create function prueba.queda(p uuid) returns text language sql security definer as $$ select case when exists(select 1 from auth.users where id=p) then 'sí' else 'no' end $$;
-- En qué tablas de la web sigue apareciendo un identificador
create function prueba.rastro(p uuid) returns text language plpgsql security definer as $$ declare t text; n bigint; sale text[]:='{}'; begin
  for t in select c.relname from pg_class c where c.relnamespace='public'::regnamespace and c.relkind='r' order by 1 loop
    execute format('select count(*) from public.%I x where x::text like %L',t,'%'||p||'%') into n;
    if n>0 then sale:=sale||t; end if;
  end loop; return array_to_string(sale,','); end $$;

do $$ declare v6 uuid; v8 uuid; vsesion uuid; c89 uuid; c91 uuid; busca uuid; olvidada uuid; vista uuid; escaneo uuid; urgencia uuid; confirmada uuid; normal uuid; cuida uuid; comun uuid; lola uuid;
  m uuid; mb uuid; p uuid; r text; begin
  v6:=prueba.usuario(null,null,false,true); perform prueba.envejecer(v6,6);
  v8:=prueba.usuario(null,null,false,true); perform prueba.envejecer(v8,8);
  insert into storage.objects(bucket_id,name,owner_id) values('fotos-mascotas',v8||'/x/sin-ficha.jpg',v8::text);
  vsesion:=prueba.usuario(null,null,false,true); perform prueba.envejecer(vsesion,40);
  insert into auth.sessions(user_id,created_at,updated_at,refreshed_at) values(vsesion,now()-interval '40 days',now()-interval '40 days',(now()-interval '2 days') at time zone 'utc');
  c89:=prueba.usuario(null,null,false,true); perform prueba.mascota(c89,'Kira'); perform prueba.envejecer(c89,89);
  -- La de 91 días, creada como lo hace la web y con todo lo que puede dejar guardado
  c91:=prueba.usuario(null,null,false,true); m:=gen_random_uuid();
  insert into storage.objects(bucket_id,name,owner_id) values('fotos-mascotas',c91||'/'||m||'/foto.jpg',c91::text);
  perform prueba.como(c91);
  update public.propietarios set telefono='600111222' where id=c91;
  perform public.crear_busqueda_provisional_v2(m,'Luna','perro',jsonb_build_array(jsonb_build_object('ruta',c91||'/'||m||'/foto.jpg','perfil',true,'tipo','mascota','descripcion','','visibilidad','todos')),'perdida',40.41,-3.71,true,'Se asusta');
  perform prueba.servidor();
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,telefono) values(c91,m,'encontrada','La he visto','600333444');
  insert into public.personas_confianza(propietario_id,nombre,email,estado) values(c91,'Eva','eva@prueba.test','pendiente') returning id into p;
  insert into public.confianza_mascotas(persona_id,mascota_id) values(p,m) on conflict do nothing;
  insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) values(c91,'https://fcm.googleapis.com/c91','x','y');
  perform public.planificar_pendientes_v2(50);
  update public.mascotas set modo_perdida=false where id=m;
  perform prueba.envejecer(c91,91);
  busca:=prueba.usuario(null,null,false,true); mb:=prueba.mascota(busca,'Nala'); update public.mascotas set modo_perdida=true where id=mb; perform prueba.envejecer(busca,175);
  olvidada:=prueba.usuario(null,null,false,true); mb:=prueba.mascota(olvidada,'Rex'); update public.mascotas set modo_perdida=true where id=mb; perform prueba.envejecer(olvidada,190);
  vista:=prueba.usuario(null,null,false,true); mb:=prueba.mascota(vista,'Bimba'); update public.mascotas set modo_perdida=true where id=mb; perform prueba.envejecer(vista,400);
  insert into public.avisos(propietario_id,mascota_id,tipo,creado_en) values(vista,mb,'escaneo',now()-interval '100 days');
  escaneo:=prueba.usuario(null,null,false,true); mb:=prueba.mascota(escaneo,'Toby'); perform prueba.envejecer(escaneo,200);
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje) values(escaneo,mb,'encontrada','La tengo');
  urgencia:=prueba.usuario(null,null,false,true); perform prueba.mascota(urgencia,'Coco'); insert into public.avisos(propietario_id,tipo) values(urgencia,'accidente'); perform prueba.envejecer(urgencia,200);
  confirmada:=prueba.usuario('Ana','ana@prueba.test',true,true); perform prueba.envejecer(confirmada,400);
  normal:=prueba.usuario('Ben','ben@prueba.test',false,false); perform prueba.envejecer(normal,400);
  lola:=prueba.usuario('Lola','lola@prueba.test');
  cuida:=prueba.usuario(null,null,false,true); insert into public.personas_confianza(propietario_id,nombre,usuario_id,estado,aceptada_en) values(lola,'Pau',cuida,'aceptada',now()); perform prueba.envejecer(cuida,91);
  comun:=prueba.usuario(null,null,false,true); insert into public.comunidad_miembros(usuario_id,activo) values(comun,true); perform prueba.envejecer(comun,30);

  perform prueba.como(v8);
  perform prueba.falla('nadie lo llama desde la web','select public.borrar_provisionales_caducadas_v2()','permission denied');
  perform prueba.falla('ni ve la lista','select * from public.provisionales_caducadas_v2()','permission denied');
  perform prueba.servidor();
  perform prueba.igual('programado una sola vez',(select count(*)::text from cron.job where jobname='borrar-provisionales'),'1');
  perform prueba.igual('elimina solo cuatro',public.borrar_provisionales_caducadas_v2()::text,'4');
  perform prueba.igual('vacía, 6 días: sigue',prueba.queda(v6),'sí');
  perform prueba.igual('vacía, 8 días: fuera',prueba.queda(v8),'no');
  perform prueba.igual('vacía, pero abierta hace 2 días: sigue',prueba.queda(vsesion),'sí');
  perform prueba.igual('con mascota, 89 días: sigue',prueba.queda(c89),'sí');
  perform prueba.igual('con mascota, 91 días: fuera',prueba.queda(c91),'no');
  perform prueba.igual('en búsqueda, menos de 6 meses: sigue',prueba.queda(busca),'sí');
  perform prueba.igual('en búsqueda, más de 6 meses: fuera',prueba.queda(olvidada),'no');
  perform prueba.igual('en búsqueda, con un escaneo hace 100 días: sigue',prueba.queda(vista),'sí');
  perform prueba.igual('acaban de encontrarla: sigue',prueba.queda(escaneo),'sí');
  perform prueba.igual('emergencia abierta: sigue',prueba.queda(urgencia),'sí');
  perform prueba.igual('email confirmado: sigue',prueba.queda(confirmada),'sí');
  perform prueba.igual('cuenta normal sin confirmar: sigue',prueba.queda(normal),'sí');
  perform prueba.igual('era contacto de alguien, 91 días: fuera',prueba.queda(cuida),'no');
  perform prueba.igual('sin mascota pero en la Comunidad, 30 días: sigue',prueba.queda(comun),'sí');
  perform prueba.igual('de la mascota solo queda su número gastado',prueba.rastro(m),'fotos_pendientes_borrado_v2,ids_mascota_usados_v2');
  perform prueba.igual('y de la cuenta, la foto que espera a la limpieza',prueba.rastro(c91),'fotos_pendientes_borrado_v2');
  update public.fotos_pendientes_borrado_v2 set retirada_en=now()-interval '2 hours';
  select string_agg(split_part(x,'/',3),',' order by split_part(x,'/',3)) into r from unnest(public.reservar_limpieza_fotos_v2()) x;
  perform prueba.igual('la limpieza de cada hora recoge sus fotos',r,'foto.jpg,sin-ficha.jpg');
  perform prueba.igual('repetirlo no elimina nada más',public.borrar_provisionales_caducadas_v2()::text,'0');
end $$;
