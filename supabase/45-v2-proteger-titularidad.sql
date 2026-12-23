-- 45 · V2: permisos por columna, titularidad e invitaciones de copropiedad.
-- No modifica datos históricos, ni envíos ni la base de producción.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.entregas_aviso_v2') is null then raise exception 'Aplica primero 43 y 44'; end if;
end $$;

-- RLS controla las filas, los privilegios de columna controlan QUÉ puede cambiarse.
-- Permitir UUID de creación idempotente, no los códigos ni la titularidad.
revoke insert,update,delete,truncate,references,trigger on public.mascotas from public,anon,authenticated;
grant insert(id,nombre,especie,sexo,raza,fecha_nacimiento,senas,alergias,veterinario_nombre,veterinario_telefono,
  dieta,cuidados,medicacion,telefono_en_placa,microchip,visibilidad,campos_extra,fotos,placa)
  on public.mascotas to authenticated;
grant update(nombre,especie,sexo,raza,fecha_nacimiento,senas,alergias,veterinario_nombre,veterinario_telefono,
  dieta,cuidados,medicacion,telefono_en_placa,microchip,visibilidad,campos_extra,fotos,placa,
  modo_perdida,mensaje_perdida,busqueda_latitud,busqueda_longitud,avisar_comunidad)
  on public.mascotas to authenticated;
grant delete on public.mascotas to authenticated;
drop policy if exists "Borrar mis mascotas" on public.mascotas;
create policy "Borrar mis mascotas" on public.mascotas for delete to authenticated
  using(propietario_id=(select auth.uid()));

revoke insert,update,delete,truncate,references,trigger on public.propietarios from public,anon,authenticated;
grant update(nombre,telefono,espera_cadena_min,cartel_qr) on public.propietarios to authenticated;

-- Incluso una cuenta autorizada sobre la ficha no puede retitular ni retirar el acceso ajeno.
-- Las bajas quedan exclusivamente en RPC con comprobación y bloqueo de la mascota.
revoke insert,update,delete,truncate,references,trigger on public.mascota_propietarios from public,anon,authenticated;
revoke insert,update,delete,truncate,references,trigger on public.invitaciones_propietario from public,anon,authenticated;
grant insert(mascota_id,nombre) on public.invitaciones_propietario to authenticated;

create function public.soy_titular_mascota_v2(p_mascota uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.mascotas where id=p_mascota and propietario_id=(select auth.uid()));
$$;
revoke all on function public.soy_titular_mascota_v2(uuid) from public,anon,authenticated;
grant execute on function public.soy_titular_mascota_v2(uuid) to authenticated;

drop policy if exists "Invitaciones de mis mascotas" on public.invitaciones_propietario;
create policy "Ver invitaciones del titular" on public.invitaciones_propietario for select to authenticated
  using(public.soy_titular_mascota_v2(mascota_id));
create policy "Crear invitaciones del titular" on public.invitaciones_propietario for insert to authenticated
  with check(public.soy_titular_mascota_v2(mascota_id) and invitado_por=(select auth.uid()));

