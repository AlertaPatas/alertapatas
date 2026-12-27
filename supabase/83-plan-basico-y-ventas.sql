-- 83: el plan básico se configura en el panel, y las ventas siguen un orden: fabricar, vender, enviar y activar.
--   · Un solo grupo de ajustes, «Prueba y kit», con cada límite del plan básico. Sustituye a los de la antigua cuota anual, que no hacían nada.
--   · SIGUE TODO APAGADO: mientras comercial_v2.activo sea falso, todas las cuentas tienen todo.
--   · Ya preparados para cuando se encienda: días de prueba, alcance de la alerta a la Comunidad y avisos que no corren prisa. El resto lleva «se_aplica = false».
--   · Un kit completo quita los límites de toda la cuenta que lo estrena; una placa suelta, solo los de su mascota.
--   · La clave de una caja vale desde que se vende: nadie se queda sin activar porque falte marcar el envío.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 82 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regclass('public.casas_v2') is null then raise exception 'Aplica primero los SQL 81 y 82'; end if;
end $$;

-- ============ Ajustes ============
delete from public.ajustes where clave in ('suscripcion_precio_anual','suscripcion_dias_prueba','plan_mascotas_max','plan_confianza_max','plan_alcance_busqueda_km','plan_alertas_por_email','plan_historial_dias','invitar_meses_premio');
update public.ajustes set valor_gratis=null where clave='comunidad_zonas_max';   -- la Comunidad es igual en los dos planes
insert into public.ajustes(clave,valor,valor_gratis,minimo,maximo,decimales,se_aplica,nombre,explicacion,grupo,orden) values
  ('prueba_dias',60,null,30,365,0,true,'Días de prueba con todo','Después, la cuenta pasa al plan básico si no tiene un kit.','Prueba y kit',1),
  ('basico_contactos',2,null,1,20,0,false,'Contactos de confianza activos','Los demás se guardan en pausa. Con el kit: sin límite.','Prueba y kit',2),
  ('basico_copropietarios',0,null,0,10,0,false,'Copropietarios por mascota','Con el kit: sin límite.','Prueba y kit',3),
  ('basico_simulacro_dias',90,null,7,365,0,false,'Días entre simulacros','También se puede al cambiar de contactos. Con el kit: cada 7 días.','Prueba y kit',4),
  ('basico_espera_min',15,null,5,120,0,false,'Minutos de espera entre contactos','Con el kit: lo elige cada persona.','Prueba y kit',5),
  ('basico_imagenes',1,null,0,9,0,false,'Imágenes adicionales por mascota','Con el kit: las que permita «Fotos por mascota».','Prueba y kit',6),
  ('basico_comunidad_km',5,null,1,20,0,true,'Alcance de la alerta a la Comunidad (km)','Hasta qué distancia de donde se perdió se avisa a los miembros. Con el kit: la zona entera de cada miembro.','Prueba y kit',7),
  ('basico_aviso_escaneo',0,null,0,1,0,false,'Aviso de cada escaneo','Si alguien escanea la placa sin pulsar nada. Con el kit: sí.','Prueba y kit',8),
  ('basico_no_urgentes',0,null,0,1,0,true,'Email y móvil para lo que no es urgente','Hoy, un objeto encontrado. Si no, se ve al entrar en la cuenta. Con el kit: sí.','Prueba y kit',9),
  ('basico_cuidador_temporal',0,null,0,1,0,false,'Cuidador temporal','Con el kit: sí.','Prueba y kit',10)
on conflict(clave) do update set minimo=excluded.minimo,maximo=excluded.maximo,se_aplica=excluded.se_aplica,nombre=excluded.nombre,explicacion=excluded.explicacion,grupo=excluded.grupo,orden=excluded.orden;

