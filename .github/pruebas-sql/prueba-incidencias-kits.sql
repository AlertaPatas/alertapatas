-- Pasar un kit a otra cuenta, historial y pregunta antes de usar la clave (SQL 97)
do $$ declare jon uuid; ana uuid; ben uuid; luna uuid; j jsonb; k jsonb; caja uuid; clave text; f jsonb;
begin
  jon:=prueba.usuario('Jon','jon@prueba.test'); ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); luna:=prueba.mascota(ana,'Luna');
  insert into public.administradores(usuario_id) values(jon);
  perform prueba.como(jon); perform public.admin_generar_tanda_v2(gen_random_uuid(),2,'QA');
  j:=public.admin_vender_v2(true,1,2,1,'P1'); caja:=(j->0->>'id')::uuid; clave:=j->0->>'clave';
  k:=public.admin_vender_v2(false,1,0,0,'P2');
  perform prueba.falla('sin estrenar no se pasa',format('select public.admin_caja_v2(%L,''cuenta'',''ben@prueba.test'')',caja),'KIT_SIN_ESTRENAR');
  perform prueba.como(ana); perform prueba.cierto('kit nuevo: pregunta',public.clave_de_kit_nuevo_v2(lower(clave)));
  perform prueba.cierto('pieza suelta o clave mala: no',not public.clave_de_kit_nuevo_v2(k->0->>'clave') and not public.clave_de_kit_nuevo_v2('NADA'));
  perform prueba.igual('se activa',public.activar_producto_v2((select codigo from public.codigos_fisicos where false),clave,luna),'no_valida');
  perform prueba.servidor(); perform set_config('qa.p',(select codigo from public.codigos_fisicos where tipo='placa' limit 1),true); perform set_config('qa.t',(select codigo from public.codigos_fisicos where forma='llavero' limit 1),true);
  perform prueba.como(ana); perform prueba.igual('placa',public.activar_producto_v2(current_setting('qa.p'),clave,luna),'activado');
  perform prueba.cierto('ya tiene cuenta: no pregunta',not public.clave_de_kit_nuevo_v2(clave));
  perform prueba.como(ben); perform prueba.igual('llavero de Ben',public.activar_producto_v2(current_setting('qa.t'),clave),'activado');
  perform prueba.falla('solo administración',format('select public.admin_caja_v2(%L,''cuenta'',''ben@prueba.test'')',caja),'SOLO_ADMIN');
  perform prueba.falla('el historial no se lee por fuera','select * from public.historial_cajas_v2','permission denied');
  perform prueba.como(jon);
  perform prueba.falla('cuenta que no existe',format('select public.admin_caja_v2(%L,''cuenta'',''no@prueba.test'')',caja),'CUENTA_NO_ENCONTRADA');
  perform prueba.falla('la misma',format('select public.admin_caja_v2(%L,''cuenta'',''ana@prueba.test'')',caja),'YA_ES_SU_KIT');
  perform prueba.falla('una caja suelta no es un kit',format('select public.admin_caja_v2(%L,''cuenta'',''ana@prueba.test'')',k->0->>'id'),'SIN_KIT');
  perform public.admin_caja_v2(caja,'cuenta',' BEN@prueba.test '); perform public.admin_caja_v2(caja,'nota','Se equivocó de cuenta'); perform public.admin_cambiar_pieza_v2(current_setting('qa.t'),'desactivar');
  select x into f from jsonb_array_elements(public.admin_cajas_v2('ben@prueba.test')->'cajas') x;
  perform prueba.igual('se busca y se ve su cuenta',f->>'cuenta','ben@prueba.test');
  perform prueba.igual('historial',(select string_agg(h->>'hecho',',') from jsonb_array_elements(f->'historial') h),'desactivar,nota,cuenta');
  perform prueba.cierto('sin emails en el historial',(f->'historial')::text !~ '@');
  perform prueba.servidor(); perform prueba.cierto('el kit cambia y la placa no se mueve',public.tiene_kit_v2(ben) and not public.tiene_kit_v2(ana) and (select usuario_id=ana and mascota_id=luna from public.codigos_fisicos where codigo=current_setting('qa.p')));
end $$;
