-- Un contacto que cuida de una mascota la pierde y empieza la búsqueda (SQL 91)
do $$ declare ana uuid; ben uuid; marta uuid; eva uuid; otro uuid; lua uuid; p uuid; q uuid; cod text; comp text; v jsonb; a uuid; r record; x jsonb; n int; begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); marta:=prueba.usuario('Marta','marta@prueba.test');
  eva:=prueba.usuario('Eva','eva@prueba.test'); otro:=prueba.usuario('Otro','otro@prueba.test');
  update public.propietarios set telefono='600111222' where id=ana;
  lua:=prueba.mascota(ana,'Lua'); select codigo_placa,codigo_compartir into cod,comp from public.mascotas where id=lua;
  insert into public.mascota_propietarios(mascota_id,usuario_id) values(lua,ben);
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Mi vecina','marta@prueba.test',marta,'aceptada',now(),1) returning id into p;
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Eva','eva@prueba.test',eva,'aceptada',now(),2) returning id into q;
  insert into public.confianza_mascotas(persona_id,mascota_id) values(p,lua),(q,lua) on conflict do nothing;
  insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) select u,'https://fcm.googleapis.com/'||u,'x','y' from unnest(array[ana,ben,marta,eva]) u;

  -- 1. Quién puede
  perform prueba.como(null); perform prueba.falla('sin cuenta, no',format('select public.empezar_busqueda_contacto_v2(%L,null,null,false,null,null,false)',lua),'permission denied');
  perform prueba.como(otro); perform prueba.falla('quien no la cuida, no',format('select public.empezar_busqueda_contacto_v2(%L,null,null,false,null,null,false)',lua),'NO_ES_TU_MASCOTA');
  perform prueba.como(marta);
  perform prueba.falla('teléfono incompleto',format('select public.empezar_busqueda_contacto_v2(%L,null,null,false,null,''612'',false)',lua),'TELEFONO_NO_VALIDO');
  update public.mascotas set nombre='X',modo_perdida=true where id=lua; get diagnostics n=row_count;
  perform prueba.igual('sigue sin poder tocar la ficha',n::text,'0');
  perform prueba.falla('ni leer la tabla','select * from public.busquedas_contacto_v2','permission denied');
  perform prueba.igual('la empieza',public.empezar_busqueda_contacto_v2(lua,40.4,-3.7,true,'Se asusta','612 345 678',false),'empezada');
  perform prueba.igual('repetirlo no la duplica',public.empezar_busqueda_contacto_v2(lua,1,1,true,null,null,false),'ya_estaba');
  perform prueba.como(eva); perform prueba.igual('otro contacto no la pisa',public.empezar_busqueda_contacto_v2(lua,1,1,true,null,null,false),'otra');
  perform prueba.falla('ni la cambia',format('select public.cambiar_busqueda_contacto_v2(%L,''{"telefono":"699999999"}'')',lua),'NO_ES_TU_MASCOTA');
  perform prueba.falla('ni la cierra',format('select public.finalizar_busqueda_v2(%L,true)',lua),'NO_ES_TU_MASCOTA');
  perform prueba.igual('sabe quién la busca',(select nombre||'/'||soy_yo from public.busquedas_de_contactos_v2()),'Marta/false');

  -- 2. La placa
  perform prueba.como(null); v:=public.ver_placa(cod);
  perform prueba.igual('sale el de Marta y no el de Ana',(v->>'telefono')||'/'||coalesce(v->>'telefono_titular','-')||'/'||(v->>'la_busca_un_contacto'),'612 345 678/-/true');
  perform prueba.cierto('nunca en un enlace compartido',public.ver_placa(comp)->>'telefono' is null and public.ver_placa(comp)->>'telefono_titular' is null);
  perform prueba.como(marta); perform public.cambiar_busqueda_contacto_v2(lua,'{"titular_atiende":true}');
  v:=public.ver_placa(cod); perform prueba.igual('si Ana puede atender, los dos',(v->>'telefono')||'/'||(v->>'telefono_titular'),'612 345 678/600111222');
  perform public.cambiar_busqueda_contacto_v2(lua,'{"telefono":null}');
  v:=public.ver_placa(cod); perform prueba.igual('sin el de Marta, el de Ana',(v->>'telefono')||'/'||coalesce(v->>'telefono_titular','-'),'600111222/-');
  perform prueba.como(ben); perform prueba.falla('Ben no decide sobre el teléfono de Ana',format('select public.mostrar_telefono_titular_v2(%L,true)',lua),'TELEFONO_SOLO_TITULAR');
  perform prueba.como(ana); perform prueba.cierto('Ana sí',public.mostrar_telefono_titular_v2(lua,false));
  perform prueba.cierto('sin ninguno, no sale ninguno',public.ver_placa(cod)->>'telefono' is null);
  perform prueba.como(marta); perform public.cambiar_busqueda_contacto_v2(lua,'{"titular_atiende":true,"telefono":"612345678"}');
  perform prueba.servidor(); update public.mascotas set telefono_en_placa='nunca' where id=lua;
  perform prueba.cierto('si Ana eligió no enseñarlo nunca, no sale',public.ver_placa(cod)->>'telefono_titular' is null);
  update public.mascotas set telefono_en_placa='perdida' where id=lua;

  -- 3. Nuevo avistamiento y mensaje
  perform prueba.como(marta); perform prueba.cierto('mueve la zona sin tocar la Comunidad',public.cambiar_busqueda_contacto_v2(lua,'{"latitud":41,"longitud":-3,"mensaje":"Nuevo"}'));
  perform prueba.igual('guardado',(select busqueda_latitud||mensaje_perdida from public.mascotas where id=lua),'41Nuevo');
  perform prueba.falla('media ubicación no vale',format('select public.cambiar_busqueda_contacto_v2(%L,''{"latitud":41}'')',lua),'UBICACION_NO_VALIDA');

  -- 4. A quién se avisa
  perform prueba.servidor(); perform public.planificar_pendientes_v2(50);
  perform prueba.igual('se ha perdido: a todos menos a Marta',(select string_agg(distinct pr.nombre,',' order by pr.nombre) from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id
    join public.avisos av on av.id=e.aviso_id join public.propietarios pr on pr.id=t.usuario_id where av.tipo='perdida'),'Ana,Ben,Eva');
  perform public.registrar_escaneo(cod);
  perform public.registrar_aviso_v2('encontrada',cod,gen_random_uuid(),'Está aquí',null,'655444333');
  perform public.planificar_pendientes_v2(50);
  perform prueba.igual('escaneo: su familia y Marta, solo al móvil',(select string_agg(pr.nombre||':'||t.canal,',' order by pr.nombre) from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id
    join public.avisos av on av.id=e.aviso_id join public.propietarios pr on pr.id=t.usuario_id where av.tipo='escaneo'),'Ana:push,Ben:push,Marta:push');
  n:=0;
  for r in select t.*,av.tipo,pr.nombre from public.reservar_entregas_v2(50) t join public.eventos_aviso_v2 e on e.id=t.evento_id join public.avisos av on av.id=e.aviso_id join public.propietarios pr on pr.id=t.usuario_id loop
    x:=public.contexto_envio_v2(r.id,r.lease_id);
    perform prueba.igual(r.tipo||' a '||r.nombre||': dice quién la busca',(x->'busca'->>'nombre')||(x->'busca'->>'soy_yo'),'Marta'||(r.nombre='Marta')::text);
    if r.tipo='encontrada' and r.nombre='Marta' then n:=n+1; end if;
  end loop;
  perform prueba.igual('a Marta le llega «la han encontrado» por email y móvil',n::text,'2');

  -- 5. Deja de ser contacto en plena búsqueda: su teléfono desaparece y vuelve el de Ana
  begin
    delete from public.confianza_mascotas where persona_id=p;
    v:=public.ver_placa(cod); perform prueba.igual('vuelve el de Ana',(v->>'telefono')||(v->>'la_busca_un_contacto'),'600111222false');
    perform prueba.como(marta); perform prueba.falla('y ya no puede cerrarla',format('select public.finalizar_busqueda_v2(%L,true)',lua),'NO_ES_TU_MASCOTA');
    raise exception 'deshacer';
  exception when others then if sqlerrm<>'deshacer' then raise; end if; end;

  -- 6. Marta la cierra
  perform prueba.como(marta); perform prueba.igual('la cierra',public.finalizar_busqueda_v2(lua,true),'finalizada');
  perform prueba.igual('repetirlo no avisa dos veces',public.finalizar_busqueda_v2(lua,true),'ya_estaba');
  perform prueba.servidor();
  perform prueba.igual('sin teléfono guardado y con quién la cerró',(select (telefono is null)::text||(cerrada_por=marta)::text||(usuario_id=marta)::text from public.busquedas_contacto_v2),'truetruetrue');
  perform prueba.igual('un solo «ya está en casa»',(select count(*)::text from public.avisos where tipo='en_casa' and creado_por=marta),'1');
  perform public.planificar_pendientes_v2(50);
  for r in select t.* from public.reservar_entregas_v2(50) t join public.eventos_aviso_v2 e on e.id=t.evento_id join public.avisos av on av.id=e.aviso_id where av.tipo='en_casa' loop
    perform prueba.igual('se dice que la ha cerrado Marta',public.contexto_envio_v2(r.id,r.lease_id)->'busca'->>'cerrada','true'); end loop;

  -- 7. Si la empieza Ana, todo como siempre (aquí todo pasa en el mismo instante: se aparta la búsqueda anterior)
  update public.busquedas_contacto_v2 set perdida_desde=perdida_desde-interval '1 day',terminada_en=terminada_en-interval '1 day';
  perform prueba.como(ana); update public.mascotas set modo_perdida=true where id=lua;
  v:=public.ver_placa(cod); perform prueba.igual('sale el de Ana',(v->>'telefono')||(v->>'la_busca_un_contacto'),'600111222false');
  perform prueba.como(marta); perform prueba.falla('y Marta no puede cerrar la de Ana',format('select public.finalizar_busqueda_v2(%L,true)',lua),'NO_ES_TU_MASCOTA');
  perform prueba.como(ana); perform prueba.igual('Ana la cierra',public.finalizar_busqueda_v2(lua,false),'finalizada');
  perform prueba.como(marta); perform public.empezar_busqueda_contacto_v2(lua,null,null,true,null,null,false);
  perform prueba.como(ana); perform prueba.igual('Ana puede cerrar la de Marta',public.finalizar_busqueda_v2(lua,true),'finalizada');
end $$;