-- Los días se cambian en un solo sitio.
create or replace function public.guardar_dias_prueba_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin update public.comercial_v2 set dias_prueba=new.valor::integer; return null; end $$;
drop trigger if exists al_cambiar_dias_prueba_v2 on public.ajustes;
create trigger al_cambiar_dias_prueba_v2 after insert or update of valor on public.ajustes for each row when(new.clave='prueba_dias') execute function public.guardar_dias_prueba_v2();
update public.ajustes set valor=valor where clave='prueba_dias';

-- Sin premio por invitar hasta que haya otro que encaje con el kit.
do $$ declare f text; d text; begin
  foreach f in array array['public.revisar_premio_invitacion()','public.mis_invitaciones()'] loop
    d:=replace(pg_get_functiondef(f::regprocedure),'''invitar_meses_premio'', 1)','''invitar_meses_premio'', 0)'); execute d;
  end loop;
end $$;

-- ============ Cajas: kit o suelta, venta y envío ============
do $$ begin
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='cajas_v2' and column_name='enviada_en') then
    alter table public.cajas_v2 add column es_kit boolean not null default false, add column enviada_en timestamptz,
      add column usuario_id uuid references public.propietarios(id) on delete set null;   -- quien la estrena
    alter table public.cajas_v2 add constraint cajas_kit_completo check(not es_kit or (placas>=1 and carteles>=1 and tarjetas>=2));
    update public.cajas_v2 c set enviada_en=c.entregada_en,
      usuario_id=(select p.usuario_id from public.piezas_caja_v2 p where p.caja_id=c.id and p.usuario_id is not null order by p.usada_en,p.codigo limit 1);
  end if;
end $$;
create index if not exists cajas_usuario_idx on public.cajas_v2(usuario_id);
create or replace function public.apuntar_estreno_caja_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then   -- dejada como nueva: si era la única pieza, la caja vuelve a estar sin estrenar
    update public.cajas_v2 set usuario_id=null where id=old.caja_id and not exists(select 1 from public.piezas_caja_v2 where caja_id=old.caja_id); return null;
  end if;
  update public.cajas_v2 set usuario_id=new.usuario_id where id=new.caja_id and usuario_id is null; return null;
end $$;
drop trigger if exists al_estrenar_caja_v2 on public.piezas_caja_v2;
create trigger al_estrenar_caja_v2 after insert or delete or update of caja_id,usuario_id on public.piezas_caja_v2 for each row execute function public.apuntar_estreno_caja_v2();

-- Un kit cuenta mientras le quede una pieza activa: si se devuelve entero, deja de contar.
create or replace function public.tiene_kit_v2(p_usuario uuid,p_momento timestamptz default now()) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.cajas_v2 c join public.piezas_caja_v2 p on p.caja_id=c.id join public.codigos_fisicos f on f.codigo=p.codigo
    where c.usuario_id=p_usuario and c.es_kit and p.usada_en<=p_momento and (f.revocado_en is null or f.revocado_en>p_momento)); $$;
create or replace function public.derechos_v2(p_usuario uuid,p_tipo text,p_mascota uuid default null,p_momento timestamptz default now()) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('estado',e.estado,'completo',e.estado<>'basico','termina_en',case when e.estado='prueba' then e.fin end)
  from (select t.iniciada_en+make_interval(days=>c.dias_prueba) fin,case
      when not c.activo then 'sin_limites'
      when exists(select 1 from public.codigos_fisicos f where f.activado_en<=p_momento and (f.revocado_en is null or f.revocado_en>p_momento) and f.liberado_en is null
        and c.alcance->f.tipo ? p_tipo and case when f.tipo='placa' then f.mascota_id=p_mascota else f.usuario_id=p_usuario end) then 'fisico'
      when public.tiene_kit_v2(p_usuario,p_momento) then 'fisico'
      when p.creado_en<c.activo_desde and t.condiciones_aceptadas_en is null then 'anterior'
      when t.iniciada_en is null then 'sin_empezar'
      when p_momento<t.iniciada_en+make_interval(days=>c.dias_prueba) then 'prueba'
      when not c.hay_stock then 'prorroga'
      else 'basico' end estado
    from public.comercial_v2 c join public.propietarios p on p.id=p_usuario left join public.prueba_cuenta_v2 t on t.usuario_id=p.id) e; $$;

