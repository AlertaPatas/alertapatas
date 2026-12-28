-- Finalizar una búsqueda y avisar de que ha terminado van juntos (SQL 85)
create function prueba.de_luna(m uuid) returns text language sql security definer as $$ select coalesce(string_agg(tipo,',' order by creado_en,tipo desc),'') from public.avisos where mascota_id=m $$;
do $$ declare ana uuid; ben uuid; eva uuid; m uuid; d timestamptz; vieja timestamptz; begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test'); eva:=prueba.usuario('Eva','eva@prueba.test');
  m:=prueba.mascota(ana,'Luna'); insert into public.mascota_propietarios(mascota_id,usuario_id) values(m,ben);
  perform prueba.como(ana); update public.mascotas set modo_perdida=true where id=m;
  -- Así lo hace la web 2.9: si se corta entre las dos peticiones, nadie se entera
  perform prueba.servidor(); update public.avisos set creado_en=now()-interval '1 hour' where mascota_id=m;
  perform prueba.como(ana); update public.mascotas set modo_perdida=false where id=m;
  perform prueba.igual('a medias: solo consta que se perdió',prueba.de_luna(m),'perdida');
  perform prueba.igual('se puede completar después',public.finalizar_busqueda_v2(m,true),'finalizada');
  perform prueba.igual('y entonces se avisa',prueba.de_luna(m),'perdida,en_casa');
  perform prueba.igual('repetirlo no avisa otra vez',public.finalizar_busqueda_v2(m,true)||' '||prueba.de_luna(m),'ya_estaba perdida,en_casa');
  -- De una vez
  perform prueba.servidor(); delete from public.avisos where mascota_id=m; update public.mascotas set perdida_desde=null where id=m;
  perform prueba.como(ana); update public.mascotas set modo_perdida=true where id=m;
  perform prueba.servidor(); update public.avisos set creado_en=now()-interval '1 hour' where mascota_id=m;
  update public.mascotas set perdida_desde=now()-interval '1 hour' where id=m returning perdida_desde into d; vieja:=d-interval '1 day';
  perform prueba.como(eva);
  perform prueba.falla('otra persona no puede',format('select public.finalizar_busqueda_v2(%L,true)',m),'NO_ES_TU_MASCOTA');
  perform prueba.como(ben);
  perform prueba.igual('una pantalla antigua no finaliza la búsqueda nueva',public.finalizar_busqueda_v2(m,true,vieja),'otra');
  perform prueba.cierto('sigue en marcha',(select modo_perdida from public.mascotas where id=m));
  perform prueba.igual('ni se avisa de nada',prueba.de_luna(m),'perdida');
  perform prueba.igual('quien la comparte sí puede',public.finalizar_busqueda_v2(m,false,d),'finalizada');
  perform prueba.cierto('ya no se busca',(select not modo_perdida from public.mascotas where id=m));
  perform prueba.igual('sin decir que está en casa',prueba.de_luna(m),'perdida,busqueda_quitada');
  perform prueba.como(ana);
  perform prueba.igual('la otra persona llega después',public.finalizar_busqueda_v2(m,true,d)||' '||prueba.de_luna(m),'ya_estaba perdida,busqueda_quitada');
  perform prueba.como(null);
  perform prueba.falla('sin sesión, no',format('select public.finalizar_busqueda_v2(%L,true)',m),'permission denied');
  perform prueba.servidor();
end $$;
