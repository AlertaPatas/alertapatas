-- Cantidades del camino al plan completo, sin datos de nadie (SQL 79)
create function prueba.veces(p text) returns text language sql security definer as $$ select count(*)::text from public.estadisticas where tipo=p $$;
do $$ declare ana uuid; ben uuid; jefa uuid; luna uuid; sol uuid; cid uuid; t text; k text; a uuid; c uuid;
begin
  jefa:=prueba.usuario('Jefa','jefa@prueba.test'); insert into public.administradores(usuario_id) values(jefa); perform prueba.mascota(jefa,'Kira');
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); perform prueba.usuario('Sin','sin@prueba.test',false);
  luna:=prueba.mascota(ana,'Luna'); sol:=prueba.mascota(ana,'Sol');
  insert into public.personas_confianza(propietario_id,nombre,email,estado,aceptada_en,orden) values(ana,'Cid','cid@prueba.test','aceptada',now(),1) returning id into cid;
  insert into public.confianza_mascotas(persona_id,mascota_id) values(cid,luna) on conflict do nothing; delete from public.confianza_mascotas where persona_id=cid and mascota_id=sol;
  perform prueba.como(jefa); k:=public.admin_camino_v2()::text; perform prueba.servidor();
  perform prueba.igual('ni la administración ni quien no confirma',k,'{"con_mascota": 1, "con_tarjeta": 0, "confirmadas": 2, "con_contacto": 0}');
  insert into public.confianza_mascotas(persona_id,mascota_id) values(cid,sol) on conflict do nothing;
  select codigo_tarjeta into t from public.propietarios where id=ana;
  perform prueba.como(ana); update public.propietarios set tarjeta_comprobada=t where id=ana; update public.propietarios set tarjeta_comprobada=t where id=ana;
  perform prueba.falla('nadie más lo ve','select public.admin_camino_v2()','NO_ADMIN');
  perform prueba.falla('ni apunta a mano','select public.apuntar(''tarjeta_comprobada'')','permission denied');
  perform prueba.como(jefa); k:=public.admin_camino_v2()::text; perform prueba.servidor();
  perform prueba.igual('plan completo una sola vez',k,'{"con_mascota": 1, "con_tarjeta": 1, "confirmadas": 2, "con_contacto": 1}');
  perform prueba.igual('la tarjeta se cuenta una vez',prueba.veces('tarjeta_comprobada'),'1');
  -- Simulacro que acaba sin nadie: no cuenta. Con todas cubiertas: sí.
  insert into public.avisos(propietario_id,tipo,mensaje,es_prueba) values(ana,'accidente','x',true) returning id into a;
  update public.avisos set terminado_en=now() where id=a;
  perform prueba.igual('sin cobertura no es completo',prueba.veces('simulacro_completo'),'0');
  insert into public.avisos(propietario_id,tipo,mensaje,es_prueba) values(ana,'accidente','x',true) returning id into a;
  if not exists(select 1 from public.avisos_mascotas where aviso_id=a) then insert into public.avisos_mascotas(aviso_id,mascota_id,nombre) values(a,luna,'Luna'),(a,sol,'Sol'); end if;
  select id into c from public.avisos_cadena where aviso_id=a limit 1;
  if c is null then insert into public.avisos_cadena(aviso_id,persona_id,orden) values(a,cid,1) returning id into c; end if;
  update public.avisos_mascotas set cubierta_por=c,aceptada_en=now() where aviso_id=a;
  update public.avisos set terminado_en=now() where id=a; update public.avisos set resuelto_en=now() where id=a;
  perform prueba.igual('con todas cubiertas, uno',prueba.veces('simulacro_completo'),'1');
  perform prueba.igual('no se guarda quién',(select string_agg(coalesce(detalle,'-'),',') from public.estadisticas where tipo in ('tarjeta_comprobada','simulacro_completo')),'-,-');
  perform prueba.cierto('sin sesión no se ejecuta',not has_function_privilege('anon','public.admin_camino_v2()','execute'));
end $$;
