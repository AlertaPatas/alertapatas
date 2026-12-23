-- 50 · V2: una emergencia QR abierta por titular, con aportaciones separadas.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.guardar_cambios_mascota_v2(uuid,jsonb,jsonb)') is null then raise exception 'Aplica primero la migración 49'; end if;
end $$;

create table public.aportaciones_emergencia_v2(
  solicitud uuid primary key,
  aviso_id uuid not null references public.avisos(id) on delete cascade,
  creado_en timestamptz not null default now(),
  mensaje text, lugar text, telefono text, latitud double precision, longitud double precision
);
create index aportaciones_emergencia_aviso_idx on public.aportaciones_emergencia_v2(aviso_id,creado_en);
alter table public.aportaciones_emergencia_v2 enable row level security;
revoke all on public.aportaciones_emergencia_v2 from public,anon,authenticated;
grant select on public.aportaciones_emergencia_v2 to authenticated;
create policy "Aportaciones del titular del aviso" on public.aportaciones_emergencia_v2 for select to authenticated
  using(exists(select 1 from public.avisos a where a.id=aviso_id and a.propietario_id=(select auth.uid())));

do $$ begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    alter publication supabase_realtime add table public.aportaciones_emergencia_v2;
  end if;
end $$;

create or replace function public.registrar_aviso_v2(
  p_tipo text,p_codigo text,p_solicitud uuid,p_mensaje text default null,
  p_lugar text default null,p_telefono text default null,
  p_latitud double precision default null,p_longitud double precision default null)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_propietario uuid; v_mascota uuid; v_tipo text; v_anterior public.avisos;
  mensaje_limpio text := left(nullif(btrim(p_mensaje),''),1000);
  lugar_limpio text := left(nullif(btrim(p_lugar),''),200);
  telefono_limpio text := nullif(btrim(p_telefono),'');
  limite numeric; v_aporte public.aportaciones_emergencia_v2; v_incidente uuid;
