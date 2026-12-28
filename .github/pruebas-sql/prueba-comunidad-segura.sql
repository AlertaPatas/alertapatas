-- Alertas a la Comunidad que no se pierden ni se repiten, denuncias por búsqueda y freno de la lista (SQL 87)
do $$ declare jon uuid; ana uuid; v uuid[]; u uuid; m uuid; m2 uuid; ids uuid[]; desde timestamptz; d2 timestamptz; r record; j jsonb;
begin
  jon:=prueba.usuario('Admin','admin@prueba.test'); insert into public.administradores values(jon);
  ana:=prueba.usuario('Ana','ana@prueba.test'); m:=prueba.mascota(ana,'Lua'); m2:=prueba.mascota(ana,'Milo');
  for i in 1..4 loop u:=prueba.usuario('V'||i,'v'||i||'@prueba.test'); v:=v||u; insert into public.comunidad_miembros(usuario_id,por_email,por_movil) values(u,true,i>2);
    insert into public.comunidad_zonas(usuario_id,nombre,latitud,longitud,radio_km) values(u,'Casa',40,-3.0-i*0.001,10); end loop;
  insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) select x,'https://fcm.googleapis.com/'||x,'p','a' from unnest(v[3:4]) x;
  update public.ajustes set valor=3 where clave='comunidad_personas_por_busqueda';
  update public.mascotas set modo_perdida=true,avisar_comunidad=true,busqueda_latitud=40,busqueda_longitud=-3 where id=m returning perdida_desde into desde;

  select array_agg(e.id) into ids from public.preparar_alerta_comunidad_v2(m) e;
  perform prueba.igual('tope de personas',cardinality(ids)::text,'3');
  perform prueba.igual('quedan pendientes',(select count(*)::text from public.alertas_comunidad where envio='pendiente'),'3');
  perform prueba.igual('dos emails, el mismo lote',(select count(*)||'/'||count(distinct envio_lote) from public.alertas_comunidad where por_email),'2/1');
  update public.mascotas set busqueda_latitud=40.001 where id=m;
  perform prueba.igual('mover el punto no reinicia el tope',(select count(*)::text from public.preparar_alerta_comunidad_v2(m)),'0');
  perform prueba.cierto('nada que repetir mientras se envía',not public.hay_comunidad_por_reintentar_v2());

  -- Uno aceptado, otro temporal, otro rechazado
  perform public.resultado_alerta_comunidad_v2(ids[1:1],'busqueda','enviada');
  perform public.resultado_alerta_comunidad_v2(ids[2:2],'busqueda','reintento');
  perform public.resultado_alerta_comunidad_v2(ids[3:3],'busqueda','fallida');
  perform prueba.igual('estados',(select string_agg(envio,',' order by array_position(ids,id)) from public.alertas_comunidad where id=any(ids)),'enviada,pendiente,fallida');
  perform prueba.igual('la rechazada deja sitio',(select count(*)::text from public.preparar_alerta_comunidad_v2(m)),'1');
  update public.alertas_comunidad set envio_siguiente=now()-interval '1 second' where id=ids[2];
  perform prueba.cierto('toca repetir',public.hay_comunidad_por_reintentar_v2());
  perform prueba.igual('solo la que falló un momento',(select string_agg(x.id::text,',') from public.reintentar_alerta_comunidad_v2() x),ids[2]::text);
  perform prueba.igual('reservada: no se coge dos veces',(select count(*)::text from public.reintentar_alerta_comunidad_v2()),'0');
  update public.alertas_comunidad set envio_intentos=6 where id=ids[2]; perform public.resultado_alerta_comunidad_v2(ids[2:2],'busqueda','reintento');
  perform prueba.igual('a la sexta se deja',(select envio from public.alertas_comunidad where id=ids[2]),'fallida');

  -- Vuelve a casa: la buena noticia, solo a quien recibió la alerta y con notificaciones
  delete from public.alertas_comunidad; update public.ajustes set valor=1000 where clave='comunidad_personas_por_busqueda';
  perform public.preparar_alerta_comunidad_v2(m);
  perform public.resultado_alerta_comunidad_v2(array(select id from public.alertas_comunidad where usuario_id=v[3]),'busqueda','enviada');
  update public.mascotas set modo_perdida=false where id=m;
  perform prueba.igual('en casa: solo quien la recibió',(select string_agg(x.usuario_id::text,',') from public.preparar_alerta_en_casa_v2(m,desde) x),v[3]::text);
  perform prueba.igual('lo que no salió ya no sale',(select count(*)::text from public.alertas_comunidad where envio='pendiente'),'0');
  -- La otra notificación sí había salido y lo sabemos tarde
  perform public.resultado_alerta_comunidad_v2(array(select id from public.alertas_comunidad where usuario_id=v[4]),'busqueda','enviada');
  perform prueba.igual('llega tarde: también su cierre',(select string_agg(x.tipo||x.usuario_id,',') from public.reintentar_alerta_comunidad_v2() x),'en_casa'||v[4]);
  update public.alertas_comunidad set cierre_siguiente=now()-interval '1 second' where cierre='pendiente'; update public.mascotas set modo_perdida=true where id=m;
  perform prueba.igual('si se pierde otra vez, no se dice que está en casa',(select count(*)::text from public.reintentar_alerta_comunidad_v2() x where x.tipo='en_casa'),'0');

  -- La función ya publicada sigue igual
  delete from public.alertas_comunidad; update public.mascotas set modo_perdida=true,avisar_comunidad=true,busqueda_latitud=40,busqueda_longitud=-3 where id=m2;
  perform prueba.igual('la anterior',(select count(*)::text from public.preparar_alerta_comunidad(m2)),'4');
  perform prueba.igual('sin dejar nada pendiente',(select count(*)::text from public.alertas_comunidad where envio<>'enviada'),'0');
  perform prueba.igual('email de reserva',(select count(*)::text from public.emails_reserva_comunidad_v2(m2,v[3:3])),'1');
  perform prueba.igual('en otro lote',(select count(distinct envio_lote)::text from public.alertas_comunidad where por_email),'2');

  -- Denuncias: una antigua y otra de la búsqueda de ahora
  select perdida_desde into d2 from public.mascotas where id=m2;
  insert into public.denuncias_busqueda_v2(mascota_id,reportante_id,perdida_desde,motivo) values(m2,v[1],d2-interval '9 days','falsa'),(m2,v[1],d2,'datos'),(m2,v[2],d2,'datos');
  perform prueba.como(jon); j:=public.admin_denuncias_busqueda_v2();
  perform prueba.igual('dos filas, la actual primero',(j->0->>'actual')||(j->0->>'pendientes')||(j->1->>'actual')||(j->1->>'pendientes'),'true2false1');
  perform prueba.cierto('una antigua no retira la de ahora',not public.admin_moderar_busqueda_v2(m2,'retirar',d2-interval '9 days'));
  perform prueba.cierto('descartar la antigua',public.admin_moderar_busqueda_v2(m2,'descartar',d2-interval '9 days'));
  perform prueba.igual('no toca las de ahora',public.admin_denuncias_busqueda_v2()->0->>'pendientes','2');
  perform prueba.cierto('retirar sin decir cuál, la de ahora',public.admin_moderar_busqueda_v2(m2,'retirar'));
  j:=public.admin_denuncias_busqueda_v2(); perform prueba.igual('sigue a la vista para restaurarla',(j->0->>'bloqueada')||(j->0->>'pendientes'),'true0');
  perform prueba.como(ana); perform prueba.falla('solo administración','select public.admin_denuncias_busqueda_v2()','SOLO_ADMIN');
  perform prueba.falla('la cola no es pública','select public.reintentar_alerta_comunidad_v2()','permission denied');

  -- Lista del kit
  perform prueba.como(null); perform set_config('request.jwt.claims','{"role":"anon"}',true);
  perform set_config('request.headers','{"cf-connecting-ip":"203.0.113.7"}',true);
  for i in 1..5 loop insert into public.lista_espera(nombre,email,servicio,acepta_privacidad) values('x',case when i<3 then 'Repe@prueba.test' else i||'@prueba.test' end,'todos',true); end loop;
  perform prueba.falla('seis en una hora no','insert into public.lista_espera(nombre,email,servicio,acepta_privacidad) values(''x'',''6@prueba.test'',''todos'',true)','LISTA_DEMASIADAS');
  perform set_config('request.headers','{"cf-connecting-ip":"203.0.113.8"}',true);
  insert into public.lista_espera(nombre,email,servicio,acepta_privacidad) values('x','7@prueba.test','todos',true);
  perform prueba.falla('la huella no se lee','select * from public.lista_espera_intentos_v2','permission denied');
  perform prueba.servidor(); perform prueba.igual('un correo repetido no falla ni se duplica',(select count(*)::text from public.lista_espera),'5');
  perform prueba.cierto('nunca la dirección',not exists(select 1 from public.lista_espera_intentos_v2 where huella like '%203.0%'));
end $$;
