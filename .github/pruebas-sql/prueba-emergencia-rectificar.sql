-- Cadena de emergencia: preguntar, renunciar, volver a preguntar, cambiar de idea y cierre para todos (SQL 73)
create function prueba.paso(p_nombre text) returns public.avisos_cadena language sql security definer as $$
  select * from public.avisos_cadena where nombre=p_nombre order by paso desc limit 1 $$;
create function prueba.cuida(p_mascota text) returns text language sql security definer as $$
  select c.nombre from public.avisos_mascotas m left join public.avisos_cadena c on c.id=m.cubierta_por where m.nombre=p_mascota order by m.aviso_id desc limit 1 $$;
-- El trabajador de envíos, sin enviar: todo «aceptado», o lo que diga p_motivo para el email
create function prueba.enviar(p_motivo text default null) returns text language plpgsql security definer as $$ declare t record; c jsonb; s text:=''; begin
  perform public.planificar_pendientes_v2(50);
  for t in select * from public.reservar_entregas_v2(50) loop
    c:=public.contexto_entrega_v2(t.id,t.lease_id);
    s:=s||coalesce(c->>'tipo_evento','-')||':'||coalesce(c->>'email','-')||case when (c->>'cierre_neutro')::boolean then ':neutro' else '' end||' ';
    if (c->>'cierre_neutro')::boolean and (c->>'propietario' is not null or c->>'token' is not null or c->'aviso'->>'mensaje' is not null or c->'aviso'->>'resuelto_por' is not null) then raise exception 'El cierre neutro lleva datos: %',c; end if;
    perform public.finalizar_entrega_v2(t.id,t.lease_id,case when p_motivo is null then 'aceptada' else 'reintento' end,p_motivo);
  end loop; return s; end $$;