create or replace function public.ver_invitacion_propietario(p_codigo text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('invita',p.nombre,'nombre',i.nombre,'mascota',m.nombre,
    'especie',m.especie,'aceptada',i.aceptada_en is not null)
  from public.invitaciones_propietario i join public.mascotas m on m.id=i.mascota_id
    join public.propietarios p on p.id=i.invitado_por
  where i.codigo=p_codigo and i.creado_en>now()-interval '7 days'
    and m.propietario_id=i.invitado_por;
$$;

create or replace function public.aceptar_invitacion_propietario(p_codigo text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v public.invitaciones_propietario; objetivo uuid; titular uuid; yo uuid:=auth.uid();
begin
  if yo is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
    or not exists(select 1 from auth.users where id=yo and email_confirmed_at is not null)
    then raise exception 'HAY_QUE_ENTRAR'; end if;
  select mascota_id into objetivo from public.invitaciones_propietario where codigo=p_codigo;
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
  select propietario_id into titular from public.mascotas where id=objetivo for update;
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
  select * into v from public.invitaciones_propietario where codigo=p_codigo for update;
  if not found or v.mascota_id<>objetivo or v.invitado_por<>titular
    or v.creado_en<=now()-interval '7 days' then raise exception 'INVITACION_NO_VALIDA'; end if;
  if v.aceptada_en is not null then
    if v.usuario_id=yo and exists(select 1 from public.mascota_propietarios where mascota_id=objetivo and usuario_id=yo) then return objetivo; end if;
    raise exception 'INVITACION_NO_VALIDA';
  end if;
  if public.es_mi_mascota(objetivo::text) then raise exception 'YA_ES_TU_MASCOTA'; end if;
  insert into public.mascota_propietarios(mascota_id,usuario_id) values(objetivo,yo);
  update public.invitaciones_propietario set aceptada_en=now(),usuario_id=yo where codigo=p_codigo;
  return objetivo;
end $$;
revoke all on function public.aceptar_invitacion_propietario(text) from public,anon,authenticated;
grant execute on function public.aceptar_invitacion_propietario(text) to authenticated;

create function public.anular_invitacion_propietario_v2(p_mascota uuid,p_codigo text)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.mascotas where id=p_mascota and propietario_id=auth.uid() for update;
  if not found then raise exception 'NO_ES_TU_MASCOTA'; end if;
  delete from public.invitaciones_propietario where mascota_id=p_mascota and codigo=p_codigo and aceptada_en is null;
end $$;
revoke all on function public.anular_invitacion_propietario_v2(uuid,text) from public,anon,authenticated;
grant execute on function public.anular_invitacion_propietario_v2(uuid,text) to authenticated;

create function public.quitar_copropietario_v2(p_mascota uuid,p_usuario uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.mascotas where id=p_mascota and propietario_id=auth.uid() for update;
  if not found or p_usuario is null or p_usuario=auth.uid() then raise exception 'NO_ES_TU_MASCOTA'; end if;
  delete from public.mascota_propietarios where mascota_id=p_mascota and usuario_id=p_usuario;
  -- La limpieza de permisos delegados se hace selectivamente con el trigger de SQL40.
  delete from public.invitaciones_propietario where mascota_id=p_mascota and usuario_id=p_usuario;
end $$;
revoke all on function public.quitar_copropietario_v2(uuid,uuid) from public,anon,authenticated;
grant execute on function public.quitar_copropietario_v2(uuid,uuid) to authenticated;

-- Serializar las bajas con altas y revocaciones, sin eliminar la ficha compartida.
create or replace function public.dejar_mascota(p_mascota uuid)
returns void language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); titular uuid;
begin
  select propietario_id into titular from public.mascotas where id=p_mascota for update;
  if not found or yo is null or not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if titular=yo then
    if not public.pasar_mascota(p_mascota,yo) then raise exception 'ERES_EL_UNICO_PROPIETARIO'; end if;
  else
    delete from public.mascota_propietarios where mascota_id=p_mascota and usuario_id=yo;
  end if;
  delete from public.invitaciones_propietario where mascota_id=p_mascota and (invitado_por=yo or usuario_id=yo);
  delete from public.confianza_mascotas cm using public.personas_confianza pc
    where cm.persona_id=pc.id and pc.propietario_id=yo and cm.mascota_id=p_mascota;
end $$;

-- Impedir cambios directos de fechas internas y relaciones en tablas auxiliares.
-- Se conservan las columnas de identidad necesarias para upsert de preferencias propias.
revoke insert,update,delete,truncate,references,trigger on public.comunidad_zonas from public,anon,authenticated;
grant insert(id,nombre,latitud,longitud,radio_km),update(nombre,latitud,longitud,radio_km),delete on public.comunidad_zonas to authenticated;
revoke insert,update,delete,truncate,references,trigger on public.comunidad_miembros from public,anon,authenticated;
grant insert(usuario_id,activo,por_email,por_movil,max_al_dia),update(usuario_id,activo,por_email,por_movil,max_al_dia),delete on public.comunidad_miembros to authenticated;

commit;