create or replace function public.recordatorios_pendientes_v2() returns table(usuario_id uuid,dia integer)
language sql stable security definer set search_path='' as $$
  select t.usuario_id,max(d.dia)::integer from public.comercial_v2 c join public.prueba_cuenta_v2 t on t.iniciada_en is not null
    cross join lateral (values(c.dias_prueba-30),(c.dias_prueba-7),(c.dias_prueba)) d(dia)
  where d.dia>0 and c.activo and c.recordatorios and c.hay_stock and now()>=t.iniciada_en+make_interval(days=>d.dia) and now()<t.iniciada_en+make_interval(days=>d.dia+7)
    and public.derechos_v2(t.usuario_id,'tarjeta')->>'estado' in ('prueba','basico')
    and not exists(select 1 from public.recordatorios_prueba_v2 r where r.usuario_id=t.usuario_id and r.dia>=d.dia)
    and not exists(select 1 from public.avisos a where a.propietario_id=t.usuario_id and a.tipo='accidente' and a.terminado_en is null and a.eliminada_en is null)
    and not exists(select 1 from public.mascotas m where m.propietario_id=t.usuario_id and m.modo_perdida)
  group by t.usuario_id; $$;
alter table public.recordatorios_prueba_v2 drop constraint if exists recordatorios_prueba_v2_dia_check;
alter table public.recordatorios_prueba_v2 add constraint recordatorios_prueba_v2_dia_check check(dia between 1 and 365);

