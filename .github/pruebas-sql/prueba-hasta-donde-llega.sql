-- Hasta qué paso llega cada cuenta y cuentas de prueba (SQL 98)
create function prueba.paso(p_jefa uuid,p uuid,p_campo text default 'paso') returns text language plpgsql as $$ declare r text; begin
  perform prueba.como(p_jefa); select x->>p_campo into r from jsonb_array_elements(public.admin_cuentas_v3()) x where x->>'id'=p::text; perform prueba.servidor(); return r; end $$;
do $$ declare jefa uuid; ana uuid; ben uuid; cid uuid; sin uuid; pro uuid; luna uuid; per uuid; a uuid; c uuid; t text;
begin
  jefa:=prueba.usuario('Jefa','jefa@prueba.test'); insert into public.administradores(usuario_id) values(jefa); perform prueba.mascota(jefa,'Kira');
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); cid:=prueba.usuario('Cid','cid@prueba.test');
  sin:=prueba.usuario('Sin','sin@prueba.test',false); pro:=prueba.usuario('Pro',null,false,true);
  perform prueba.igual('la administración no cuenta',prueba.paso(jefa,jefa),null);
  perform prueba.igual('sin confirmar',prueba.paso(jefa,sin),'0'); perform prueba.igual('provisional no cuenta',prueba.paso(jefa,pro),null);
  perform prueba.igual('se registra',prueba.paso(jefa,ana),'1');
  luna:=prueba.mascota(ana,'Luna'); perform prueba.igual('añade mascota',prueba.paso(jefa,ana),'2');
  select codigo_tarjeta into t from public.propietarios where id=ana; update public.propietarios set tarjeta_preparada=t where id=ana;
  perform prueba.igual('no se salta pasos',prueba.paso(jefa,ana),'2');
  insert into public.personas_confianza(propietario_id,nombre,email,estado,orden) values(ana,'Cid','cid@prueba.test','pendiente',1) returning id into per;
  perform prueba.igual('invita',prueba.paso(jefa,ana),'3');
  update public.personas_confianza set estado='aceptada',aceptada_en=now(),usuario_id=cid where id=per;
  insert into public.confianza_mascotas(persona_id,mascota_id) values(per,luna) on conflict do nothing;
  perform prueba.igual('acepta y ya tenía la tarjeta',prueba.paso(jefa,ana),'5');
  update public.propietarios set tarjeta_preparada=null where id=ana; perform prueba.igual('sin tarjeta',prueba.paso(jefa,ana),'4');
  update public.propietarios set tarjeta_preparada=t where id=ana;
  perform prueba.igual('quien solo es contacto, aparte',prueba.paso(jefa,cid),null); perform prueba.igual('solo ayuda',prueba.paso(jefa,cid,'solo_ayuda'),'true');
  insert into public.mascota_propietarios(mascota_id,usuario_id) values(luna,ben); perform prueba.igual('mascota compartida con su contacto',prueba.paso(jefa,ben),'4');
  insert into public.avisos(propietario_id,tipo,mensaje,es_prueba) values(ana,'accidente','x',true) returning id into a;
  perform prueba.igual('en marcha no cuenta',prueba.paso(jefa,ana),'5');
  update public.avisos_mascotas set cubierta_por=null where aviso_id=a; update public.avisos set terminado_en=now() where id=a;
  perform prueba.igual('simulacro sin ayuda',prueba.paso(jefa,ana),'6');
  insert into public.avisos(propietario_id,tipo,mensaje,es_prueba) values(ana,'accidente','x',true) returning id into a;
  if not exists(select 1 from public.avisos_mascotas where aviso_id=a) then insert into public.avisos_mascotas(aviso_id,mascota_id,nombre) values(a,luna,'Luna'); end if;
  select id into c from public.avisos_cadena where aviso_id=a limit 1;
  if c is null then insert into public.avisos_cadena(aviso_id,persona_id,orden) values(a,per,1) returning id into c; end if;
  update public.avisos_mascotas set cubierta_por=c,aceptada_en=now() where aviso_id=a; update public.avisos set terminado_en=now() where id=a;
  perform prueba.igual('sale bien',prueba.paso(jefa,ana),'7');
  delete from public.avisos where propietario_id=ana; perform prueba.igual('sigue aunque se borre la alerta',prueba.paso(jefa,ana),'7');
  -- Una emergencia de verdad no es un simulacro
  insert into public.avisos(propietario_id,tipo,mensaje) values(ben,'accidente','x') returning id into a; update public.avisos set terminado_en=now() where id=a;
  perform prueba.igual('emergencia real, no',(select count(*)::text from public.camino_cuentas_v2 where usuario_id=ben),'0');
  perform prueba.como(jefa); perform public.admin_cuenta_de_prueba_v2(ana,true); perform prueba.falla('cuenta que no existe','select public.admin_cuenta_de_prueba_v2(gen_random_uuid(),true)','NO_EXISTE');
  perform prueba.igual('de prueba',prueba.paso(jefa,ana,'de_prueba'),'true'); perform prueba.igual('sin perder su paso',prueba.paso(jefa,ana),'7');
  perform prueba.como(jefa); perform public.admin_cuenta_de_prueba_v2(ana,false); perform prueba.igual('se desmarca',prueba.paso(jefa,ana,'de_prueba'),'false');
  perform prueba.como(ana); perform prueba.falla('nadie más lo ve','select public.admin_cuentas_v3()','NO_ADMIN');
  perform prueba.falla('ni marca','select public.admin_cuenta_de_prueba_v2(auth.uid(),true)','NO_ADMIN');
  perform prueba.falla('ni lee la tabla','select * from public.camino_cuentas_v2','permission denied');
  perform prueba.servidor(); perform prueba.cierto('sin sesión no',not has_function_privilege('anon','public.admin_cuentas_v3()','execute'));
  delete from auth.users where id=ana; perform prueba.igual('se borra con la cuenta',(select count(*)::text from public.camino_cuentas_v2),'0');
end $$;