begin
  if p_solicitud is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  if p_codigo is null or p_codigo !~ '^[A-Za-z0-9]{1,16}$' then raise exception 'CODIGO_NO_VALIDO'; end if;
  v_tipo := case p_tipo when 'encontrada' then 'placa' when 'accidente' then 'tarjeta' when 'casa' then 'cartel' end;
  if v_tipo is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  -- Bloquear la pieza, si existe, hasta fin de transacción; revocación y nuevas escrituras se serializan.
  perform 1 from public.codigos_fisicos where codigo=upper(p_codigo) for share;
  if telefono_limpio is not null and (char_length(telefono_limpio)>30 or telefono_limpio !~ '^[+0-9 ()-]+$'
    or char_length(regexp_replace(telefono_limpio,'[^0-9]','','g')) not between 9 and 15) then raise exception 'TELEFONO_NO_VALIDO'; end if;
  if (p_latitud is null) <> (p_longitud is null) or (p_latitud is not null and
     (not (p_latitud between -90 and 90) or not(p_longitud between -180 and 180))) then raise exception 'UBICACION_NO_VALIDA'; end if;
  if v_tipo='placa' then
    select m.id,m.propietario_id into v_mascota,v_propietario from public.mascotas m
      where m.codigo_placa=public.codigo_real(p_codigo,'placa') for share;
    if v_mascota is null then raise exception 'PLACA_NO_VALIDA'; end if;
    if mensaje_limpio is null and telefono_limpio is null and p_latitud is null then raise exception 'AVISO_SIN_DATOS'; end if;
    limite:=public.ajuste('placa_avisos_hora_max',10);
  else
    select p.id into v_propietario from public.propietarios p where
      (v_tipo='tarjeta' and p.codigo_tarjeta=public.codigo_real(p_codigo,'tarjeta'))
      or (v_tipo='cartel' and p.codigo_cartel=public.codigo_real(p_codigo,'cartel') and p.cartel_qr<>'ninguno');
    if v_propietario is null then
      if v_tipo='tarjeta' then raise exception 'TARJETA_NO_VALIDA'; else raise exception 'CARTEL_NO_VALIDO'; end if;
    end if;
    limite:=public.ajuste('tarjeta_avisos_hora_max',5);
  end if;
  -- Un UUID de solicitud serializa reintentos incluso si se intenta reutilizar con otro destino.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_solicitud::text,0));
  perform 1 from public.propietarios where id=v_propietario for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  if v_tipo='tarjeta' and not exists(select 1 from public.propietarios where id=v_propietario and codigo_tarjeta=public.codigo_real(p_codigo,'tarjeta')) then raise exception 'TARJETA_NO_VALIDA'; end if;
  select * into v_aporte from public.aportaciones_emergencia_v2 where solicitud=p_solicitud;
  if found then
    if p_tipo='accidente' and exists(select 1 from public.avisos where id=v_aporte.aviso_id and propietario_id=v_propietario)
      and v_aporte.mensaje is not distinct from mensaje_limpio and v_aporte.lugar is not distinct from lugar_limpio
      and v_aporte.telefono is not distinct from telefono_limpio and v_aporte.latitud is not distinct from p_latitud
      and v_aporte.longitud is not distinct from p_longitud then return; end if;
    raise exception 'SOLICITUD_YA_REGISTRADA';
  end if;
  if v_tipo='cartel' and not exists(select 1 from public.propietarios where id=v_propietario and cartel_qr<>'ninguno' and codigo_cartel=public.codigo_real(p_codigo,'cartel')) then raise exception 'CARTEL_NO_VALIDO'; end if;
  select * into v_anterior from public.avisos where solicitud_publica=p_solicitud;
  if found then
    if v_anterior.propietario_id=v_propietario and v_anterior.mascota_id is not distinct from v_mascota
      and v_anterior.tipo=p_tipo and v_anterior.mensaje is not distinct from mensaje_limpio
      and v_anterior.lugar is not distinct from lugar_limpio and v_anterior.telefono is not distinct from telefono_limpio
      and v_anterior.latitud is not distinct from p_latitud and v_anterior.longitud is not distinct from p_longitud
    then return; end if;
    raise exception 'SOLICITUD_YA_REGISTRADA';
  end if;
  -- Un segundo escaneo de la tarjeta no reinicia la cadena. Se conserva cada
  -- declaración por separado, con su fecha, sin corregir ni sobrescribir la anterior.
  -- No mezclar con un simulacro iniciado voluntariamente desde la cuenta.
  if p_tipo='accidente' then
    select id into v_incidente from public.avisos
      where propietario_id=v_propietario and tipo='accidente' and solicitud_publica is not null
        and terminado_en is null and creado_en>now()-interval '72 hours'
      order by creado_en desc,id desc limit 1 for update;
    if found then
      -- Límite defensivo de almacenamiento por incidente; nunca bloquea el
      -- inicio de otro incidente tras el cierre o la caducidad de esta ventana.
      if (select count(*) from public.aportaciones_emergencia_v2 where aviso_id=v_incidente)>=100
        then raise exception 'LIMITE_APORTACIONES'; end if;
      insert into public.aportaciones_emergencia_v2(solicitud,aviso_id,mensaje,lugar,telefono,latitud,longitud)
        values(p_solicitud,v_incidente,mensaje_limpio,lugar_limpio,telefono_limpio,p_latitud,p_longitud);
      return;
    end if;
  end if;
  if p_tipo<>'accidente' and (select count(*) from public.avisos where propietario_id=v_propietario and tipo=p_tipo
    and mascota_id is not distinct from v_mascota and creado_en>now()-interval '1 hour')>=limite
  then raise exception 'DEMASIADOS_AVISOS'; end if;
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,lugar,telefono,latitud,longitud,es_prueba,solicitud_publica)
  values(v_propietario,v_mascota,p_tipo,mensaje_limpio,lugar_limpio,telefono_limpio,p_latitud,p_longitud,true,p_solicitud);
end $$;
revoke all on function public.registrar_aviso_v2(text,text,uuid,text,text,text,double precision,double precision) from public,anon,authenticated;
grant execute on function public.registrar_aviso_v2(text,text,uuid,text,text,text,double precision,double precision) to anon,authenticated;

alter function public.ver_alerta(text) rename to ver_alerta_sin_aportaciones_v2;
revoke all on function public.ver_alerta_sin_aportaciones_v2(text) from public,anon,authenticated;
create function public.ver_alerta(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare resultado jsonb; objetivo uuid;
begin
  resultado:=public.ver_alerta_sin_aportaciones_v2(p_token);
  if resultado is null then return null; end if;
  if resultado->>'terminado_en' is not null or resultado->>'respuesta'='no_puedo'
    or coalesce((resultado->>'solicitud_sustituida')::boolean,false) then
    return resultado;
  end if;
  -- Comprobar el tipo antes de calcular la longitud (también si falta el campo).
  if jsonb_typeof(resultado->'mascotas') is distinct from 'array' then return resultado; end if;
  if jsonb_array_length(resultado->'mascotas')=0 then return resultado; end if;
  select aviso_id into objetivo from public.avisos_cadena where token=p_token;
  return resultado||jsonb_build_object('aportaciones',coalesce((
    select jsonb_agg(jsonb_build_object('creado_en',x.creado_en,'mensaje',x.mensaje,
      'lugar',x.lugar,'telefono',x.telefono,'latitud',x.latitud,'longitud',x.longitud)
      order by x.creado_en,x.solicitud)
    from public.aportaciones_emergencia_v2 x where x.aviso_id=objetivo
  ),'[]'::jsonb));
end $$;
revoke all on function public.ver_alerta(text) from public,anon,authenticated;
grant execute on function public.ver_alerta(text) to anon,authenticated;
commit;