CREATE OR REPLACE FUNCTION public.planificar_evento_v2(p_evento uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.eventos_aviso_v2; callado boolean;
begin
  select * into e from public.eventos_aviso_v2 where id=p_evento for update;
  if not found or e.planificado_en is not null then return; end if;
  -- Lo que no corre prisa, en básico, solo se ve al entrar en la cuenta (se cambia en el panel). Una emergencia, nunca.
  select exists(select 1 from public.avisos a where a.id=e.aviso_id and a.tipo='objeto_encontrado' and not (public.derechos_aviso_v2(a.id)->>'completo')::boolean)
    and public.ajuste('basico_no_urgentes',0)=0 into callado;
  insert into public.entregas_aviso_v2(evento_id,destinatario,usuario_id,persona_id,alcance,canal,suscripcion_id,clave)
  select e.id,d.destinatario,d.usuario_id,d.persona_id,d.alcance,'email',null,e.id||':'||d.destinatario||':email'
    from public.destinatarios_evento_v2(e.id) d where not callado
  union all
  select e.id,d.destinatario,d.usuario_id,d.persona_id,d.alcance,'push',s.id,e.id||':'||d.destinatario||':push:'||s.id
    from public.destinatarios_evento_v2(e.id) d join public.suscripciones_push s on s.usuario_id=d.usuario_id
    where not callado
  on conflict(clave) do nothing;
  -- Contacto sin email ni móvil con notificaciones: no hacer esperar a los siguientes.
  if e.tipo='paso' and not exists(select 1 from public.entregas_aviso_v2 t where t.evento_id=e.id) then
    update public.avisos_cadena set sin_entrega_en=now() where id=e.cadena_id and respuesta is null and sin_entrega_en is null;
  end if;
  update public.eventos_aviso_v2 set planificado_en=now() where id=e.id;
end $function$;

-- Como en el SQL 70, con el alcance del plan básico.
create or replace function public.preparar_alerta_comunidad(p_mascota_id uuid)
returns table (usuario_id uuid, por_email boolean, por_movil boolean, distancia_km real)
language plpgsql
security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  m public.mascotas;
  v_tope_dia int := public.ajuste('comunidad_alertas_dia_max', 10)::int;
  v_max_personas int := public.ajuste('comunidad_personas_por_busqueda', 1000)::int;
  v_km numeric;   -- alcance en el plan básico; vacío = sin tope propio
  v_emails int;   -- los que aún se pueden enviar para esta búsqueda
begin
  select * into m from public.mascotas where id = p_mascota_id;
  if not found or not m.modo_perdida or not m.avisar_comunidad
     or m.busqueda_latitud is null or m.perdida_desde is null or m.difusion_bloqueada_en is not null then
    return;
  end if;
  -- Pendiente de revisión o rechazada (SQL 70): no se avisa a nadie.
  if exists(select 1 from public.solicitudes_comunidad_v2 s
    where s.mascota_id=m.id and s.perdida_desde=m.perdida_desde and s.estado<>'aprobada') then
    return;
  end if;

  -- Alcance entero si tenía todo al empezar la búsqueda, aunque la prueba termine a mitad, o si lo tiene ahora.
  if not (public.derechos_v2(m.propietario_id,'placa',m.id,m.perdida_desde)->>'completo')::boolean
     and not (public.derechos_v2(m.propietario_id,'placa',m.id)->>'completo')::boolean then v_km := public.ajuste('basico_comunidad_km', 5); end if;

  v_emails := public.emails_libres_comunidad_v2(m.id, m.perdida_desde);

  return query
  with dentro as (   -- la zona más cercana de cada miembro que tiene la mascota dentro
    select z.usuario_id,
           min(public.distancia_km(z.latitud, z.longitud, m.busqueda_latitud, m.busqueda_longitud)) as km
    from public.comunidad_zonas z
    where public.distancia_km(z.latitud, z.longitud, m.busqueda_latitud, m.busqueda_longitud) <= least(z.radio_km, v_km)
    group by z.usuario_id
  ), cerca as (
    select d.usuario_id, d.km, c.por_email,
      c.por_movil and exists(select 1 from public.suscripciones_push s where s.usuario_id=d.usuario_id) as movil
    from dentro d
    join public.comunidad_miembros c on c.usuario_id = d.usuario_id
    where c.activo
      and not exists(select 1 from public.alertas_comunidad y
        where y.mascota_id=m.id and y.usuario_id=d.usuario_id and y.perdida_desde=m.perdida_desde)
      and d.usuario_id <> m.propietario_id
      and not exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=d.usuario_id)
      and not exists(select 1 from public.contactos_vigentes_mascota_v2(m.id) pc
        where pc.usuario_id=d.usuario_id or (pc.usuario_id is null and exists(
          select 1 from auth.users u where u.id=d.usuario_id and u.email_confirmed_at is not null
            and lower(btrim(u.email))=lower(btrim(pc.email)))))
      and (select count(*) from public.alertas_comunidad a
           where a.usuario_id = d.usuario_id and a.enviada_en > now() - interval '24 hours')
          < least(c.max_al_dia, v_tope_dia)
  ), elegidos as (
    select c.usuario_id, c.km, c.movil,
      row_number() over (partition by c.movil order by c.km, c.usuario_id) as orden
    from cerca c where c.movil or c.por_email
  ), nuevos as (
    insert into public.alertas_comunidad (mascota_id, usuario_id, perdida_desde, distancia_km, por_email)
    select m.id, c.usuario_id, m.perdida_desde, c.km::real, not c.movil
    from elegidos c
    where c.movil or c.orden <= v_emails
    order by c.km,c.usuario_id
    limit v_max_personas
    on conflict (mascota_id, usuario_id, perdida_desde) do nothing
    returning alertas_comunidad.usuario_id, alertas_comunidad.distancia_km, alertas_comunidad.por_email
  )
  select n.usuario_id, n.por_email, not n.por_email, n.distancia_km from nuevos n;
end;
$$;

