-- 55 · V2: conservar o retirar las placas de fábrica al eliminar una ficha.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.destino_vigente_entrega_v2(uuid)') is null then raise exception 'Aplica primero la migración 54'; end if;
end $$;

alter table public.codigos_fisicos add column liberado_en timestamptz;
alter table public.codigos_fisicos add constraint placa_liberada_v2 check (
  liberado_en is null or (tipo='placa' and mascota_id is null and activado_en is not null
    and (usuario_id is not null or revocado_en is not null)));
-- Una placa ya huérfana no tiene prueba de titularidad vigente. Nunca devolverla
-- al inventario libre ni al antiguo activador automáticamente.
update public.codigos_fisicos set revocado_en=coalesce(revocado_en,now()),usuario_id=null
  where tipo='placa' and mascota_id is null and activado_en is not null;

drop policy "Mis productos activados" on public.codigos_fisicos;
create policy "Mis productos activados" on public.codigos_fisicos for select to authenticated
using ((tipo='placa' and ((mascota_id is not null and public.es_mi_mascota(mascota_id::text))
  or (mascota_id is null and usuario_id=(select auth.uid()) and (liberado_en is not null or revocado_en is not null))))
  or (tipo in ('tarjeta','cartel') and usuario_id=(select auth.uid())));

create or replace function public.estado_codigo(p_codigo text)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(
    (select jsonb_build_object('tipo',tipo,'activado',activado_en is not null,'revocado',revocado_en is not null)
      || case when liberado_en is not null and revocado_en is null then '{"liberado":true}'::jsonb else '{}'::jsonb end
      from public.codigos_fisicos where codigo=upper(p_codigo)),
    (select jsonb_build_object('tipo',tipo,'activado',true,'revocado',true)
      from public.codigos_digitales_retirados_v2 where codigo=upper(p_codigo))
  );
$$;

-- La cuenta que conserva la placa puede volver a vincularla. Nadie más,
-- aunque sepa su código. Bloquear primero la ficha evita invertir el orden
-- de bloqueos respecto a la eliminación de mascota.
create or replace function public.activar_codigo(p_codigo text,p_mascota uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos; yo uuid:=auth.uid();
begin
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo);
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  if f.tipo='placa' then
    perform 1 from public.mascotas where id=p_mascota for share;
    if not found or not public.es_mi_mascota(p_mascota::text) then raise exception 'ELIGE_MASCOTA'; end if;
    if not exists(select 1 from public.mascotas where id=p_mascota and propietario_id=yo) then
      perform 1 from public.mascota_propietarios where mascota_id=p_mascota and usuario_id=yo for share;
      if not found then raise exception 'ELIGE_MASCOTA'; end if;
    end if;
  end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  if f.revocado_en is not null then raise exception 'PRODUCTO_REVOCADO'; end if;
  if f.liberado_en is not null then
    if f.usuario_id is distinct from yo then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  elsif f.activado_en is not null then raise exception 'YA_ACTIVADO'; end if;
  if f.tipo='placa' then
    update public.codigos_fisicos set activado_en=now(),usuario_id=yo,mascota_id=p_mascota,liberado_en=null where codigo=f.codigo;
  else
    update public.codigos_fisicos set activado_en=now(),usuario_id=yo where codigo=f.codigo;
  end if;
  return f.tipo;
end $$;

create or replace function public.revocar_producto(p_codigo text)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos; instante timestamptz;
begin
  if auth.uid() is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo);
  if f.tipo='placa' and f.mascota_id is not null then
    perform 1 from public.mascotas where id=f.mascota_id for share;
  end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) for update;
  if not found or f.activado_en is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if not coalesce(case when f.tipo='placa' then
      (f.mascota_id is not null and public.es_mi_mascota(f.mascota_id::text))
      or (f.mascota_id is null and f.usuario_id=auth.uid() and (f.liberado_en is not null or f.revocado_en is not null))
    else f.usuario_id=auth.uid() end,false) then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if f.revocado_en is not null then return f.revocado_en; end if;
  update public.codigos_fisicos set revocado_en=now(),liberado_en=null where codigo=f.codigo returning revocado_en into instante;
  return instante;
