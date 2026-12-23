-- 59 · V2: limitar la difusión pública sin impedir la búsqueda privada.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.bajas_cuenta_v2') is null then raise exception 'Aplica primero la migración 58'; end if;
end $$;

-- El contador sobrevive al cierre y borrado de la ficha. No contiene ubicación.
create table public.difusiones_comunidad_v2(
  id bigint generated always as identity primary key,
  titular_id uuid not null references auth.users(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  creada_en timestamptz not null default now()
);
create index on public.difusiones_comunidad_v2(titular_id,creada_en);
create index on public.difusiones_comunidad_v2(actor_id,creada_en);
alter table public.difusiones_comunidad_v2 enable row level security;
revoke all on public.difusiones_comunidad_v2 from public,anon,authenticated;

-- Conservar la cuota de las búsquedas que ya están difundidas, sin reenviar nada.
insert into public.difusiones_comunidad_v2(titular_id,actor_id)
select propietario_id,propietario_id from public.mascotas
where modo_perdida and avisar_comunidad and busqueda_latitud is not null and busqueda_longitud is not null;

create function public.limitar_difusion_comunidad_v2()
returns trigger language plpgsql security definer set search_path='' as $$
declare actor uuid:=coalesce(auth.uid(),new.propietario_id); persona uuid; confirmada boolean;
begin
  if not new.modo_perdida or not new.avisar_comunidad or new.busqueda_latitud is null or new.busqueda_longitud is null then return new; end if;
  if tg_op='UPDATE' then
    if old.modo_perdida and old.avisar_comunidad
      and new.busqueda_latitud is not distinct from old.busqueda_latitud
      and new.busqueda_longitud is not distinct from old.busqueda_longitud then return new; end if;
  end if;
  if not(new.busqueda_latitud between -90 and 90 and new.busqueda_longitud between -180 and 180) then raise exception 'UBICACION_NO_VALIDA'; end if;
  -- Ambas identidades cuentan, también si se comparte la mascota. Orden fijo.
  for persona in select distinct x from unnest(array[new.propietario_id,actor]) x order by x loop
    perform pg_advisory_xact_lock(hashtextextended('difusion-comunidad:'||persona::text,0));
    select (email_confirmed_at is not null and not coalesce(is_anonymous,false)) into confirmada from auth.users where id=persona;
    if confirmada is distinct from true then
      if exists(select 1 from public.difusiones_comunidad_v2 d where d.titular_id=persona or d.actor_id=persona)
        then raise exception 'DIFUSION_CONFIRMA_EMAIL'; end if;
    elsif (select count(*) from public.difusiones_comunidad_v2 d
      where (d.titular_id=persona or d.actor_id=persona) and d.creada_en>now()-interval '24 hours')>=3
      then raise exception 'DIFUSION_LIMITE_DIARIO'; end if;
  end loop;
  insert into public.difusiones_comunidad_v2(titular_id,actor_id) values(new.propietario_id,actor);
  return new;
end $$;
revoke all on function public.limitar_difusion_comunidad_v2() from public,anon,authenticated;
create trigger al_limitar_difusion_comunidad_v2 before insert or update on public.mascotas
for each row execute function public.limitar_difusion_comunidad_v2();
commit;
