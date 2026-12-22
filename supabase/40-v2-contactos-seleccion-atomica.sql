-- 40 · V2: alta de contacto y selección exacta de mascotas en una sola transacción.
-- Sólo proyecto V2 después de 35–39. No cambia el comportamiento de clientes V2.2.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists (select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
end $$;

create function public.crear_contacto_v2(
  p_solicitud uuid, p_nombre text, p_relacion text, p_email text,
  p_telefono text, p_mascotas uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  yo uuid := auth.uid();
  nombre_limpio text := nullif(btrim(p_nombre),'');
  relacion_limpia text := nullif(btrim(p_relacion),'');
  email_limpio text := nullif(btrim(p_email),'');
  telefono_limpio text := nullif(btrim(p_telefono),'');
  elegidas uuid[];
  actuales uuid[];
  contacto public.personas_confianza;
  animal uuid;
begin
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  if p_solicitud is null or p_mascotas is null or array_position(p_mascotas,null) is not null
     or cardinality(p_mascotas)>100 then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  if nombre_limpio is null or char_length(nombre_limpio)>80 or char_length(relacion_limpia)>60
     or char_length(email_limpio)>120 or char_length(telefono_limpio)>30 then raise exception 'CONTACTO_DATOS_NO_VALIDOS'; end if;

  select coalesce(array_agg(distinct m order by m),'{}'::uuid[]) into elegidas from unnest(p_mascotas) as t(m);
  -- Serializa reintentos de una solicitud y el orden de altas de un propietario.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_solicitud::text,0));
  perform 1 from public.propietarios where id=yo for update;
  if not found then raise exception 'HAY_QUE_ENTRAR'; end if;

  foreach animal in array elegidas loop
    -- Bloquear la ficha y, si es compartida, la relación que autoriza esta asignación.
    perform 1 from public.mascotas where id=animal for share;
    if not found then raise exception 'CONTACTO_MASCOTA_NO_AUTORIZADA'; end if;
    if not exists(select 1 from public.mascotas where id=animal and propietario_id=yo) then
      perform 1 from public.mascota_propietarios where mascota_id=animal and usuario_id=yo for share;
      if not found then raise exception 'CONTACTO_MASCOTA_NO_AUTORIZADA'; end if;
    end if;
  end loop;

  select * into contacto from public.personas_confianza where id=p_solicitud for update;
  if found then
    -- No modificar un contacto existente cuando el UUID o el contenido se reutiliza.
    if contacto.propietario_id<>yo then raise exception 'CONTACTO_SOLICITUD_CONFLICTO'; end if;
    select coalesce(array_agg(mascota_id order by mascota_id),'{}'::uuid[])
      into actuales from public.confianza_mascotas where persona_id=contacto.id;
    if contacto.nombre is distinct from nombre_limpio or contacto.relacion is distinct from relacion_limpia
      or contacto.email is distinct from email_limpio or contacto.telefono is distinct from telefono_limpio
      or actuales is distinct from elegidas then raise exception 'CONTACTO_SOLICITUD_CONFLICTO'; end if;
  else
    insert into public.personas_confianza(id,propietario_id,nombre,relacion,email,telefono)
      values(p_solicitud,yo,nombre_limpio,relacion_limpia,email_limpio,telefono_limpio)
      returning * into contacto;
    -- El trigger antiguo asigna las mascotas del titular para V2.2.
    -- Se elimina ese resultado dentro de ESTA transacción antes de hacerlo visible a otros.
    delete from public.confianza_mascotas where persona_id=contacto.id;
    insert into public.confianza_mascotas(persona_id,mascota_id)
      select contacto.id,m from unnest(elegidas) as t(m);
  end if;
  return jsonb_build_object('id',contacto.id,'nombre',contacto.nombre,'relacion',contacto.relacion,
    'email',contacto.email,'telefono',contacto.telefono,'codigo',contacto.codigo,'estado',contacto.estado,
    'orden',contacto.orden,'confianza_mascotas',coalesce(
      (select jsonb_agg(jsonb_build_object('mascota_id',m) order by m) from unnest(elegidas) as t(m)), '[]'::jsonb));
