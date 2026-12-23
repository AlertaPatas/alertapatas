-- 48 · V2: el alta y la activación constituyen una sola operación idempotente.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.telefono_valido_v2(text)') is null then raise exception 'Aplica primero 47'; end if;
end $$;
create function public.crear_busqueda_provisional_v2(p_id uuid,p_nombre text,p_especie text,p_fotos jsonb,
  p_telefono_placa text,p_latitud double precision,p_longitud double precision,p_avisar boolean,p_mensaje text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); m public.mascotas;
begin
  if yo is null or not coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then raise exception 'HAY_QUE_ENTRAR'; end if;
  if p_id is null or p_nombre is null or btrim(p_nombre)='' or p_especie is null
    or p_telefono_placa is null or p_telefono_placa not in ('nunca','perdida')
    or p_fotos is null or jsonb_typeof(p_fotos)<>'array' or jsonb_array_length(p_fotos)>1
    or (p_latitud is null)<>(p_longitud is null)
    or (p_latitud is not null and (not(p_latitud between -90 and 90) or not(p_longitud between -180 and 180)))
    then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  if exists(select 1 from jsonb_array_elements(p_fotos) f
    where coalesce(f->>'ruta','') not like yo::text||'/'||p_id::text||'/%'
      or coalesce(f->>'ruta','') ~ '[.][.]') then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  perform 1 from public.propietarios where id=yo for update;
  if not found then raise exception 'HAY_QUE_ENTRAR'; end if;
  select * into m from public.mascotas where id=p_id and propietario_id=yo for update;
  if found then
    -- La solicitud ya terminó. No reabrir ni sobrescribir aunque la mascota
    -- haya vuelto a casa entre el primer envío y el reintento.
    return to_jsonb(m);
  end if;
  if exists(select 1 from public.mascotas where propietario_id=yo) then raise exception 'CUENTA_PROVISIONAL_UNA_MASCOTA'; end if;
  insert into public.mascotas(id,propietario_id,nombre,especie,fotos,telefono_en_placa)
    values(p_id,yo,btrim(p_nombre),p_especie,p_fotos,p_telefono_placa);
  update public.mascotas set modo_perdida=true,busqueda_latitud=p_latitud,busqueda_longitud=p_longitud,
    avisar_comunidad=coalesce(p_avisar,false) and p_latitud is not null,
    mensaje_perdida=left(nullif(btrim(p_mensaje),''),500)
    where id=p_id returning * into m;
  return to_jsonb(m);
end $$;
revoke all on function public.crear_busqueda_provisional_v2(uuid,text,text,jsonb,text,double precision,double precision,boolean,text) from public,anon,authenticated;
grant execute on function public.crear_busqueda_provisional_v2(uuid,text,text,jsonb,text,double precision,double precision,boolean,text) to authenticated;
commit;