create or replace function public.estado_caja_v2(c public.cajas_v2) returns text
language sql stable security definer set search_path='' as $$
  select case when c.anulada_en is not null then 'anulada' when c.entregada_en is null then 'preparada'
    when not exists(select 1 from public.piezas_caja_v2 where caja_id=c.id) then case when c.enviada_en is null then 'vendida' else 'entregada' end
    when public.huecos_caja_v2(c.id,'placa')+public.huecos_caja_v2(c.id,'tarjeta')+public.huecos_caja_v2(c.id,'cartel')>0 then 'empezada' else 'completa' end; $$;

-- Piezas fabricadas que no están activadas ni reservadas para una caja (vendida o preparada).
create or replace function public.piezas_libres_v2() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_object_agg(t,(select count(*) from public.codigos_fisicos f where f.tipo=t and f.activado_en is null and f.revocado_en is null)
    -(select coalesce(sum(greatest(public.huecos_caja_v2(c.id,t),0)),0) from public.cajas_v2 c where c.anulada_en is null))
  from unnest(array['placa','tarjeta','cartel']) t; $$;

-- Una venta (con pedido: su clave ya vale) o cajas para tener preparadas (sin pedido). La clave se ve una vez.
create or replace function public.admin_vender_v2(p_kit boolean,p_placas integer,p_tarjetas integer,p_carteles integer,p_pedido text default '',p_cuantas integer default 1) returns jsonb
language plpgsql security definer set search_path='' as $$
declare j jsonb; vendida boolean:=btrim(coalesce(p_pedido,''))<>'';
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_kit is null or (vendida and p_cuantas<>1) or (p_kit and (p_placas<1 or p_carteles<1 or p_tarjetas<2)) then raise exception 'DATOS_NO_VALIDOS'; end if;
  j:=public.admin_crear_cajas_v2(p_cuantas,p_placas,p_tarjetas,p_carteles,p_pedido,vendida);
  if p_kit then update public.cajas_v2 set es_kit=true where id in (select (x->>'id')::uuid from jsonb_array_elements(j) x); end if;
  return (select jsonb_agg(x||jsonb_build_object('es_kit',p_kit)) from jsonb_array_elements(j) x);
end $$;

create or replace function public.admin_cajas_v2(p_buscar text default '',p_estado text default 'todas',p_antes integer default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b text:=lower(btrim(coalesce(p_buscar,'')));
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return jsonb_build_object('stock',public.piezas_libres_v2(),'cifras',(select coalesce(jsonb_object_agg(e,n),'{}'::jsonb) from (select public.estado_caja_v2(c) e,count(*) n from public.cajas_v2 c group by 1) x),
    'cajas',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'numero',c.numero,'placas',c.placas,'tarjetas',c.tarjetas,'carteles',c.carteles,
      'referencia',c.referencia,'es_kit',c.es_kit,'enviada_en',c.enviada_en,'creada_en',c.creada_en,'entregada_en',c.entregada_en,'estado',public.estado_caja_v2(c),
      'piezas',(select coalesce(jsonb_agg(jsonb_build_object('codigo',f.codigo,'tipo',f.tipo,'activa',f.revocado_en is null,'cuenta',u.email) order by p.usada_en),'[]'::jsonb)
        from public.piezas_caja_v2 p join public.codigos_fisicos f on f.codigo=p.codigo left join auth.users u on u.id=p.usuario_id where p.caja_id=c.id)) order by c.numero desc)
    from (select k.* from public.cajas_v2 k where (p_antes is null or k.numero<p_antes) and (p_estado='todas' or public.estado_caja_v2(k)=p_estado)
      and (b='' or k.numero::text=ltrim(b,'#') or strpos(lower(k.referencia),b)>0 or k.huella=public.huella_clave_v2(b)
        or exists(select 1 from public.piezas_caja_v2 p left join auth.users u on u.id=p.usuario_id where p.caja_id=k.id and (lower(p.codigo)=b or strpos(lower(u.email),b)>0)))
      order by k.numero desc limit 30) c),'[]'::jsonb));
