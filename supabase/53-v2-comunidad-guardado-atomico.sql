-- 53 · V2: guardar la pertenencia y todas las zonas en una transacción.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.rotar_qr_digital_v2(text,text,uuid)') is null then raise exception 'Aplica primero la migración 52'; end if;
end $$;

create function public.guardar_comunidad_v2(
  p_activo boolean, p_zonas jsonb, p_revision timestamptz,
  p_por_email boolean default null, p_por_movil boolean default null, p_max_al_dia integer default null)
returns void language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); anterior public.comunidad_miembros;
  email boolean; movil boolean; maximo integer; cantidad integer;
  deseadas jsonb; existentes jsonb; z record;
begin
  if yo is null or p_activo is null then raise exception 'COMUNIDAD_NO_DISPONIBLE'; end if;
  perform pg_advisory_xact_lock(hashtextextended('comunidad:'||yo::text,0));
  select * into anterior from public.comunidad_miembros where usuario_id=yo for update;
  email:=coalesce(p_por_email,anterior.por_email,true);
  movil:=coalesce(p_por_movil,anterior.por_movil,false);
  maximo:=coalesce(p_max_al_dia,anterior.max_al_dia,5);
  if maximo not between 1 and 10 or (p_activo and not(email or movil)) then raise exception 'COMUNIDAD_AJUSTES_NO_VALIDOS'; end if;
  if p_zonas is null then
    if p_activo then raise exception 'COMUNIDAD_ZONAS_NO_VALIDAS'; end if;
  else
    if jsonb_typeof(p_zonas)<>'array' then raise exception 'COMUNIDAD_ZONAS_NO_VALIDAS'; end if;
    cantidad:=jsonb_array_length(p_zonas);
    if cantidad>public.ajuste('comunidad_zonas_max',5) or (p_activo and cantidad=0)
      or (not p_activo and cantidad<>0) then raise exception 'COMUNIDAD_ZONAS_NO_VALIDAS'; end if;
    if exists(select 1 from jsonb_to_recordset(p_zonas) as x(id uuid,nombre text,latitud double precision,longitud double precision,radio_km integer)
      where id is null or nombre is null or char_length(nombre)>40
        or latitud is null or latitud not between -90 and 90 or longitud is null or longitud not between -180 and 180
        or radio_km is null or radio_km not between 1 and least(20,public.ajuste('comunidad_radio_max_km',20)))
      then raise exception 'COMUNIDAD_ZONAS_NO_VALIDAS'; end if;
    if (select count(distinct (x->>'id')::uuid) from jsonb_array_elements(p_zonas) x)<>cantidad
      then raise exception 'COMUNIDAD_ZONAS_NO_VALIDAS'; end if;
    if exists(select 1 from public.comunidad_zonas c
      join jsonb_to_recordset(p_zonas) as x(id uuid) on x.id=c.id where c.usuario_id<>yo)
      then raise exception 'COMUNIDAD_ZONAS_NO_VALIDAS'; end if;
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) into deseadas
      from jsonb_to_recordset(p_zonas) as x(id uuid,nombre text,latitud double precision,longitud double precision,radio_km integer);
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb) into existentes
      from (select id,nombre,latitud,longitud,radio_km from public.comunidad_zonas where usuario_id=yo) x;
  end if;
  -- Un reintento idéntico tras perder la respuesta no vuelve a insertar ni contar zonas.
  if anterior.usuario_id is not null and anterior.activo=p_activo and anterior.por_email=email
      and anterior.por_movil=movil and anterior.max_al_dia=maximo
      and (p_zonas is null or deseadas=existentes) then return; end if;
  if anterior.actualizado_en is distinct from p_revision then raise exception 'COMUNIDAD_CAMBIO'; end if;
  if anterior.usuario_id is null and not p_activo then return; end if;
  if p_zonas is not null then
    delete from public.comunidad_zonas c where c.usuario_id=yo
      and not exists(select 1 from jsonb_to_recordset(p_zonas) as x(id uuid) where x.id=c.id);
    for z in select * from jsonb_to_recordset(p_zonas) as x(id uuid,nombre text,latitud double precision,longitud double precision,radio_km integer)
    loop
      update public.comunidad_zonas set nombre=z.nombre,latitud=z.latitud,longitud=z.longitud,radio_km=z.radio_km
        where id=z.id and usuario_id=yo;
      if not found then
        insert into public.comunidad_zonas(id,usuario_id,nombre,latitud,longitud,radio_km)
          values(z.id,yo,z.nombre,z.latitud,z.longitud,z.radio_km);
      end if;
    end loop;
  end if;
  insert into public.comunidad_miembros(usuario_id,activo,por_email,por_movil,max_al_dia)
    values(yo,p_activo,email,movil,maximo)
    on conflict(usuario_id) do update set activo=excluded.activo,por_email=excluded.por_email,
      por_movil=excluded.por_movil,max_al_dia=excluded.max_al_dia;
end $$;
revoke all on function public.guardar_comunidad_v2(boolean,jsonb,timestamptz,boolean,boolean,integer) from public,anon,authenticated;
grant execute on function public.guardar_comunidad_v2(boolean,jsonb,timestamptz,boolean,boolean,integer) to authenticated;

-- Contar cambios efectivos de estado, no una segunda baja al eliminar una cuenta inactiva.
create function public.contar_estado_comunidad_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='INSERT' then
    if new.activo then perform public.apuntar('miembro_nuevo'); end if;
  elsif tg_op='DELETE' then
    if old.activo then perform public.apuntar('miembro_baja'); end if;
  elsif new.activo is distinct from old.activo then
    perform public.apuntar(case when new.activo then 'miembro_nuevo' else 'miembro_baja' end);
  end if;
  return null;
end $$;
revoke all on function public.contar_estado_comunidad_v2() from public,anon,authenticated;
drop trigger contar_miembros on public.comunidad_miembros;
create trigger contar_miembros after insert or delete or update of activo on public.comunidad_miembros
  for each row execute function public.contar_estado_comunidad_v2();
commit;