end $$;

-- Antes de cualquier borrado de la ficha, retirar las placas que no se hayan
-- liberado mediante la operación explícita. Los clientes anteriores también son seguros.
create function public.retirar_placas_al_borrar_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.codigos_fisicos f set
    revocado_en=coalesce(f.revocado_en,now()),activado_en=coalesce(f.activado_en,now()),
    mascota_id=null, liberado_en=null,
    usuario_id=case when f.usuario_id is not null and
      (f.usuario_id=old.propietario_id or exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=old.id and mp.usuario_id=f.usuario_id))
      then f.usuario_id else null end
    where f.tipo='placa' and f.mascota_id=old.id;
  return old;
end $$;
revoke all on function public.retirar_placas_al_borrar_v2() from public,anon,authenticated;
create trigger al_borrar_mascota_retirar_placas_v2 before delete on public.mascotas
  for each row execute function public.retirar_placas_al_borrar_v2();

-- Si desaparece la cuenta que conserva una placa libre, ya no se podrá vincular.
create function public.retirar_placas_libres_al_borrar_cuenta_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.codigos_fisicos set revocado_en=coalesce(revocado_en,now()),liberado_en=null
    where usuario_id=old.id and liberado_en is not null;
  return old;
end $$;
revoke all on function public.retirar_placas_libres_al_borrar_cuenta_v2() from public,anon,authenticated;
create trigger al_borrar_propietario_retirar_placas_libres_v2 before delete on public.propietarios
  for each row execute function public.retirar_placas_libres_al_borrar_cuenta_v2();

-- Recibo privado para confirmar un borrado aunque se pierda la respuesta HTTP.
create table public.bajas_mascotas_v2 (
  mascota_id uuid primary key,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  accion text not null check(accion in ('liberar','retirar')),
  borrado_en timestamptz not null default now()
);
alter table public.bajas_mascotas_v2 enable row level security;
revoke all on public.bajas_mascotas_v2 from public,anon,authenticated;

create function public.borrar_mascota_con_placas_v2(p_mascota uuid,p_accion text)
returns uuid language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); m public.mascotas;
begin
  if yo is null or p_accion is null or p_accion not in ('liberar','retirar') then raise exception 'MASCOTA_NO_DISPONIBLE'; end if;
  perform pg_advisory_xact_lock(hashtextextended('baja-mascota:'||p_mascota::text,0));
  select * into m from public.mascotas where id=p_mascota and propietario_id=yo for update;
  if not found then
    if exists(select 1 from public.bajas_mascotas_v2 where mascota_id=p_mascota and usuario_id=yo and accion=p_accion)
      then return p_mascota; end if;
    raise exception 'MASCOTA_NO_DISPONIBLE';
  end if;
  if p_accion='liberar' then
    -- La conserva el activador si aún es titular/copropietario. Si ya no
    -- pertenece a la familia o no consta activador, la conserva el titular.
    update public.codigos_fisicos f set mascota_id=null,liberado_en=now(),
      activado_en=coalesce(f.activado_en,now()),
      usuario_id=case when f.usuario_id=yo or exists(select 1 from public.mascota_propietarios mp
        where mp.mascota_id=m.id and mp.usuario_id=f.usuario_id) then f.usuario_id else yo end
      where f.tipo='placa' and f.mascota_id=m.id and f.revocado_en is null;
  end if;
  delete from public.mascotas where id=m.id;
  insert into public.bajas_mascotas_v2(mascota_id,usuario_id,accion) values(m.id,yo,p_accion);
  return m.id;
end $$;
revoke all on function public.borrar_mascota_con_placas_v2(uuid,text) from public,anon,authenticated;
grant execute on function public.borrar_mascota_con_placas_v2(uuid,text) to authenticated;
commit;
