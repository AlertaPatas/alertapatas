-- Activar productos: una clave por caja, entregada aparte; el código público no basta (SQL 77). Lotes y pedidos ficticios.
create table prueba.cod(tipo text, codigo text, n int); grant select on prueba.cod to public;
create table prueba.caj(n serial, id uuid, numero int, clave text); grant select on prueba.caj to public;
create function prueba.c(t text,i int) returns text language sql as $$ select codigo from prueba.cod where tipo=t and n=i $$;
create function prueba.k(i int) returns text language sql as $$ select clave from prueba.caj where n=i $$;
create function prueba.caja(i int) returns uuid language sql as $$ select id from prueba.caj where n=i $$;
create function prueba.unidad(p text) returns text language sql security definer as $$
  select (activado_en is not null)::text||'/'||(revocado_en is not null)::text from public.codigos_fisicos where codigo=p $$;
create function prueba.estado(i int) returns text language sql security definer as $$ select public.estado_caja_v2(c) from public.cajas_v2 c where id=prueba.caja(i) $$;
create function prueba.guardar(j jsonb) returns void language sql security definer as $$ insert into prueba.caj(id,numero,clave) select (x->>'id')::uuid,(x->>'numero')::int,x->>'clave' from jsonb_array_elements(j) x $$;
do $$ declare jon uuid; ana uuid; ben uuid; cid uuid; luna uuid; toby uuid; sol uuid; l uuid; t text; s text; j jsonb;
begin
  jon:=prueba.usuario('Admin','admin@prueba.test'); insert into public.administradores values(jon);
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test');
  luna:=prueba.mascota(ana,'Luna'); toby:=prueba.mascota(ana,'Toby'); sol:=prueba.mascota(ben,'Sol');
  -- Solo la administración
  perform prueba.como(ana);
  foreach s in array array['admin_crear_cajas_v2(1,1,2,1)','admin_cajas_v2()','admin_caja_v2(null,''anular'')','admin_pieza_v2(''X'')','admin_cambiar_pieza_v2(''X'',''desactivar'')'] loop
    perform prueba.falla('no es administración: '||s,'select public.'||s,'SOLO_ADMIN'); end loop;
  perform prueba.falla('las cajas no se leen','select * from public.cajas_v2','permission denied');
  perform prueba.falla('ni sus piezas','select * from public.piezas_caja_v2','permission denied');
  perform prueba.como(jon);
  foreach t in array array['placa','tarjeta','cartel'] loop l:=gen_random_uuid(); perform public.admin_generar_lote_v2(l,t,8,'Lote ficticio');
    perform prueba.servidor(); insert into prueba.cod select t,codigo,row_number() over(order by codigo) from public.codigos_fisicos where lote_id=l; perform prueba.como(jon); end loop;
  -- 1: kit con una placa más · 2: kit solo · 3: una placa suelta, ya entregada
  j:=public.admin_crear_cajas_v2(1,2,2,1,'Pedido ficticio 1'); perform prueba.guardar(j);
  perform prueba.guardar(public.admin_crear_cajas_v2(1,1,2,1)); perform prueba.guardar(public.admin_crear_cajas_v2(1,1,0,0,'Placa suelta',true));
  perform prueba.cierto('con forma legible',j->0->>'clave' ~ '^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$');
  perform prueba.falla('una caja vacía no','select public.admin_crear_cajas_v2(1,0,0,0)','DATOS_NO_VALIDOS');
  perform prueba.falla('ni con datos raros','select public.admin_crear_cajas_v2(1,null,2,1)','DATOS_NO_VALIDOS');
  perform prueba.cierto('el listado no enseña claves',strpos(public.admin_cajas_v2()::text,prueba.k(1))=0);
  perform prueba.servidor(); perform prueba.igual('en la base solo queda la huella',(select count(*)::text from public.cajas_v2 where strpos(huella||referencia,prueba.k(1))>0),'0');
  -- El código público no basta, ni una clave sin entregar
  perform prueba.como(null); perform prueba.falla('sin sesión',format('select public.activar_producto_v2(%L,%L)',prueba.c('placa',1),prueba.k(1)),'permission denied');
  perform prueba.igual('lo público no habla de claves',(select string_agg(k,',' order by k) from jsonb_object_keys(public.estado_codigo(prueba.c('placa',1))) k),'activado,revocado,tipo');
  perform prueba.como(ana);
  perform prueba.falla('por la puerta antigua',format('select public.activar_codigo(%L,%L)',prueba.c('placa',1),luna),'FALTA_CLAVE');
  perform prueba.igual('sin clave',public.activar_producto_v2(prueba.c('placa',1),null,luna),'falta_clave');
  perform prueba.igual('con la caja sin entregar',public.activar_producto_v2(prueba.c('placa',1),prueba.k(1),luna),'no_valida');
  perform prueba.como(jon); perform public.admin_caja_v2(prueba.caja(1),'entregar'); perform prueba.igual('ya enviada',prueba.estado(1),'entregada');
  perform prueba.como(ana);
  perform prueba.igual('código inventado: misma respuesta',public.activar_producto_v2('ZZZZZZZZ',prueba.k(1),luna),'no_valida');
  perform prueba.igual('clave inventada',public.activar_producto_v2(prueba.c('placa',1),'AAAA-AAAA-AAAA',luna),'no_valida');
  perform prueba.igual('en la mascota de otra persona no',public.activar_producto_v2(prueba.c('placa',1),prueba.k(1),sol),'elige_mascota');
  perform prueba.igual('sin mascota tampoco',public.activar_producto_v2(prueba.c('placa',1),prueba.k(1)),'elige_mascota');
  -- Una clave para toda la caja, escrita una sola vez
  perform prueba.igual('en minúsculas y sin guiones, sí',public.activar_producto_v2(lower(prueba.c('placa',1)),lower(replace(prueba.k(1),'-',' ')),luna),'activado');
  perform prueba.igual('repetir el mismo intento',public.activar_producto_v2(prueba.c('placa',1),prueba.k(1),luna),'activado');
  perform prueba.igual('su QR abre a Luna',public.ver_placa(prueba.c('placa',1))->>'nombre','Luna');
  perform prueba.igual('sabe lo que falta',public.pendientes_caja_v2()::text,'{"placa": 1, "cartel": 1, "tarjeta": 2}');
  perform prueba.igual('segunda placa sin clave',public.activar_producto_v2(prueba.c('placa',2),'',toby),'activado');
  perform prueba.igual('el cartel, sin clave',public.activar_producto_v2(prueba.c('cartel',1),null),'activado');
  perform prueba.igual('su tarjeta, sin clave',public.activar_producto_v2(prueba.c('tarjeta',1),null),'activado');
  perform prueba.igual('una tercera placa no entra',public.activar_producto_v2(prueba.c('placa',3),prueba.k(1),luna),'completa');
  perform prueba.igual('ni sin clave',public.activar_producto_v2(prueba.c('placa',3),null,luna),'falta_clave');
  perform prueba.como(ben); perform prueba.igual('a otra persona no le quedan pendientes',public.pendientes_caja_v2()::text,'{"placa": 0, "cartel": 0, "tarjeta": 0}');
  perform prueba.igual('pieza ya activada por otra persona',public.activar_producto_v2(prueba.c('placa',1),prueba.k(3),sol),'no_valida');
  perform prueba.igual('otra persona de la casa usa la misma clave',public.activar_producto_v2(prueba.c('tarjeta',2),prueba.k(1)),'activado');
  perform prueba.igual('caja completa',prueba.estado(1),'completa');
  -- Desactivar deja el hueco libre: sirve para cambiar una pieza
  perform prueba.como(jon); perform prueba.igual('desactivar',public.admin_cambiar_pieza_v2(prueba.c('placa',2),'desactivar')->>'estado','desactivada');
  perform prueba.como(null); perform prueba.igual('su QR ya no abre nada',public.ver_placa(prueba.c('placa',2))::text,null);
  perform prueba.como(ana); perform prueba.igual('la nueva entra sin otra clave',public.activar_producto_v2(prueba.c('placa',3),null,toby),'activado');
  perform prueba.como(jon); perform prueba.falla('la vieja no vuelve si su hueco está ocupado',format('select public.admin_cambiar_pieza_v2(%L,''reactivar'')',prueba.c('placa',2)),'NO_REACTIVABLE');
  perform public.admin_cambiar_pieza_v2(prueba.c('placa',3),'desactivar'); perform prueba.igual('con el hueco libre, sí',public.admin_cambiar_pieza_v2(prueba.c('placa',2),'reactivar')->>'estado','activa');
  perform prueba.como(null); perform prueba.igual('y abre a Toby',public.ver_placa(prueba.c('placa',2))->>'nombre','Toby');
  perform prueba.como(jon); perform prueba.igual('como nueva: sin cuenta ni caja',(public.admin_cambiar_pieza_v2(prueba.c('placa',3),'como_nueva')-'codigo'-'lote'-'falta_casa'-'forma')::text,'{"caja": null, "tipo": "placa", "cuenta": null, "estado": "nueva", "activado_en": null, "reactivable": false}');
  perform prueba.igual('una sin estrenar también se desactiva',public.admin_cambiar_pieza_v2(prueba.c('placa',8),'desactivar')->>'estado','desactivada');
  perform prueba.servidor(); perform prueba.igual('y no cuenta como activada',(select count(*)::text from public.codigos_fisicos f where f.codigo=prueba.c('placa',8) and f.usuario_id is not null)||prueba.unidad(prueba.c('placa',8)),'0true/true');
  -- Buscar
  perform prueba.como(jon);
  foreach s in array array['Pedido ficticio 1','ana@prueba',prueba.c('cartel',1),prueba.k(1)] loop
    perform prueba.igual('se encuentra por '||left(s,9),(select string_agg(x->>'referencia',',') from jsonb_array_elements(public.admin_cajas_v2(s)->'cajas') x),'Pedido ficticio 1'); end loop;
  perform prueba.igual('filtra por estado',jsonb_array_length(public.admin_cajas_v2('','preparada')->'cajas')::text,'1');
  perform prueba.igual('cuenta por estado',(public.admin_cajas_v2()->'cifras')::text,'{"vendida": 1, "completa": 1, "preparada": 1}');
  -- Clave perdida, anular y recuperar
  s:=public.admin_caja_v2(prueba.caja(3),'clave'); perform prueba.como(ben);
  perform prueba.igual('la anterior ya no vale',public.activar_producto_v2(prueba.c('placa',4),prueba.k(3),sol),'no_valida');
  perform prueba.como(jon); perform public.admin_caja_v2(prueba.caja(3),'anular'); perform prueba.como(ben);
  perform prueba.igual('anulada: la nueva tampoco',public.activar_producto_v2(prueba.c('placa',4),s,sol),'no_valida');
  perform prueba.como(jon); perform public.admin_caja_v2(prueba.caja(3),'recuperar'); perform prueba.como(ben);
  perform prueba.igual('recuperada: sí',public.activar_producto_v2(prueba.c('placa',4),s,sol),'activado');
  perform prueba.como(jon); perform prueba.falla('una caja usada no vuelve a «sin entregar»',format('select public.admin_caja_v2(%L,''no_entregada'')',prueba.caja(3)),'CAJA_EN_USO');
  perform public.admin_caja_v2(prueba.caja(3),'retirar'); perform prueba.igual('devuelta: su placa deja de funcionar',prueba.unidad(prueba.c('placa',4)),'true/true');
  -- Quitarla y volver a ponerla no pide clave, pero solo a su dueña
  perform prueba.servidor(); update public.codigos_fisicos set liberado_en=now(),mascota_id=null where codigo=prueba.c('placa',1);
  perform prueba.como(ben); perform prueba.falla('Ben no se la queda',format('select public.activar_codigo(%L,%L)',prueba.c('placa',1),sol),'PRODUCTO_NO_DISPONIBLE');
  perform prueba.igual('ni con la clave',public.activar_producto_v2(prueba.c('placa',1),prueba.k(1),sol),'no_valida');
  perform prueba.como(ana); perform prueba.igual('Ana la vuelve a poner',public.activar_codigo(prueba.c('placa',1),luna),'placa');
  -- Demasiados fallos
  perform prueba.como(jon); perform public.admin_caja_v2(prueba.caja(2),'entregar'); perform prueba.como(cid);
  for i in 1..10 loop s:=public.activar_producto_v2(prueba.c('cartel',3),'AAAA-AAAA-AAAA',null); end loop;
  perform prueba.igual('tras diez fallos, a esperar',public.activar_producto_v2(prueba.c('cartel',3),prueba.k(2),null),'espera');
  perform prueba.servidor(); perform prueba.igual('y no se ha activado nada',prueba.unidad(prueba.c('cartel',3)),'false/false');
  -- Lo activado antes de que hubiera claves sigue funcionando
  update public.codigos_fisicos set activado_en=now(),usuario_id=ben,mascota_id=sol where codigo=prueba.c('placa',5);
  perform prueba.como(null); perform prueba.igual('las ya activadas no cambian',public.ver_placa(prueba.c('placa',5))->>'nombre','Sol');
end $$;
