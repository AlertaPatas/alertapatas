-- Un cartel por casa: nombre, mascotas y QR propios, y la alerta dice cuál es (SQL 81)
do $$ declare ana uuid; ben uuid; lua uuid; milo uuid; ajena uuid; c1 text; c2 text; c3 text; pueblo uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); v jsonb;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test');
  lua:=prueba.mascota(ana,'Lua'); milo:=prueba.mascota(ana,'Milo','gato'); ajena:=prueba.mascota(ben,'Rex');
  select codigo_cartel into c1 from public.propietarios where id=ana;
  insert into public.codigos_fisicos(codigo,tipo,activado_en,usuario_id) values('FISICO01','cartel',now(),ana),('FISICO02','cartel',now(),ben);

  -- Con una sola casa, todo sigue igual
  perform prueba.como(null); perform public.registrar_aviso_v2('casa',c1,gen_random_uuid(),'Humo');
  perform prueba.servidor(); perform prueba.igual('una casa: la alerta no lleva nombre',(select casa_nombre from public.avisos),null);
  delete from public.avisos;

  perform prueba.como(ana);
  perform prueba.falla('hay que poner nombre a la primera',format('select public.anadir_casa_v2(%L,%L,array[%L]::uuid[])',pueblo,'Pueblo',lua),'CASA_SIN_NOMBRE');
  perform prueba.falla('nombres distintos',format('select public.anadir_casa_v2(%L,%L,array[%L]::uuid[],%L)',pueblo,'Casa',lua,' casa '),'CASA_REPETIDA');
  perform prueba.falla('solo mascotas propias',format('select public.anadir_casa_v2(%L,%L,array[%L]::uuid[],%L)',pueblo,'Pueblo',ajena,'Madrid'),'CASA_SIN_MASCOTAS');
  perform public.anadir_casa_v2(pueblo,' Pueblo ',array[lua,ajena],'Madrid'); perform public.anadir_casa_v2(pueblo,'Pueblo',array[lua],'Madrid');
  perform prueba.igual('repetir no crea dos',(select count(*)||nombre||cardinality(mascotas) from public.casas_v2 group by nombre,mascotas),'1Pueblo1');
  select codigo into c2 from public.casas_v2; perform prueba.cierto('QR distinto',c2<>c1);
  perform prueba.falla('el código no se cambia a mano','update public.casas_v2 set codigo=nombre','permission denied');
  perform prueba.falla('ni se crean casas por fuera',format('insert into public.casas_v2(propietario_id,nombre,mascotas,codigo) values(%L,%L,array[%L]::uuid[],%L)',ana,'X',lua,'X'),'permission denied');

  -- Cada QR enseña lo suyo y nunca el nombre de la casa
  update public.propietarios set cartel_qr='cuidados',cartel_mascotas=array[milo] where id=ana;
  perform prueba.como(null);
  perform prueba.igual('primera casa',public.ver_cartel(c1)->'mascotas'->0->>'nombre','Milo');
  v:=public.ver_cartel(c2); perform prueba.igual('la otra',(v->'mascotas'->0->>'nombre')||jsonb_array_length(v->'mascotas'),'Lua1');
  perform prueba.cierto('sin nombres de casas',v::text !~ 'Pueblo|Madrid');
  perform prueba.falla('sin sesión no se ven las casas','select * from public.casas_v2','permission denied');
  perform prueba.falla('ni a quién lleva un QR',format('select * from public.cartel_destino_v2(%L)',c2),'permission denied');

  perform public.registrar_aviso_v2('casa',c2,s,'Humo'); perform public.registrar_aviso_v2('casa',c2,s,'Humo');
  perform prueba.falla('la misma solicitud no vale para otra casa',format('select public.registrar_aviso_v2(%L,%L,%L,%L)','casa',c1,s,'Humo'),'SOLICITUD_YA_REGISTRADA');
  perform public.registrar_aviso_v2('casa',c1,gen_random_uuid(),'Gas');
  perform prueba.como(ana); perform prueba.igual('cada alerta, su casa',(select string_agg(casa_nombre,',' order by casa_nombre) from public.avisos),'Madrid,Pueblo');
  perform prueba.como(null);
  for i in 1..4 loop perform public.registrar_aviso_v2('casa',c2,gen_random_uuid(),'x'); end loop;
  perform prueba.falla('límite por cartel',format('select public.registrar_aviso_v2(%L,%L,gen_random_uuid(),%L)','casa',c2,'x'),'DEMASIADOS_AVISOS');
  perform public.registrar_aviso_v2('casa',c1,gen_random_uuid(),'el otro sigue avisando');

  -- Cartel físico
  perform prueba.como(ben);
  perform prueba.falla('una casa ajena no vale',format('select public.asignar_cartel_casa_v2(%L,%L)','FISICO02',pueblo),'CASA_NO_VALIDA');
  perform prueba.falla('ni un cartel ajeno',format('select public.asignar_cartel_casa_v2(%L,null)','FISICO01'),'CODIGO_NO_VALIDO');
  perform prueba.igual('no ve casas ajenas',(select count(*)::text from public.casas_v2),'0');
  update public.casas_v2 set nombre='Robada'; perform public.eliminar_casa_v2(pueblo);
  perform prueba.falla('ni les cambia el QR',format('select public.rotar_qr_casa_v2(%L,%L)',pueblo,c2),'QR_NO_DISPONIBLE');
  perform prueba.como(ana); perform prueba.igual('sigue intacta',(select nombre from public.casas_v2),'Pueblo');
  perform prueba.igual('sin asignar, es de la primera',public.ver_cartel('FISICO01')->'mascotas'->0->>'nombre','Milo');
  perform public.asignar_cartel_casa_v2('FISICO01',pueblo);
  perform prueba.igual('asignado, de la otra',public.ver_cartel('fisico01')->'mascotas'->0->>'nombre','Lua');
  perform prueba.falla('con cartel activo no se elimina',format('select public.eliminar_casa_v2(%L)',pueblo),'CASA_CON_CARTEL');

  -- QR nuevo: el impreso anterior deja de valer y el físico sigue
  c3:=public.rotar_qr_casa_v2(pueblo,c2); perform prueba.igual('repetir devuelve el mismo',public.rotar_qr_casa_v2(pueblo,c2),c3);
  perform prueba.igual('el anterior no abre nada',public.ver_cartel(c2)::text,null);
  perform prueba.cierto('el nuevo y el físico sí',public.ver_cartel(c3) is not null and public.ver_cartel('FISICO01') is not null);

  -- Cambiar de dueño suelta la casa
  perform prueba.servidor(); update public.codigos_fisicos set usuario_id=ben where codigo='FISICO01';
  perform prueba.igual('no arrastra la casa',(select casa_id::text from public.codigos_fisicos where codigo='FISICO01'),null);
  perform prueba.como(ana); perform public.eliminar_casa_v2(pueblo);
  perform prueba.igual('eliminada, su QR no abre nada',public.ver_cartel(c3)::text,null);
  perform prueba.cierto('las alertas conservan el nombre',exists(select 1 from public.avisos where casa_nombre='Pueblo' and casa_id is null));
  update public.propietarios set cartel_qr='ninguno' where id=ana;
  perform public.anadir_casa_v2(pueblo,'Playa',array[lua]); select codigo into c2 from public.casas_v2;
  perform prueba.falla('sin QR, tampoco avisa la otra casa',format('select public.registrar_aviso_v2(%L,%L,gen_random_uuid(),%L)','casa',c2,'x'),'CARTEL_NO_VALIDO');
  for i in 1..3 loop perform public.anadir_casa_v2(gen_random_uuid(),'Casa '||i,array[lua]); end loop;
  perform prueba.falla('cinco en total',format('select public.anadir_casa_v2(gen_random_uuid(),%L,array[%L]::uuid[])','Una más',lua),'DEMASIADAS_CASAS');
  perform prueba.servidor(); delete from public.propietarios where id=ana;
  perform prueba.igual('al eliminar la cuenta no queda nada',(select count(*)::text from public.casas_v2),'0');
end $$;