end $$;
revoke all on function public.crear_contacto_v2(uuid,text,text,text,text,uuid[]) from public,anon,authenticated;
grant execute on function public.crear_contacto_v2(uuid,text,text,text,text,uuid[]) to authenticated;

-- Revocar permisos delegados cuando alguien deja de ser propietario, incluso
-- cuando la relación se quita desde otra cuenta o se traspasa la titularidad.
create function public.limpiar_confianza_sin_propiedad_v2(p_mascota uuid)
returns void language sql security definer set search_path='' as $$
  delete from public.confianza_mascotas cm using public.personas_confianza pc
  where cm.persona_id=pc.id and cm.mascota_id=p_mascota
    and not exists(select 1 from public.mascotas m where m.id=cm.mascota_id
      and (m.propietario_id=pc.propietario_id or exists(select 1 from public.mascota_propietarios mp
       where mp.mascota_id=m.id and mp.usuario_id=pc.propietario_id)));
$$;
revoke all on function public.limpiar_confianza_sin_propiedad_v2(uuid) from public,anon,authenticated;

create function public.limpiar_confianza_al_quitar_propietario_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform public.limpiar_confianza_sin_propiedad_v2(old.mascota_id);
  return old;
end $$;
revoke all on function public.limpiar_confianza_al_quitar_propietario_v2() from public,anon,authenticated;
create trigger al_quitar_copropietario_limpiar_confianza_v2
after delete on public.mascota_propietarios for each row
execute function public.limpiar_confianza_al_quitar_propietario_v2();

create function public.limpiar_confianza_al_traspasar_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform public.limpiar_confianza_sin_propiedad_v2(new.id);
  return new;
end $$;
revoke all on function public.limpiar_confianza_al_traspasar_v2() from public,anon,authenticated;
create trigger al_traspasar_mascota_limpiar_confianza_v2
after update of propietario_id on public.mascotas for each row
when(old.propietario_id is distinct from new.propietario_id)
execute function public.limpiar_confianza_al_traspasar_v2();

-- Protección adicional en RLS: no confiar sólo en que se limpiaron las filas.
create or replace function public.cuido_de_mascota(p_mascota text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.confianza_mascotas cm
    join public.personas_confianza pc on pc.id=cm.persona_id
    join public.mascotas m on m.id=cm.mascota_id
    where cm.mascota_id::text=p_mascota and pc.usuario_id=auth.uid() and pc.estado='aceptada'
      and (m.propietario_id=pc.propietario_id or exists(select 1 from public.mascota_propietarios mp
       where mp.mascota_id=m.id and mp.usuario_id=pc.propietario_id)));
$$;
create or replace function public.es_de_confianza(propietario text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.confianza_mascotas cm
    join public.personas_confianza pc on pc.id=cm.persona_id
    join public.mascotas m on m.id=cm.mascota_id
    where pc.propietario_id::text=propietario and pc.usuario_id=auth.uid() and pc.estado='aceptada'
      and (m.propietario_id=pc.propietario_id or exists(select 1 from public.mascota_propietarios mp
       where mp.mascota_id=m.id and mp.usuario_id=pc.propietario_id)));
$$;
revoke all on function public.cuido_de_mascota(text),public.es_de_confianza(text) from public,anon,authenticated;
grant execute on function public.cuido_de_mascota(text),public.es_de_confianza(text) to authenticated;
-- Eliminar sólo asociaciones que ya no están autorizadas, nunca contactos ni fichas.
delete from public.confianza_mascotas cm using public.personas_confianza pc
where cm.persona_id=pc.id
  and not exists(select 1 from public.mascotas m where m.id=cm.mascota_id
    and (m.propietario_id=pc.propietario_id or exists(select 1 from public.mascota_propietarios mp
     where mp.mascota_id=m.id and mp.usuario_id=pc.propietario_id)));

commit;
