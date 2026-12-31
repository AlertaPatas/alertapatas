-- Plan básico configurable y recorrido de una venta: fabricar, vender, enviar, activar y devolver (SQL 83). Todo ficticio.
create function prueba.avisa(p_dueno uuid,p_km numeric) returns text language plpgsql security definer as $$ declare m uuid; n int; begin
  delete from public.alertas_comunidad; delete from public.difusiones_comunidad_v2;   -- cada búsqueda, sin los topes diarios de por medio
  -- Un grado de latitud son unos 111 km; el miembro vive en 40,0
  m:=prueba.mascota(p_dueno,'Copo '||gen_random_uuid());
  update public.mascotas set modo_perdida=true,avisar_comunidad=true,busqueda_latitud=40+p_km/111.2,busqueda_longitud=-3 where id=m;
  select count(*) into n from public.preparar_alerta_comunidad(m); return n::text; end $$;
create function prueba.est(p_id uuid) returns text language sql security definer as $$ select public.estado_caja_v2(c) from public.cajas_v2 c where id=p_id $$;
create function prueba.der(p_u uuid,p_t text,p_m uuid default null) returns text language sql security definer as $$ select public.derechos_v2(p_u,p_t,p_m)->>'estado' $$;
create function prueba.cod(p_l jsonb,p_i int,p_n int) returns text language sql as $$ select p_l->p_i->'codigos'->>p_n $$;
do $$ declare jon uuid; ana uuid; ben uuid; vera uuid; luna uuid; sol uuid; mia uuid; id uuid:=gen_random_uuid(); l jsonb; j jsonb; k jsonb; caja uuid; s text;
begin
  jon:=prueba.usuario('Admin','admin@prueba.test'); insert into public.administradores values(jon);
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); vera:=prueba.usuario('Vera','vera@prueba.test');
  luna:=prueba.mascota(ana,'Luna'); sol:=prueba.mascota(ana,'Sol'); mia:=prueba.mascota(ben,'Mía');
  insert into public.comunidad_miembros(usuario_id) values(vera);
  insert into public.comunidad_zonas(usuario_id,nombre,latitud,longitud,radio_km) values(vera,'Casa',40,-3,15);
  update public.ajustes set valor=maximo where clave='comunidad_busquedas_mes';
  -- Ajustes
  perform prueba.igual('un solo grupo del plan',(select count(*)::text from public.ajustes where grupo='Prueba y kit'),'10');
  perform prueba.igual('sin rastro de los antiguos',(select count(*)::text from public.ajustes where grupo in ('Suscripción','Gratis y suscripción','Invitaciones') or valor_gratis is not null),'0');
  perform prueba.igual('sigue apagado',(select activo::text from public.comercial_v2),'false');
  perform prueba.como(ana); foreach s in array array['admin_vender_v2(true,1,2,1)','admin_generar_tanda_v2(gen_random_uuid(),1,'''')','admin_guardar_ajuste(''basico_comunidad_km'',5,null)'] loop
    perform prueba.falla('solo la administración: '||s,'select public.'||s,case when s like '%guardar%' then 'NO_ADMIN' else 'SOLO_ADMIN' end); end loop;
  perform prueba.como(jon); perform public.admin_guardar_ajuste('prueba_dias',75,null); perform prueba.servidor();
  perform prueba.igual('los días se cambian en un solo sitio',(select dias_prueba::text from public.comercial_v2),'75');
  update public.ajustes set valor=60 where clave='prueba_dias';
  perform prueba.igual('apagado, la Comunidad llega a toda la zona',prueba.avisa(ana,10),'1');
  -- Encendido (solo aquí), Ana y Ben ya sin prueba
  update public.comercial_v2 set activo=true,hay_stock=true,activo_desde=now()-interval '1 year';
  update public.prueba_cuenta_v2 set primera_mascota_en=now()-interval '100 days' where usuario_id in (ana,ben);
  perform prueba.igual('Ana, en básico',prueba.der(ana,'tarjeta'),'basico');
  perform prueba.igual('a 4,5 km, sí',prueba.avisa(ana,4.5),'1'); perform prueba.igual('a 5,5 km, no',prueba.avisa(ana,5.5),'0');
  update public.ajustes set valor=12 where clave='basico_comunidad_km'; perform prueba.igual('con 12 km en el panel, sí',prueba.avisa(ana,10),'1');
  update public.ajustes set valor=20 where clave='basico_comunidad_km'; perform prueba.igual('nunca más allá de la zona del miembro',prueba.avisa(ana,18),'0');
  update public.ajustes set valor=5 where clave='basico_comunidad_km';
  -- 1. Fabricar dos kits de una vez
  perform prueba.como(jon); l:=public.admin_generar_tanda_v2(id,2,'Enero');
  perform prueba.igual('dos placas, dos carteles, dos tarjetas y dos llaveros (SQL 95)',(select string_agg((x->>'tipo')||jsonb_array_length(x->'codigos'),',') from jsonb_array_elements(l) x),'placa2,cartel2,tarjeta2,tarjeta2');
  perform prueba.cierto('repetir no crea más',public.admin_generar_tanda_v2(id,2,'Enero')=l);
  perform prueba.igual('stock',((public.admin_cajas_v2()->'stock')-'de_tarjeta'-'de_llavero')::text,'{"placa": 2, "cartel": 2, "tarjeta": 4}');
  -- 2. Vender
  perform prueba.falla('un kit sin cartel no es un kit','select public.admin_vender_v2(true,1,2,0,''P1'')','DATOS_NO_VALIDOS');
  perform prueba.falla('un pedido, una caja','select public.admin_vender_v2(true,1,2,1,''P1'',2)','DATOS_NO_VALIDOS');
  j:=public.admin_vender_v2(true,1,2,1,'Pedido 1'); caja:=(j->0->>'id')::uuid; perform prueba.igual('vendida, por enviar',prueba.est(caja),'vendida');
  k:=public.admin_vender_v2(false,1,0,0); perform prueba.igual('preparada',prueba.est((k->0->>'id')::uuid),'preparada');
  perform prueba.igual('lo reservado ya no está libre',((public.admin_cajas_v2()->'stock')-'de_tarjeta'-'de_llavero')::text,'{"placa": 0, "cartel": 1, "tarjeta": 2}');
  perform prueba.como(ben); perform prueba.igual('la preparada no vale todavía',public.activar_producto_v2(prueba.cod(l,0,1),k->0->>'clave',mia),'no_valida');
  perform prueba.como(jon); perform prueba.falla('vender pide el pedido',format('select public.admin_caja_v2(%L,''vender'')',k->0->>'id'),'FALTA_PEDIDO');
  perform public.admin_caja_v2((k->0->>'id')::uuid,'vender','Pedido 2');
  -- 3. Activar aunque nadie haya marcado el envío
  perform prueba.como(ben); perform prueba.igual('vendida: vale',public.activar_producto_v2(prueba.cod(l,0,1),k->0->>'clave',mia),'activado');
  perform prueba.igual('placa suelta: su mascota, completa',prueba.der(ben,'placa',mia),'fisico'); perform prueba.igual('el resto de la cuenta, no',prueba.der(ben,'tarjeta'),'basico');
  perform prueba.como(ana); perform prueba.igual('kit',public.activar_producto_v2(prueba.cod(l,0,0),j->0->>'clave',luna),'activado');
  perform prueba.igual('el kit abre toda la cuenta',prueba.der(ana,'tarjeta')||prueba.der(ana,'placa',sol)||prueba.der(ana,'cartel'),'fisicofisicofisico');
  perform prueba.igual('y la Comunidad entera',prueba.avisa(ana,10),'1');
  perform prueba.como(jon); perform public.admin_caja_v2(caja,'entregar'); perform prueba.igual('a medias',prueba.est(caja),'empezada');
  perform prueba.igual('activar no descuadra el stock',((public.admin_cajas_v2()->'stock')-'de_tarjeta'-'de_llavero')::text,'{"placa": 0, "cartel": 1, "tarjeta": 2}');
  perform public.admin_caja_v2(caja,'retirar'); perform prueba.igual('devuelto, vuelve al básico',prueba.der(ana,'tarjeta'),'basico');
  perform prueba.igual('lo de la caja devuelta sin estrenar queda libre',((public.admin_cajas_v2()->'stock')-'de_tarjeta'-'de_llavero')::text,'{"placa": 0, "cartel": 2, "tarjeta": 4}');
  -- Ningún premio por invitar
  perform prueba.servidor(); perform prueba.igual('sin meses de regalo',(select count(*)::text from pg_proc where proname in ('revisar_premio_invitacion','mis_invitaciones') and prosrc like '%invitar_meses_premio'', 0)%'),'2');
end $$;
