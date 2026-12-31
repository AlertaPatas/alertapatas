-- La alerta dice qué tarjeta o llavero comprado se ha escaneado (SQL 96)
do $$ declare ana uuid; ben uuid; c text;
begin
  ana:=prueba.usuario('Ana','ana@prueba.test'); ben:=prueba.usuario('Ben','ben@prueba.test');
  select codigo_tarjeta into c from public.propietarios where id=ana;
  insert into public.codigos_fisicos(codigo,tipo,forma,activado_en,usuario_id) values('LLAVE001','tarjeta','llavero',now(),ana),('VIEJA001','tarjeta',null,now(),ben);
  perform prueba.como(ana); perform public.nombrar_pieza_v2('LLAVE001','Mochila');
  perform prueba.como(null); perform public.avisar_objeto_encontrado('llave001',gen_random_uuid(),'mochila',null,null,'600111222');
  perform prueba.servidor(); perform prueba.igual('objeto encontrado',(select pieza_forma||pieza_nombre from public.avisos),'llaveroMochila'); delete from public.avisos;
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente','LLAVE001',gen_random_uuid(),'Ayuda');
  perform prueba.servidor(); perform prueba.igual('emergencia',(select pieza_forma||pieza_nombre from public.avisos),'llaveroMochila');
  perform prueba.como(ana); perform public.nombrar_pieza_v2('LLAVE001','Coche');
  perform prueba.igual('la ve su dueña y no cambia después',(select pieza_nombre from public.avisos),'Mochila');
  perform prueba.servidor(); delete from public.avisos;
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente',c,gen_random_uuid(),'Ayuda');
  perform prueba.servidor(); perform prueba.cierto('impresa: no se sabe cuál',exists(select 1 from public.avisos where pieza_forma is null and pieza_nombre is null)); delete from public.avisos;
  perform prueba.como(null); perform public.registrar_aviso_v2('accidente','VIEJA001',gen_random_uuid(),'Ayuda');
  perform prueba.servidor(); perform prueba.cierto('las antiguas, igual que siempre',exists(select 1 from public.avisos where propietario_id=ben and pieza_forma is null));
end $$;
