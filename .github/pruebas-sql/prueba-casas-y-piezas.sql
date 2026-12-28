-- Activar un cartel con su casa de una vez, casas eliminadas, validación en el servidor y turnos (SQL 86)
create table prueba.k(clave text,id uuid); grant all on prueba.k to public;
create table prueba.c(n int,codigo text); grant all on prueba.c to public;
do $$ declare jon uuid; ana uuid; ben uuid; lua uuid; milo uuid; rex uuid; l uuid:=gen_random_uuid(); clave text; c text[]; pueblo uuid:=gen_random_uuid(); playa uuid:=gen_random_uuid(); r text; viejo text; j jsonb;
begin
  jon:=prueba.usuario('Admin','admin@prueba.test'); insert into public.administradores values(jon);
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test');
  lua:=prueba.mascota(ana,'Lua'); milo:=prueba.mascota(ana,'Milo','gato'); rex:=prueba.mascota(ben,'Rex');
  perform prueba.como(jon); perform public.admin_generar_lote_v2(l,'cartel',4,'Lote ficticio');
  j:=public.admin_crear_cajas_v2(1,0,0,3,null,true); clave:=j->0->>'clave';
  perform prueba.servidor(); select array_agg(codigo order by codigo) into c from public.codigos_fisicos where lote_id=l;

  perform prueba.como(ana);
  -- Clave mala: no queda ninguna casa y el intento cuenta
  perform prueba.cierto('una clave mala no activa',public.activar_cartel_v2(c[1],'MALA-MALA-MALA','nueva',pueblo,'Pueblo','Madrid',array[lua])<>'activado');
  perform prueba.igual('ni crea la casa',(select count(*)::text from public.casas_v2),'0');
  -- Datos de la casa malos: se deshace también la activación
  perform prueba.falla('mascota ajena',format('select public.activar_cartel_v2(%L,%L,%L,%L,%L,%L,array[%L]::uuid[])',c[1],clave,'nueva',pueblo,'Pueblo','Madrid',rex),'CASA_SIN_MASCOTAS');
  perform prueba.servidor(); perform prueba.cierto('la pieza sigue sin estrenar',(select activado_en is null and usuario_id is null from public.codigos_fisicos where codigo=c[1]));
  perform prueba.igual('y la caja sin gastar',(select count(*)::text from public.piezas_caja_v2),'0'); perform prueba.como(ana);
  -- Todo bien, y repetir no duplica
  for i in 1..2 loop r:=public.activar_cartel_v2(c[1],clave,'nueva',pueblo,'Pueblo','Madrid',array[lua]); perform prueba.igual('activado '||i,r,'activado'); end loop;
  perform prueba.igual('una casa',(select count(*)::text from public.casas_v2),'1');
  perform prueba.igual('el cartel es de esa casa',(select casa_id::text from public.codigos_fisicos where codigo=c[1]),pueblo::text);
  -- Otra pestaña que no sabe que ya hay casas
  perform prueba.falla('sin elegir casa no se activa',format('select public.activar_cartel_v2(%L,%L,%L)',c[2],clave,'unica'),'ELIGE_CASA');
  perform prueba.falla('casa ajena o inexistente',format('select public.activar_cartel_v2(%L,%L,%L,%L)',c[2],clave,'casa',gen_random_uuid()),'CASA_NO_VALIDA');
  perform prueba.servidor(); perform prueba.cierto('sigue sin estrenar',(select activado_en is null from public.codigos_fisicos where codigo=c[2])); perform prueba.como(ana);
  perform prueba.igual('en una que ya existe',public.activar_cartel_v2(c[2],clave,'casa',pueblo),'activado');
  perform prueba.igual('en la primera',public.activar_cartel_v2(c[3],clave,'primera'),'activado');
  perform prueba.falla('un cartel no se activa sin sesión de otra persona',format('select public.asignar_cartel_casa_v2(%L,null)','NADA'),'CODIGO_NO_VALIDO');

  -- Desactivado, casa eliminada y vuelto a activar: avisa, sin nombrar la casa equivocada ni enseñar mascotas
  update public.propietarios set cartel_qr='cuidados' where id=ana;
  perform prueba.falla('con el cartel activo no se elimina',format('select public.eliminar_casa_v2(%L)',pueblo),'CASA_CON_CARTEL');
  perform prueba.como(jon); perform public.admin_cambiar_pieza_v2(c[1],'desactivar'); perform public.admin_cambiar_pieza_v2(c[2],'desactivar');
  perform prueba.como(ana); perform public.eliminar_casa_v2(pueblo); perform public.anadir_casa_v2(playa,'Playa',array[milo]);
  perform prueba.como(jon); perform public.admin_cambiar_pieza_v2(c[1],'reactivar');
  perform prueba.cierto('el panel dice que falta la casa',(public.admin_pieza_v2(c[1])->>'falta_casa')::boolean);
  perform prueba.como(null); j:=public.ver_cartel(c[1]);
  perform prueba.cierto('se puede avisar',j is not null); perform prueba.igual('sin mascotas de otra casa',jsonb_array_length(j->'mascotas')::text,'0');
  perform public.registrar_aviso_v2('casa',c[1],gen_random_uuid(),'Humo');
  perform prueba.servidor(); perform prueba.cierto('llega a su dueño sin nombre de casa',exists(select 1 from public.avisos where casa_nombre is null and casa_id is null));
  delete from public.avisos;
  perform prueba.como(ana); perform prueba.cierto('su dueño ve que falta',(select casa_pendiente from public.codigos_fisicos where codigo=c[1]));
  perform public.asignar_cartel_casa_v2(c[1],null);
  perform prueba.como(null); perform prueba.igual('al elegir la primera, vuelve a enseñarlas',jsonb_array_length(public.ver_cartel(c[1])->'mascotas')::text,'2');
  perform public.registrar_aviso_v2('casa',c[1],gen_random_uuid(),'Humo');
  perform prueba.servidor(); perform prueba.igual('y la nombra',(select casa_nombre from public.avisos),'Madrid');

  -- Por la API, sin pasar por la página
  perform prueba.como(ana); perform public.anadir_casa_v2(pueblo,'Pueblo',array[lua]);
  perform prueba.falla('nombre repetido entre casas',format('update public.casas_v2 set nombre=%L where id=%L',' playa ',pueblo),'CASA_REPETIDA');
  perform prueba.falla('igual que la primera',format('update public.casas_v2 set nombre=%L where id=%L','MADRID',pueblo),'CASA_REPETIDA');
  perform prueba.falla('ni la primera igual que otra',format('update public.propietarios set cartel_nombre=%L where id=%L','Playa',ana),'CASA_REPETIDA');
  perform prueba.falla('sin mascotas propias no',format('update public.casas_v2 set mascotas=array[%L]::uuid[] where id=%L',rex,pueblo),'CASA_SIN_MASCOTAS');
  update public.casas_v2 set mascotas=array[lua,rex,lua] where id=pueblo;
  perform prueba.igual('las ajenas y repetidas se quitan',(select array_to_string(mascotas,',') from public.casas_v2 where id=pueblo),lua::text);

  -- El QR anterior de una casa no sirve para otra
  select codigo into viejo from public.casas_v2 where id=pueblo; r:=public.rotar_qr_casa_v2(pueblo,viejo);
  perform prueba.igual('repetir devuelve el mismo',public.rotar_qr_casa_v2(pueblo,viejo),r);
  perform prueba.falla('el de otra casa no vale',format('select public.rotar_qr_casa_v2(%L,%L)',playa,viejo),'QR_CAMBIO');
  perform prueba.servidor();
  perform prueba.cierto('activar y administrar esperan el mismo turno',(select bool_and(pg_get_functiondef(f) like '%''cajas''%') from unnest(array['public.activar_producto_v2(text,text,uuid)','public.admin_caja_v2(uuid,text,text)','public.admin_cambiar_pieza_v2(text,text)']::regprocedure[]) f));
end $$;
