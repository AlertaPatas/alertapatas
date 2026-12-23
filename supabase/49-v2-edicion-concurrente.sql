-- 49 · V2: edición selectiva y detección de conflictos de ficha compartida.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.soy_titular_mascota_v2(uuid)') is null then raise exception 'Aplica primero la migración 45'; end if;
end $$;

create function public.guardar_cambios_mascota_v2(p_id uuid,p_base jsonb,p_cambios jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  m public.mascotas; datos jsonb; campo text; asignaciones text;
  conflictos jsonb:='[]'::jsonb;
  permitidos constant text[]:=array['nombre','especie','sexo','raza','fecha_nacimiento','senas','alergias','veterinario_nombre','veterinario_telefono','dieta','cuidados','medicacion','telefono_en_placa','microchip','visibilidad','campos_extra','fotos','placa'];
begin
  if auth.uid() is null or not public.es_mi_mascota(p_id::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if jsonb_typeof(p_base) is distinct from 'object' or jsonb_typeof(p_cambios) is distinct from 'object' then raise exception 'CAMBIOS_NO_VALIDOS'; end if;
  for campo in select jsonb_object_keys(p_cambios) union select jsonb_object_keys(p_base) loop
    if not campo=any(permitidos) or not(p_base ? campo and p_cambios ? campo) then raise exception 'CAMBIOS_NO_VALIDOS'; end if;
  end loop;
  select * into m from public.mascotas where id=p_id for update;
  if not found or (m.propietario_id<>auth.uid() and not exists(
    select 1 from public.mascota_propietarios where mascota_id=p_id and usuario_id=auth.uid()
  )) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  datos:=to_jsonb(m);
  for campo in select jsonb_object_keys(p_cambios) loop
    if datos->campo is distinct from p_base->campo and datos->campo is distinct from p_cambios->campo then
      conflictos:=conflictos||jsonb_build_array(jsonb_build_object('campo',campo,'actual',datos->campo,'propuesto',p_cambios->campo));
    end if;
  end loop;
  if jsonb_array_length(conflictos)>0 then
    return jsonb_build_object('ok',false,'conflictos',conflictos);
  end if;
  select string_agg(format('%I=(jsonb_populate_record(null::public.mascotas,$1)).%I',k.c,k.c),',')
    into asignaciones from jsonb_object_keys(p_cambios) k(c)
    where datos->k.c is distinct from p_cambios->k.c;
  if asignaciones is not null then
    execute 'update public.mascotas set '||asignaciones||' where id=$2 returning *' into m using p_cambios,p_id;
  end if;
  return jsonb_build_object('ok',true,'ficha',to_jsonb(m));
end $$;
revoke all on function public.guardar_cambios_mascota_v2(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.guardar_cambios_mascota_v2(uuid,jsonb,jsonb) to authenticated;
commit;
