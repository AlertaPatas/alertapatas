-- Avisar a la Comunidad exige elegirlo y saber el lugar, se envíe lo que se envíe desde la web
do $$ declare vera uuid; nina uuid; m uuid; f uuid; caso record; r jsonb;
begin
  vera:=prueba.usuario('Vera','vera@prueba.test');
  insert into public.comunidad_miembros(usuario_id) values(vera);
  insert into public.comunidad_zonas(usuario_id,nombre,latitud,longitud,radio_km) values(vera,'Casa',40.4,-3.7,10);
  for caso in select * from (values
    ('elegido y con lugar',true,40.41,-3.71,1),('elegido sin lugar',true,null,null,0),
    ('no elegido, con lugar',false,40.41,-3.71,0),('sin respuesta',null,40.41,-3.71,0)) x(que,avisar,lat,lon,avisados)
  loop
    nina:=prueba.usuario(null,null,false,true); m:=gen_random_uuid();
    perform prueba.como(nina);
    r:=public.crear_busqueda_provisional_v2(m,'Copo','gato','[]','perdida',caso.lat,caso.lon,caso.avisar,null);
    -- Repetir la petición cambiando la elección no la cambia
    perform public.crear_busqueda_provisional_v2(m,'Copo','gato','[]','perdida',40.41,-3.71,true,null);
    perform prueba.servidor();
    perform prueba.igual(caso.que,(select count(*)::text from public.preparar_alerta_comunidad(m)),caso.avisados::text);
    perform prueba.igual(caso.que||', al repetir',(select count(*)::text from public.preparar_alerta_comunidad(m)),'0');
  end loop;
  -- Desde una cuenta: quitar el lugar o la elección después también vale
  f:=prueba.usuario('Fer','fer@prueba.test'); m:=prueba.mascota(f,'Nube');
  perform prueba.como(f);
  update public.mascotas set modo_perdida=true,avisar_comunidad=true where id=m;   -- sin lugar
  perform prueba.servidor(); perform prueba.igual('cuenta, sin lugar',(select count(*)::text from public.preparar_alerta_comunidad(m)),'0');
  perform prueba.como(f); update public.mascotas set avisar_comunidad=false,busqueda_latitud=40.41,busqueda_longitud=-3.71 where id=m;
  perform prueba.servidor(); perform prueba.igual('cuenta, lugar sin elegir avisar',(select count(*)::text from public.preparar_alerta_comunidad(m)),'0');
end $$;
