-- Moderación: solo se restaura la búsqueda que se retiró, comprobado en el servidor (SQL 87)
do $$ declare jon uuid; ana uuid; v uuid[]; m uuid; m2 uuid; d1 timestamptz; d2 timestamptz; d3 timestamptz; j jsonb; mal text:='';
  fila text:='select x from jsonb_array_elements(public.admin_denuncias_busqueda_v2()) x where (x->>''perdida_desde'')::timestamptz=';
begin
  jon:=prueba.usuario('Admin','admin@prueba.test'); insert into public.administradores values(jon);
  ana:=prueba.usuario('Ana','ana@prueba.test'); m:=prueba.mascota(ana,'Lua'); m2:=prueba.mascota(ana,'Milo');
  for i in 1..3 loop v:=v||prueba.usuario('V'||i,'v'||i||'@prueba.test'); end loop;
  update public.mascotas set modo_perdida=true,avisar_comunidad=true,busqueda_latitud=40,busqueda_longitud=-3 where id=m returning perdida_desde into d2;
  d1:=d2-interval '9 days';
  insert into public.denuncias_busqueda_v2(mascota_id,reportante_id,perdida_desde,motivo) values(m,v[1],d1,'falsa'),(m,v[1],d2,'datos'),(m,v[2],d2,'datos');

  perform prueba.como(jon);
  j:=public.admin_denuncias_busqueda_v2(); perform prueba.igual('dos búsquedas, dos filas',jsonb_array_length(j)::text,'2');
  perform prueba.igual('ninguna retirada',(j->0->>'bloqueada')||(j->1->>'bloqueada'),'falsefalse');
  -- Retirar la de ahora
  perform prueba.cierto('una antigua no se puede retirar',not public.admin_moderar_busqueda_v2(m,'retirar',d1));
  perform prueba.cierto('retirar la de ahora',public.admin_moderar_busqueda_v2(m,'retirar',d2));
  execute fila||quote_literal(d1) into j; perform prueba.igual('la fila antigua no aparece como retirada',j->>'bloqueada','false');
  perform prueba.igual('pero avisa de que no se difunde',j->>'retirada','true');
  execute fila||quote_literal(d2) into j; perform prueba.igual('la retirada sigue a la vista sin denuncias',(j->>'bloqueada')||(j->>'pendientes'),'true0');
  -- Restaurar desde la antigua
  perform prueba.cierto('restaurar desde la antigua no hace nada',not public.admin_moderar_busqueda_v2(m,'restaurar',d1));
  perform prueba.servidor(); perform prueba.cierto('sigue retirada',(select difusion_bloqueada_en is not null from public.mascotas where id=m));
  perform prueba.cierto('y la denuncia antigua, pendiente',exists(select 1 from public.denuncias_busqueda_v2 where mascota_id=m and perdida_desde=d1 and resuelta_en is null));
  perform prueba.como(jon); perform prueba.cierto('una fecha inventada tampoco',not public.admin_moderar_busqueda_v2(m,'restaurar',d2+interval '1 second'));
  -- Descartar la antigua sin tocar la retirada
  perform prueba.cierto('descartar la antigua',public.admin_moderar_busqueda_v2(m,'descartar',d1));
  j:=public.admin_denuncias_busqueda_v2(); perform prueba.igual('queda solo la retirada',jsonb_array_length(j)||(j->0->>'bloqueada'),'1true');

  -- Termina y se pierde otra vez: sigue retirada, atada a la búsqueda que se retiró
  perform prueba.servidor(); update public.mascotas set modo_perdida=false where id=m;
  perform prueba.como(jon); execute fila||quote_literal(d2) into j; perform prueba.igual('terminada: se puede restaurar',(j->>'bloqueada')||(j->>'actual'),'truefalse');
  perform prueba.servidor();
  perform prueba.falla('la búsqueda nueva no se difunde sola','update public.mascotas set modo_perdida=true,avisar_comunidad=true,busqueda_latitud=40,busqueda_longitud=-3 where id='''||m||'''','DIFUSION_RETIRADA');
  update public.mascotas set avisar_comunidad=false where id=m; update public.mascotas set modo_perdida=true,perdida_desde=d2+interval '2 days' where id=m;
  update public.mascotas set perdida_desde=d2+interval '2 days' where id=m returning perdida_desde into d3;
  insert into public.denuncias_busqueda_v2(mascota_id,reportante_id,perdida_desde,motivo) values(m,v[3],d3,'otra');
  perform prueba.como(jon); execute fila||quote_literal(d3) into j; perform prueba.igual('la nueva no aparece como retirada',(j->>'bloqueada')||(j->>'actual')||(j->>'retirada'),'falsetruetrue');
  perform prueba.cierto('ni se restaura desde ella',not public.admin_moderar_busqueda_v2(m,'restaurar',d3));
  perform prueba.cierto('se restaura la correcta',public.admin_moderar_busqueda_v2(m,'restaurar',d2));
  perform prueba.cierto('restaurar dos veces: la segunda no hace nada',not public.admin_moderar_busqueda_v2(m,'restaurar',d2));
  execute fila||quote_literal(d3) into j; perform prueba.igual('las denuncias de la nueva siguen pendientes',(j->>'pendientes')||(j->>'retirada'),'1false');
  perform prueba.cierto('retirar la nueva',public.admin_moderar_busqueda_v2(m,'retirar',d3));
  perform prueba.cierto('y la anterior ya no la restaura',not public.admin_moderar_busqueda_v2(m,'restaurar',d2));

  -- La web anterior no dice qué búsqueda
  perform prueba.cierto('sin fecha: restaura la retirada',public.admin_moderar_busqueda_v2(m,'restaurar'));
  perform prueba.cierto('sin fecha y sin nada retirado: no',not public.admin_moderar_busqueda_v2(m,'restaurar'));
  perform prueba.servidor(); insert into public.denuncias_busqueda_v2(mascota_id,reportante_id,perdida_desde,motivo) values(m2,v[1],d1,'falsa'),(m2,v[2],d2,'falsa');
  perform prueba.como(jon); perform prueba.cierto('sin fecha y sin búsqueda: descarta las que hay',public.admin_moderar_busqueda_v2(m2,'descartar'));
  perform prueba.cierto('retirar una que no se busca: no',not public.admin_moderar_busqueda_v2(m2,'retirar'));
  -- Las retiradas de antes de este SQL y las que se retiran desde «Alertas por aprobar»
  perform prueba.servidor(); insert into public.denuncias_busqueda_v2(mascota_id,reportante_id,perdida_desde,motivo) values(m2,v[3],d2-interval '1 day','falsa');
  update public.mascotas set difusion_bloqueada_en=now() where id=m2;
  perform prueba.igual('sin búsqueda en marcha: la última denunciada',(select difusion_bloqueada_desde::text from public.mascotas where id=m2),d2::text);
  -- Otra cuenta
  perform prueba.como(ana); perform prueba.falla('quien no administra no modera','select public.admin_moderar_busqueda_v2('''||m||''',''restaurar'','''||d3||''')','SOLO_ADMIN');
  perform prueba.falla('ni lo ve','select public.admin_denuncias_busqueda_v2()','SOLO_ADMIN');
  perform prueba.falla('ni cambia la marca','update public.mascotas set difusion_bloqueada_desde=null where id='''||m2||'''','permission denied');
  perform prueba.como(null); perform prueba.falla('sin sesión tampoco','select public.admin_moderar_busqueda_v2('''||m||''',''restaurar'')','permission denied');
end $$;
