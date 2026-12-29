-- Quien aceptó ser contacto solo con su email deja de serlo desde el enlace de sus emails (SQL 93)
do $$ declare ana uuid; ben uuid; luna uuid; rayo uuid; nube uuid; p uuid:=gen_random_uuid(); q uuid:=gen_random_uuid(); z uuid:=gen_random_uuid(); c text; cb text; cz text; r record; j jsonb; con int:=0; sin int:=0;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test');
  luna:=prueba.mascota(ana,'Luna','gato'); rayo:=prueba.mascota(ana,'Rayo');
  perform prueba.como(ana);
  select x->>'codigo' into c from public.crear_contacto_v2(p,'Pau',null,'pau@prueba.test',null,array[luna,rayo]) x;
  select x->>'codigo' into cb from public.crear_contacto_v2(q,'Ben',null,null,null,array[luna]) x;
  select x->>'codigo' into cz from public.crear_contacto_v2(z,'Zoe',null,'zoe@prueba.test',null,array[luna]) x;
  perform prueba.como(null);
  perform prueba.falla('sin aceptar todavía, no',format('select public.dejar_de_ser_contacto_v2(%L)',c),'INVITACION_NO_VALIDA');
  perform public.aceptar_invitacion_sin_cuenta(c,'pau@prueba.test');
  perform prueba.como(ben); perform public.aceptar_invitacion(cb);
  perform prueba.falla('con cuenta se hace desde la cuenta',format('select public.dejar_de_ser_contacto_v2(%L)',cb),'CONTACTO_CON_CUENTA');
  perform prueba.como(ana);
  perform prueba.falla('no lo puede hacer quien invita',format('select public.dejar_de_ser_contacto_v2(%L)',c),'INVITACION_PROPIA');
  nube:=prueba.mascota(ana,'Nube'); perform public.pedir_consentimiento_v2(p,nube); perform public.pedir_consentimiento_v2(q,nube);

  -- El enlace va en los emails de quien no tiene cuenta, y solo en esos
  perform prueba.servidor(); update public.correos_cuenta_v2 set siguiente_en=now() where estado='pendiente';
  for j in select x from jsonb_array_elements(public.reservar_correos_cuenta_v2(10,true)) x loop
    perform prueba.igual('solicitud a '||(j->>'email'),j->>'baja',case when j->>'email'='pau@prueba.test' then c end); con:=con+1; end loop;
  perform prueba.igual('las dos solicitudes',con::text,'2'); con:=0;
  insert into public.avisos(propietario_id,tipo) values(ana,'accidente');
  perform public.planificar_pendientes_v2(50); perform public.revisar_cadenas(); perform public.planificar_pendientes_v2(50);
  for r in select * from public.reservar_entregas_v2(20) loop
    j:=public.contexto_envio_v2(r.id,r.lease_id);
    if j->>'email'='pau@prueba.test' then con:=con+1; perform prueba.igual('alerta a Pau, con enlace',j->>'baja',c);
    elsif j is not null then sin:=sin+1; perform prueba.igual('a los demás, sin enlace',j->>'baja',null); end if; end loop;
  perform prueba.cierto('Pau recibe la alerta',con>0);

  -- Lo deja con la emergencia abierta
  perform prueba.como(null);
  perform prueba.igual('un código inventado no cambia nada',public.dejar_de_ser_contacto_v2('x'),'ya_estaba');
  perform prueba.igual('lo deja',public.dejar_de_ser_contacto_v2(c),'hecho');
  perform prueba.igual('repetirlo no falla',public.dejar_de_ser_contacto_v2(c),'ya_estaba');
  perform prueba.igual('la invitación ya no existe',(select count(*)::text from public.ver_invitacion(c)),'0');
  perform prueba.servidor();
  perform prueba.igual('ya no es contacto',(select count(*)::text from public.personas_confianza where id=p),'0');
  perform prueba.igual('Ben y Zoe siguen',(select count(*)::text from public.personas_confianza where propietario_id=ana),'2');
  perform prueba.igual('Ana recibe una sola alerta, con las tres',(select string_agg(mensaje||': '||lugar,' / ') from public.avisos where tipo='confianza_baja'),'Pau: Luna, Nube, Rayo');
  perform prueba.igual('y queda anotado',(select count(*)::text from public.confianza_historial_v2 where persona_id=p and accion='renuncia'),'3');
  -- Si Ana vuelve a invitar, tiene que confirmarlo desde su email
  perform prueba.como(ana);
  select x->>'codigo' into c from public.crear_contacto_v2(gen_random_uuid(),'Pau',null,'pau@prueba.test',null,array[luna]) x;
  perform prueba.como(null); perform prueba.igual('una invitación nueva pide confirmar',public.aceptar_invitacion_sin_cuenta(c,'pau@prueba.test'),'confirmar');
end $$;
