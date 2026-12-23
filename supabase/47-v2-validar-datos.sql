-- 47 · V2: validar nuevos teléfonos y datos de mascota sin romper fichas históricas.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.editar_contacto_v2(uuid,text,text,text,text)') is null then raise exception 'Aplica primero 46'; end if;
end $$;

create function public.telefono_valido_v2(p_telefono text)
returns boolean language sql immutable set search_path='' as $$
  select case when p_telefono is null then true
    when char_length(trim(p_telefono))>30 or trim(p_telefono) !~ '^\+?[0-9 ()-]+$' then false
    when trim(p_telefono) like '+%' then regexp_replace(trim(p_telefono),'[^0-9]','','g') ~ '^[1-9][0-9]{8,14}$'
    when trim(p_telefono) like '00%' then regexp_replace(substring(trim(p_telefono) from 3),'[^0-9]','','g') ~ '^[1-9][0-9]{8,14}$'
    else regexp_replace(trim(p_telefono),'[^0-9]','','g') ~ '^[6789][0-9]{8}$' end;
$$;
revoke all on function public.telefono_valido_v2(text) from public,anon,authenticated;

create function public.validar_telefono_propietario_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' and new.telefono is not distinct from old.telefono then return new; end if;
  new.telefono:=nullif(btrim(new.telefono),'');
  if not public.telefono_valido_v2(new.telefono) then raise exception 'TELEFONO_NO_VALIDO'; end if;
  return new;
end $$;
revoke all on function public.validar_telefono_propietario_v2() from public,anon,authenticated;
create trigger validar_telefono_propietario_v2 before insert or update of telefono on public.propietarios
  for each row execute function public.validar_telefono_propietario_v2();

create function public.validar_basicos_mascota_v2()
returns trigger language plpgsql set search_path='' as $$
begin
  if tg_op='INSERT' or new.nombre is distinct from old.nombre then
    new.nombre:=btrim(new.nombre);
    if new.nombre is null or new.nombre='' then raise exception 'NOMBRE_MASCOTA_NO_VALIDO'; end if;
  end if;
  if tg_op='INSERT' or new.fecha_nacimiento is distinct from old.fecha_nacimiento then
    if new.fecha_nacimiento>(now() at time zone 'Europe/Madrid')::date then raise exception 'FECHA_NACIMIENTO_NO_VALIDA'; end if;
  end if;
  return new;
end $$;
revoke all on function public.validar_basicos_mascota_v2() from public,anon,authenticated;
create trigger validar_basicos_mascota_v2 before insert or update of nombre,fecha_nacimiento on public.mascotas
  for each row execute function public.validar_basicos_mascota_v2();
commit;
