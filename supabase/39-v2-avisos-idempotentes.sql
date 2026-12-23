-- 39 · V2: escritura idempotente para avisos públicos de mascota, tarjeta y casa.
-- No modifica el transporte ni habilita notificaciones externas. Solo V2, después de 38.
begin;
do $$
begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists (select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
end $$;

alter table public.avisos add column if not exists solicitud_publica uuid;
create unique index if not exists avisos_solicitud_publica_idx on public.avisos(solicitud_publica) where solicitud_publica is not null;
alter table public.avisos add constraint aviso_solicitud_publica_tipo check
  (solicitud_publica is null or (es_prueba and tipo in ('encontrada','accidente','casa')));

create function public.registrar_aviso_v2(
  p_tipo text,p_codigo text,p_solicitud uuid,p_mensaje text default null,
  p_lugar text default null,p_telefono text default null,
  p_latitud double precision default null,p_longitud double precision default null)
returns void language plpgsql security definer set search_path='' as $$
declare
  v_propietario uuid; v_mascota uuid; v_tipo text; v_anterior public.avisos;
  mensaje_limpio text := left(nullif(btrim(p_mensaje),''),1000);
  lugar_limpio text := left(nullif(btrim(p_lugar),''),200);
  telefono_limpio text := nullif(btrim(p_telefono),'');
  limite numeric;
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
  if (select count(*) from public.avisos where propietario_id=v_propietario and tipo=p_tipo
    and mascota_id is not distinct from v_mascota and creado_en>now()-interval '1 hour')>=limite
  then raise exception 'DEMASIADOS_AVISOS'; end if;
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,lugar,telefono,latitud,longitud,es_prueba,solicitud_publica)
  values(v_propietario,v_mascota,p_tipo,mensaje_limpio,lugar_limpio,telefono_limpio,p_latitud,p_longitud,true,p_solicitud);
end $$;
revoke all on function public.registrar_aviso_v2(text,text,uuid,text,text,text,double precision,double precision) from public,anon,authenticated;
grant execute on function public.registrar_aviso_v2(text,text,uuid,text,text,text,double precision,double precision) to anon,authenticated;
-- Un aviso QR de prueba no cuenta como el simulacro semanal iniciado por el propietario.
create or replace function public.probar_plan()
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  v_yo uuid := (select auth.uid());
  v_id uuid;
begin
  if v_yo is null then raise exception 'NO_HAS_ENTRADO'; end if;
  if (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) then raise exception 'CUENTA_PROVISIONAL'; end if;

  perform 1 from public.propietarios where id=v_yo for update;
  -- Una sola a la vez: ni con una emergencia de verdad abierta ni con otra prueba en marcha
  if exists (select 1 from public.avisos
             where propietario_id = v_yo and tipo = 'accidente' and terminado_en is null
               and creado_en > now() - interval '72 hours') then
    raise exception 'PRUEBA_YA_ABIERTA';
  end if;
  -- Como mucho una a la semana, para no cansar a los contactos
  if exists (select 1 from public.avisos
             where propietario_id = v_yo and tipo = 'accidente' and es_prueba and solicitud_publica is null
               and creado_en > now() - interval '7 days') then
    raise exception 'PRUEBA_RECIENTE';
  end if;
  if not exists (select 1 from public.personas_confianza pc
                 where pc.propietario_id = v_yo and pc.estado = 'aceptada'
                   and exists (select 1 from public.confianza_mascotas cm where cm.persona_id = pc.id)) then
    raise exception 'PRUEBA_SIN_CONTACTOS';
  end if;

  insert into public.avisos (propietario_id, tipo, es_prueba, mensaje)
  values (v_yo, 'accidente', true, 'Esto es una prueba del plan de emergencia. No ha pasado nada.')
  returning id into v_id;
  return v_id;   -- el aviso en cadena empieza solo (trigger al_crear_accidente_cadena, SQL 19)
end;
$$;
revoke execute on function public.probar_plan() from public, anon;
grant execute on function public.probar_plan() to authenticated;


create or replace function public.ver_alerta(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.avisos; c public.avisos_cadena; resultado jsonb;
begin
  select * into c from public.avisos_cadena where token = p_token;
  if not found then return null; end if;
  select * into v from public.avisos where id = c.aviso_id and creado_en > now() - interval '72 hours';
  if not found then return null; end if;
  resultado := public.ver_alerta_anterior_v2(p_token);
  if resultado is null then return null; end if;
  resultado := resultado || jsonb_build_object('origen_qr',v.solicitud_publica is not null);
  if not v.cobertura_individual then return resultado; end if;
  if not exists (select 1 from public.avisos_mascotas am where am.aviso_id=v.id
    and am.mascota_id=any(c.mascotas_ofrecidas) and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id)) then
    return null;
  end if;
  -- Mostrar solo las mascotas ofrecidas y aún autorizadas (o ya aceptadas por este mismo paso).
  return resultado || jsonb_build_object('cobertura_individual',true,'mascotas',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',m.id,'nombre',m.nombre,'especie',m.especie,'dieta',m.dieta,'medicacion',m.medicacion,
      'alergias',m.alergias,'cuidados',m.cuidados,'veterinario_nombre',m.veterinario_nombre,
      'veterinario_telefono',m.veterinario_telefono,'campos_extra',m.campos_extra,
      'aceptada',am.cubierta_por = c.id) order by m.nombre)
    from public.avisos_mascotas am join public.mascotas m on m.id = am.mascota_id
    where am.aviso_id = v.id and am.mascota_id = any(c.mascotas_ofrecidas)
      and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id)
      and ((c.respuesta is null and am.cubierta_por is null) or am.cubierta_por = c.id)
  ),'[]'::jsonb));
end $$;
revoke all on function public.ver_alerta(text) from public;
grant execute on function public.ver_alerta(text) to anon,authenticated;


commit;
