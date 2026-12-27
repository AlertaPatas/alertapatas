-- Activar un producto: hace falta la clave entregada aparte; el código público no basta (SQL 77). Lote ficticio.
create table prueba.claves(codigo text, clave text, n serial); grant select on prueba.claves to public;
create function prueba.cod(i int) returns text language sql as $$ select codigo from prueba.claves where n=i $$;
create function prueba.cla(i int) returns text language sql as $$ select clave from prueba.claves where n=i $$;
create function prueba.unidad(p text) returns text language sql security definer as $$
  select (activado_en is not null)::text||'/'||(revocado_en is not null)::text from public.codigos_fisicos where codigo=p $$;
do $$ declare jon uuid; ana uuid; ben uuid; cid uuid; luna uuid; sol uuid; lote uuid:=gen_random_uuid(); lt uuid:=gen_random_uuid(); j jsonb; vieja text; s text;
begin
  jon:=prueba.usuario('Admin','admin@prueba.test'); insert into public.administradores values(jon);
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test');
  luna:=prueba.mascota(ana,'Luna'); sol:=prueba.mascota(ben,'Sol');
  -- Taller
  perform prueba.como(ana);
  perform prueba.falla('solo administración crea claves',format('select public.admin_crear_claves_v2(%L)',lote),'SOLO_ADMIN');
  perform prueba.falla('ni entrega','select public.admin_entregar_v2(array[''X''])','SOLO_ADMIN');
  perform prueba.falla('ni retira','select public.admin_retirar_v2(''X'')','SOLO_ADMIN');
  perform prueba.falla('ni sustituye','select public.admin_sustituir_v2(''X'',''Y'')','SOLO_ADMIN');
  perform prueba.falla('las claves no se leen','select * from public.claves_activacion_v2','permission denied');
  perform prueba.como(jon);
  perform public.admin_generar_lote_v2(lote,'placa',6,'Lote ficticio');
  j:=public.admin_crear_claves_v2(lote); vieja:=j->0->>'clave';
  j:=public.admin_crear_claves_v2(lote);
  perform prueba.igual('una clave por unidad',jsonb_array_length(j)::text,'6');
  perform prueba.cierto('con forma legible',j->0->>'clave' ~ '^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$');
  perform prueba.cierto('el lote no las enseña',public.admin_lote_codigos_v2(lote)::text not like '%'||(j->0->>'clave')||'%');
  perform prueba.servidor(); insert into prueba.claves(codigo,clave) select x->>'codigo',x->>'clave' from jsonb_array_elements(j) x;
  perform prueba.igual('en la base solo queda la huella',(select count(*)::text from public.claves_activacion_v2 k join prueba.claves c on k.huella like '%'||c.clave||'%'),'0');

  -- El código público no basta
  perform prueba.como(null);
  perform prueba.falla('sin sesión',format('select public.activar_producto_v2(%L,%L)',prueba.cod(1),prueba.cla(1)),'permission denied');
  perform prueba.igual('lo público no habla de claves',(select string_agg(k,',' order by k) from jsonb_object_keys(public.estado_codigo(prueba.cod(1))) k),'activado,revocado,tipo');
  perform prueba.como(ben);
  perform prueba.falla('solo con el código, por la puerta antigua',format('select public.activar_codigo(%L,%L)',prueba.cod(1),sol),'FALTA_CLAVE');
  perform prueba.igual('sin clave',public.activar_producto_v2(prueba.cod(1),null,sol),'no_valida');
  perform prueba.igual('con la clave buena pero sin entregar',public.activar_producto_v2(prueba.cod(1),prueba.cla(1),sol),'no_valida');
  perform prueba.como(jon); perform prueba.igual('entrega de tres',public.admin_entregar_v2(array[prueba.cod(1),prueba.cod(2),lower(prueba.cod(3))],'Pedido ficticio 1')::text,'3');
  perform prueba.igual('entregar dos veces no cuenta',public.admin_entregar_v2(array[prueba.cod(1)])::text,'0');
  perform prueba.igual('volver a crear claves no toca las entregadas',jsonb_array_length(public.admin_crear_claves_v2(lote))::text,'3');
  perform prueba.como(ben);
  perform prueba.igual('código inventado: misma respuesta',public.activar_producto_v2('ZZZZZZZZ',prueba.cla(1),sol),'no_valida');
  perform prueba.igual('clave de otra unidad',public.activar_producto_v2(prueba.cod(1),prueba.cla(2),sol),'no_valida');
  perform prueba.igual('clave anterior',public.activar_producto_v2(prueba.cod(1),vieja,sol),'no_valida');
  -- Con la clave
  perform prueba.como(ana);
  perform prueba.igual('en la mascota de otra persona no',public.activar_producto_v2(prueba.cod(1),prueba.cla(1),sol),'elige_mascota');
  perform prueba.igual('sin mascota tampoco',public.activar_producto_v2(prueba.cod(1),prueba.cla(1)),'elige_mascota');
  perform prueba.igual('en minúsculas y sin guiones, sí',public.activar_producto_v2(lower(prueba.cod(1)),lower(replace(prueba.cla(1),'-',' ')),luna),'activado');
  perform prueba.igual('repetir el mismo intento',public.activar_producto_v2(prueba.cod(1),prueba.cla(1),luna),'activado');
  perform prueba.igual('su QR abre a Luna',public.ver_placa(prueba.cod(1))->>'nombre','Luna');
  perform prueba.como(ben);
  perform prueba.igual('ya usada, por otra persona: misma respuesta',public.activar_producto_v2(prueba.cod(1),prueba.cla(1),sol),'no_valida');
  -- Quitarla y volver a ponerla no pide clave, pero solo a su dueña
  perform prueba.servidor(); update public.codigos_fisicos set liberado_en=now(),mascota_id=null where codigo=prueba.cod(1);
  perform prueba.como(ben); perform prueba.falla('Ben no se la queda',format('select public.activar_codigo(%L,%L)',prueba.cod(1),sol),'PRODUCTO_NO_DISPONIBLE');
  perform prueba.igual('ni con la clave',public.activar_producto_v2(prueba.cod(1),prueba.cla(1),sol),'no_valida');
  perform prueba.como(ana); perform prueba.igual('Ana la vuelve a poner',public.activar_codigo(prueba.cod(1),luna),'placa');
  -- Pérdida antes de estrenar, sustitución y retirada
  perform prueba.como(jon); perform prueba.igual('anular una perdida',public.admin_retirar_v2(prueba.cod(2)),'anulado');
  perform prueba.como(ana); perform prueba.igual('la perdida ya no se activa',public.activar_producto_v2(prueba.cod(2),prueba.cla(2),luna),'no_valida');
  perform prueba.como(jon); j:=public.admin_crear_claves_v2(lote); s:=(select x->>'clave' from jsonb_array_elements(j) x where x->>'codigo'=prueba.cod(4));
  perform public.admin_sustituir_v2(prueba.cod(1),prueba.cod(4),'Cambio ficticio');
  perform prueba.falla('no se sustituye dos veces con la misma',format('select public.admin_sustituir_v2(%L,%L)',prueba.cod(3),prueba.cod(4)),'SUSTITUCION_NO_VALIDA');
  perform prueba.igual('la sustituida queda retirada',prueba.unidad(prueba.cod(1)),'true/true');
  perform prueba.como(null); perform prueba.igual('y su QR ya no abre nada',public.ver_placa(prueba.cod(1))::text,null);
  perform prueba.como(ana); perform prueba.igual('la nueva se activa con la suya',public.activar_producto_v2(prueba.cod(4),s,luna),'activado');
  -- Demasiados fallos
  perform prueba.como(cid);
  for i in 1..10 loop s:=public.activar_producto_v2(prueba.cod(3),'AAAA-AAAA-AAAA',null); end loop;
  perform prueba.igual('al décimo primero, a esperar',public.activar_producto_v2(prueba.cod(3),prueba.cla(3),null),'espera');
  perform prueba.servidor(); perform prueba.igual('y no se ha activado nada',prueba.unidad(prueba.cod(3)),'false/false');
  -- Una unidad activada antes de que hubiera claves sigue funcionando
  update public.codigos_fisicos set activado_en=now(),usuario_id=ben,mascota_id=sol where codigo=prueba.cod(5); delete from public.claves_activacion_v2 where codigo=prueba.cod(5);
  perform prueba.como(null); perform prueba.igual('las ya activadas no cambian',public.ver_placa(prueba.cod(5))->>'nombre','Sol');
end $$;