end $$;

-- vender (con su pedido: la clave empieza a valer), entregar (ya enviada), no_enviada, no_entregada (vuelve a estar sin vender), anular, recuperar,
-- clave (devuelve la nueva), pedido y retirar (anula la caja y desactiva todas sus piezas).
create or replace function public.admin_caja_v2(p_id uuid,p_accion text,p_texto text default '') returns text
language plpgsql security definer set search_path='' as $$
declare c public.cajas_v2; s text:='';
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  select * into c from public.cajas_v2 where id=p_id for update;
  if not found then raise exception 'DATOS_NO_VALIDOS'; end if;
  case p_accion
    when 'vender' then
      if btrim(coalesce(p_texto,''))='' then raise exception 'FALTA_PEDIDO'; end if;
      update public.cajas_v2 set entregada_en=coalesce(entregada_en,now()),referencia=left(btrim(p_texto),80) where id=p_id;
    when 'entregar' then update public.cajas_v2 set entregada_en=coalesce(entregada_en,now()),enviada_en=coalesce(enviada_en,now()) where id=p_id;
    when 'no_enviada' then update public.cajas_v2 set enviada_en=null where id=p_id;
    when 'no_entregada' then
      if exists(select 1 from public.piezas_caja_v2 where caja_id=p_id) then raise exception 'CAJA_EN_USO'; end if;
      update public.cajas_v2 set entregada_en=null,enviada_en=null,referencia='' where id=p_id;
    when 'anular' then update public.cajas_v2 set anulada_en=coalesce(anulada_en,now()) where id=p_id;
    when 'recuperar' then update public.cajas_v2 set anulada_en=null where id=p_id;
    when 'clave' then s:=public.clave_nueva_v2(); update public.cajas_v2 set huella=public.huella_clave_v2(s) where id=p_id;
    when 'pedido' then update public.cajas_v2 set referencia=left(btrim(coalesce(p_texto,'')),80) where id=p_id;
    when 'retirar' then
      update public.cajas_v2 set anulada_en=coalesce(anulada_en,now()) where id=p_id;
      update public.codigos_fisicos f set revocado_en=now(),liberado_en=null from public.piezas_caja_v2 p where p.caja_id=p_id and f.codigo=p.codigo and f.revocado_en is null;
    else raise exception 'DATOS_NO_VALIDOS';
  end case;
  return s;
end $$;

-- ============ Fabricar kits: los tres lotes de una vez ============
-- Repetir con el mismo identificador devuelve los mismos códigos.
create or replace function public.admin_generar_tanda_v2(p_id uuid,p_kits integer,p_nombre text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare salida jsonb:='[]'::jsonb; t text;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_id is null or p_kits is null or p_kits not between 1 and 200 then raise exception 'DATOS_NO_VALIDOS'; end if;
  foreach t in array array['placa','cartel','tarjeta'] loop
    salida:=salida||jsonb_build_array(public.admin_generar_lote_v2(md5(p_id::text||':'||t)::uuid,t,case t when 'tarjeta' then 2 else 1 end*p_kits,p_nombre));
  end loop;
  return salida;
end $$;

revoke all on function public.guardar_dias_prueba_v2(),public.apuntar_estreno_caja_v2(),public.tiene_kit_v2(uuid,timestamptz),public.piezas_libres_v2(),
  public.admin_vender_v2(boolean,integer,integer,integer,text,integer),public.admin_generar_tanda_v2(uuid,integer,text) from public,anon,authenticated;
grant execute on function public.admin_vender_v2(boolean,integer,integer,integer,text,integer),public.admin_generar_tanda_v2(uuid,integer,text) to authenticated;   -- lo comprueban dentro
commit;

-- Para comprobar que sigue apagado: select activo,dias_prueba from public.comercial_v2;   -- f, 60
-- Para volver atrás: repetir los SQL 70, 77 y 78. Las columnas nuevas pueden quedarse.
