-- V2.3: el orden completo se confirma en una única transacción.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.crear_contacto_v2(uuid,text,text,text,text,uuid[])') is null then raise exception 'Aplica primero la migración 40'; end if;
end $$;

-- Normalizar empates/posiciones antiguas sin alterar su prioridad efectiva.
with ordenados as (
  select id,row_number() over(partition by propietario_id order by orden,creado_en,id) posicion
  from public.personas_confianza
)
update public.personas_confianza pc set orden=o.posicion from ordenados o where pc.id=o.id and pc.orden<>o.posicion;

-- Todas las altas (también cliente antiguo) se serializan con el reordenamiento.
create or replace function public.orden_al_final()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.propietarios where id=new.propietario_id for update;
  if new.orden=0 then
    select coalesce(max(orden),0)+1 into new.orden from public.personas_confianza where propietario_id=new.propietario_id;
  end if;
  return new;
end $$;

create function public.reordenar_contactos_v2(p_orden uuid[],p_esperado uuid[])
returns uuid[] language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); actual uuid[]; resultado uuid[];
begin
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  if p_orden is null or p_esperado is null or array_position(p_orden,null) is not null
     or cardinality(p_orden)>32767 then raise exception 'ORDEN_CONTACTOS_INVALIDO'; end if;
  perform 1 from public.propietarios where id=yo for update;
  if not found then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform 1 from public.personas_confianza where propietario_id=yo order by id for update;
  select coalesce(array_agg(id order by orden,creado_en,id),'{}'::uuid[]) into actual
    from public.personas_confianza where propietario_id=yo;
  -- Reintento de la misma operación tras perder la respuesta.
  if actual=p_orden then return actual; end if;
  if actual is distinct from p_esperado then raise exception 'ORDEN_CONTACTOS_CAMBIADO'; end if;
  if cardinality(actual)<>cardinality(p_orden)
     or (select count(distinct id) from unnest(p_orden) as x(id))<>cardinality(p_orden)
     or not actual @> p_orden then raise exception 'ORDEN_CONTACTOS_INVALIDO'; end if;
  update public.personas_confianza pc set orden=x.posicion
    from unnest(p_orden) with ordinality as x(id,posicion)
    where pc.id=x.id and pc.propietario_id=yo;
  select coalesce(array_agg(id order by orden,creado_en,id),'{}'::uuid[]) into resultado
    from public.personas_confianza where propietario_id=yo;
  if resultado is distinct from p_orden then raise exception 'ORDEN_CONTACTOS_INVALIDO'; end if;
  return resultado;
end $$;
revoke all on function public.reordenar_contactos_v2(uuid[],uuid[]) from public,anon,authenticated;
grant execute on function public.reordenar_contactos_v2(uuid[],uuid[]) to authenticated;
commit;
