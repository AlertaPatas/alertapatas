-- 63 · V2: renovar el mapa sin reiniciar la búsqueda ni reenviar avisos.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.denuncias_busqueda_v2') is null then raise exception 'Aplica primero la migración 62'; end if;
end $$;
alter table public.mascotas add column mapa_renovado_en timestamptz;
create function public.reiniciar_renovacion_mapa_v2()
returns trigger language plpgsql set search_path='' as $$
begin
  if not new.modo_perdida or not old.modo_perdida then new.mapa_renovado_en:=null; end if;
  return new;
end $$;
revoke all on function public.reiniciar_renovacion_mapa_v2() from public,anon,authenticated;
create trigger al_reiniciar_renovacion_mapa_v2 before update on public.mascotas
for each row execute function public.reiniciar_renovacion_mapa_v2();

create function public.renovar_mapa_busqueda_v2(p_mascota uuid)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare m public.mascotas; yo uuid:=auth.uid();
begin
  if yo is null or not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  select * into m from public.mascotas where id=p_mascota for update;
  if not found or not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if not m.modo_perdida or not m.avisar_comunidad or m.zona_latitud is null or m.zona_longitud is null or m.perdida_desde is null
    then raise exception 'MAPA_NO_DISPONIBLE'; end if;
  if m.difusion_bloqueada_en is not null then raise exception 'DIFUSION_RETIRADA'; end if;
  if not exists(select 1 from auth.users u where u.id=yo and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false))
    then raise exception 'DIFUSION_CONFIRMA_EMAIL'; end if;
  -- Solo cerca de caducar; repetir la petición no extiende otra vez.
  if coalesce(m.mapa_renovado_en,m.perdida_desde)>now()-interval '25 days' then
    return coalesce(m.mapa_renovado_en,m.perdida_desde);
  end if;
  update public.mascotas set mapa_renovado_en=now() where id=m.id;
  return now();
end $$;
revoke all on function public.renovar_mapa_busqueda_v2(uuid) from public,anon,authenticated;
grant execute on function public.renovar_mapa_busqueda_v2(uuid) to authenticated;

create or replace function public.mascotas_en_busqueda()
returns jsonb
language sql
stable
security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'nombre', m.nombre,
           'especie', m.especie,
           'codigo', m.codigo_compartir,
           'desde', m.perdida_desde,
           'latitud', round(m.zona_latitud::numeric, 3),
           'longitud', round(m.zona_longitud::numeric, 3),
           'foto', (select f ->> 'ruta' from jsonb_array_elements(m.fotos) f
                    where (f ->> 'perfil')::boolean and f ->> 'visibilidad' = 'todos' limit 1)
         ) order by m.perdida_desde desc), '[]'::jsonb)
  from (
    select * from public.mascotas
    where modo_perdida and avisar_comunidad and difusion_bloqueada_en is null
      and zona_latitud is not null and zona_longitud is not null
      and coalesce(mapa_renovado_en,perdida_desde) > now() - interval '30 days'
    order by perdida_desde desc
    limit 300
  ) m;
$$;
revoke execute on function public.mascotas_en_busqueda() from public;
grant execute on function public.mascotas_en_busqueda() to anon, authenticated;

commit;