do $$ declare ana uuid; luis uuid; mar uuid; luna uuid; sol uuid; pl uuid; pm uuid; a uuid; tl text; tm text; j jsonb; s text; n int; ajeno uuid;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); luis:=prueba.usuario('Luis','luis@prueba.test');
  create temp table tarjeta_ana as select codigo_tarjeta codigo from public.propietarios where id=ana; grant select on tarjeta_ana to public;
  luna:=prueba.mascota(ana,'Luna'); sol:=prueba.mascota(ana,'Sol');
  insert into public.personas_confianza(propietario_id,nombre,email,usuario_id,estado,aceptada_en,orden) values(ana,'Luis','luis@prueba.test',luis,'aceptada',now(),1) returning id into pl;
  insert into public.personas_confianza(propietario_id,nombre,email,estado,aceptada_en,orden) values(ana,'Mar','mar@prueba.test','aceptada',now(),2) returning id into pm;
  perform prueba.igual('los dos cuidan de las dos',(select count(*)::text from public.confianza_mascotas),'4');
  perform prueba.como(null);
  perform public.registrar_aviso_v2('accidente',(select codigo from tarjeta_ana),gen_random_uuid(),'Se ha caído','Calle Mayor','600111222');
  perform prueba.servidor();
  select id into a from public.avisos where propietario_id=ana and tipo='accidente';
  perform prueba.igual('avisa primero a Luis',(select nombre from public.avisos_cadena where aviso_id=a),'Luis');
  s:=prueba.enviar(); perform prueba.cierto('sale el email de Luis',s like '%paso:luis@prueba.test %');
  tl:=(prueba.paso('Luis')).token;

  -- Mientras no ha respondido, usa los botones normales
  perform prueba.como(null);
  perform prueba.igual('sin responder no se ofrece rectificar',(public.ver_alerta(tl)->'rectificables')::text,null);
  perform prueba.falla('ni se puede',format('select public.rectificar_respuesta_v2(%L,array[%L]::uuid[])',tl,luna),'COBERTURA_CAMBIADA');
  perform public.responder_alerta_mascotas(tl,'no_puedo',null);
  perform prueba.igual('tras un no, puede cambiar de idea',jsonb_array_length(public.ver_alerta(tl)->'rectificables')::text,'2');
  perform prueba.igual('sin ver aún nada privado',(public.ver_alerta(tl)->'mascotas')::text,'[]');
  tm:=(prueba.paso('Mar')).token;
  perform public.responder_alerta_mascotas(tm,'me_encargo',array[luna]);
  perform prueba.igual('se vuelve a preguntar a Luis por Sol',(prueba.paso('Luis')).repregunta::text,'true');
  -- Con el enlace antiguo. Luna ya la cuida Mar: no se le quita
  perform prueba.falla('no desplaza a quien ya se encarga',format('select public.rectificar_respuesta_v2(%L,array[%L,%L]::uuid[])',tl,luna,sol),'COBERTURA_CAMBIADA');
  perform prueba.igual('y no deja nada a medias',prueba.cuida('Sol'),null);
  s:=public.rectificar_respuesta_v2(tl,array[sol]);
  perform prueba.igual('queda en su última solicitud',s,(prueba.paso('Luis')).token);
  perform prueba.igual('Luis cuida de Sol',prueba.cuida('Sol'),'Luis'); perform prueba.igual('Mar sigue con Luna',prueba.cuida('Luna'),'Mar');
  perform prueba.igual('repetirlo da lo mismo',public.rectificar_respuesta_v2(tl,array[sol]),s);
  tl:=s;
  perform prueba.igual('ve los cuidados de Sol',public.ver_alerta(tl)->'mascotas'->0->>'nombre','Sol');
  perform prueba.servidor(); perform prueba.cierto('todas con ayuda',(select resuelto_en is not null from public.avisos where id=a));
  s:=prueba.enviar(); perform prueba.igual('no hay dos avisos de «ya tienen ayuda» a la misma persona',(length(s)-length(replace(s,'me_encargo:ana@','')))::text,length('me_encargo:ana@')::text);

  -- Renuncia y vuelve otra vez
  perform prueba.como(null); perform public.renunciar_ayuda_v2(tl,array[sol]);
  perform prueba.igual('sin ayuda otra vez',prueba.cuida('Sol'),null);
  tl:=public.rectificar_respuesta_v2(tl,array[sol]);
  perform prueba.igual('vuelve a cuidarla',prueba.cuida('Sol'),'Luis');
  perform prueba.igual('y puede renunciar de nuevo',(public.renunciar_ayuda_v2(tl,array[sol]))[1]::text,sol::text);
  tl:=public.rectificar_respuesta_v2(tl,array[sol]);
  perform prueba.como(ana);
  j:=public.estado_cobertura_aviso(a);
  perform prueba.igual('historia de Sol',(select string_agg(h->>'contacto'||' '||(h->>'accion'),', ' order by x.orden) from jsonb_array_elements(j->'mascotas'->1->'historia') with ordinality x(h,orden)),
    'Luis pregunta, Luis no_puede, Mar pregunta, Mar no_puede, Luis repregunta, Luis acepta, Luis renuncia, Luis acepta, Luis renuncia, Luis acepta');
  perform prueba.como(luis); perform prueba.igual('solo la ve quien la tiene',public.estado_cobertura_aviso(a)::text,null);
  perform prueba.falla('ni leyendo la tabla','select 1 from public.avisos_historial_v2','permission denied');

  -- Luis deja de ser contacto con la emergencia abierta
  perform public.dejar_de_cuidar(pl,null);
  perform prueba.como(null);
  perform prueba.igual('su enlace deja de funcionar',public.ver_alerta(tl)::text,null);
  perform prueba.falla('y no puede volver',format('select public.rectificar_respuesta_v2(%L,array[%L]::uuid[])',tl,sol),'ALERTA_NO_VALIDA');
  perform prueba.servidor(); perform public.revisar_cadenas(); perform prueba.igual('Sol vuelve a necesitar ayuda',prueba.cuida('Sol'),null);
  perform prueba.enviar();
  perform prueba.como(ana); perform public.estoy_bien(a); perform prueba.servidor();
  s:=prueba.enviar();
  perform prueba.cierto('cierre normal para Mar',s like '%estoy_bien:mar@prueba.test %');
  perform prueba.cierto('y sin datos para Luis',s like '%estoy_bien:luis@prueba.test:neutro %');
  perform prueba.igual('nadie lo recibe dos veces',(select max(x.veces)::text from (select count(*) veces from regexp_matches(s,'(\S+@prueba\.test)','g') m group by m) x),'1');
  perform prueba.como(null);
  j:=public.ver_alerta(tm);
  perform prueba.cierto('terminada: el enlace no enseña nada privado',j->>'mensaje' is null and j->>'telefono' is null and j->>'lugar' is null and j->'mascotas'='[]' and coalesce(j->'rectificables','[]')='[]' and j->'aportaciones' is null);
  perform prueba.falla('ni se puede cambiar la respuesta',format('select public.rectificar_respuesta_v2(%L,array[%L]::uuid[])',tm,sol),'ALERTA_RESUELTA');
  perform prueba.como(ana); j:=public.estado_cobertura_aviso(a);
  perform prueba.igual('el resultado se conserva',j->'mascotas'->0->>'estado','confirmada');
  delete from public.personas_confianza where id=pm;
  perform prueba.igual('aunque Mar ya no sea contacto',public.estado_cobertura_aviso(a)->'mascotas'->0->>'estado','confirmada');

  -- Se borran todas las fichas con la emergencia abierta: quien recibió el aviso se entera del final
  perform prueba.servidor(); delete from public.personas_confianza where propietario_id=ana; delete from public.avisos where id=a;
  insert into public.personas_confianza(propietario_id,nombre,email,estado,aceptada_en) values(ana,'Mar','mar@prueba.test','aceptada',now());
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente',(select codigo from tarjeta_ana),gen_random_uuid(),'Otra','Aquí');
  perform prueba.servidor(); perform prueba.enviar(); select id into a from public.avisos where propietario_id=ana and tipo='accidente';
  delete from public.mascotas where propietario_id=ana; perform public.revisar_cadenas(); perform prueba.enviar();
  perform prueba.como(ana); perform public.estoy_bien(a); perform prueba.servidor(); s:=prueba.enviar();
  perform prueba.igual('cierre sin mascotas',trim(s),'estoy_bien:mar@prueba.test:neutro');

  -- Fallo de configuración del email: no hace esperar al siguiente y se recupera
  delete from public.avisos where propietario_id=ana; luna:=prueba.mascota(ana,'Nube'); delete from public.personas_confianza where propietario_id=ana;
  insert into public.personas_confianza(propietario_id,nombre,email,estado,aceptada_en,orden) values(ana,'Uno','uno@prueba.test','aceptada',now(),1),(ana,'Dos','dos@prueba.test','aceptada',now(),2);
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente',(select codigo from tarjeta_ana),gen_random_uuid(),'Otra','Aquí'); perform prueba.servidor();
  perform prueba.enviar('configuracion');
  perform prueba.cierto('se sabe que a Uno no le ha llegado',(prueba.paso('Uno')).sin_entrega_en is not null);
  perform public.revisar_cadenas(); perform prueba.cierto('se avisa a Dos sin esperar 15 minutos',(prueba.paso('Dos')).id is not null);
  perform prueba.igual('sigue en cola',(select t.estado||' '||t.motivo from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id where e.cadena_id=(prueba.paso('Uno')).id),'reintento configuracion');
  update public.entregas_aviso_v2 set siguiente_en=now();
  perform prueba.cierto('al arreglarse, le llega',prueba.enviar() like '%paso:uno@prueba.test %');
  perform prueba.como(luis); perform prueba.falla('el estado de los envíos es del panel','select * from public.admin_estado_envios_v2()','NO_AUTORIZADO');
end $$;
