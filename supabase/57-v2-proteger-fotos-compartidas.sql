-- 57 · V2: integridad y permisos de las fotos; preparar su limpieza segura.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.recalcular_emergencias_al_borrar_v2()') is null then raise exception 'Aplica primero la migración 56'; end if;
end $$;

-- El identificador de una foto retirada no se puede volver a publicar desde una
-- copia antigua de la ficha. La cola también permite limpiar por API de Storage.
-- No contiene imágenes ni modifica metadatos de storage.objects.
create table public.fotos_pendientes_borrado_v2 (
  ruta text primary key,
  retirada_en timestamptz not null default now()
);
alter table public.fotos_pendientes_borrado_v2 enable row level security;
revoke all on public.fotos_pendientes_borrado_v2 from public,anon,authenticated;
grant select on public.fotos_pendientes_borrado_v2 to service_role;
create index mascotas_fotos_rutas_v2 on public.mascotas using gin(fotos jsonb_path_ops);

-- Rutas realmente referenciadas, no el propietario histórico de su carpeta.
-- Se conserva el acceso de la persona que está subiendo una foto aún sin ficha.
create function public.puede_leer_foto_v2(p_ruta text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and exists(select 1 from public.propietarios p where p.id=auth.uid()) and (
    exists(select 1 from public.mascotas m
      where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',p_ruta))
        and (public.es_mi_mascota(m.id::text) or public.cuido_de_mascota(m.id::text)))
    or ((split_part(p_ruta,'/',1)=auth.uid()::text or public.es_mi_mascota(split_part(p_ruta,'/',2)))
      and not exists(select 1 from public.mascotas m
        where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',p_ruta))))
  );
$$;
revoke all on function public.puede_leer_foto_v2(text) from public,anon,authenticated;
grant execute on function public.puede_leer_foto_v2(text) to authenticated;
drop policy if exists "Ver mis fotos" on storage.objects;
drop policy if exists "Ver fotos de mis mascotas" on storage.objects;
drop policy if exists "Ver fotos de mascotas que cuido" on storage.objects;
create policy "Ver fotos por permiso vigente" on storage.objects for select to authenticated
  using (bucket_id='fotos-mascotas' and public.puede_leer_foto_v2(name));
-- La política pública de placa permanece intacta: decide por visibilidad real.

-- Defensa restrictiva: ni el autor original ni otro copropietario puede
-- borrar el archivo mientras una ficha viva todavía lo referencia.
create function public.foto_sin_referencias_v2(p_ruta text)
returns boolean language sql stable security definer set search_path='' as $$
  select (auth.uid() is null or split_part(p_ruta,'/',1)=auth.uid()::text or public.es_mi_mascota(split_part(p_ruta,'/',2)))
    and not exists(select 1 from public.mascotas m
      where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',p_ruta)));
$$;
revoke all on function public.foto_sin_referencias_v2(text) from public,anon,authenticated;
grant execute on function public.foto_sin_referencias_v2(text) to authenticated,service_role;
create policy "No borrar fotos en uso" on storage.objects as restrictive for delete to authenticated
  using (bucket_id<>'fotos-mascotas' or public.foto_sin_referencias_v2(name));
-- Una sesión caducada de una cuenta ya eliminada no puede subir más objetos.
create policy "Subir fotos solo con cuenta activa" on storage.objects as restrictive for insert to authenticated
  with check (bucket_id<>'fotos-mascotas' or exists(select 1 from public.propietarios p where p.id=auth.uid()));

-- Solo las rutas NUEVAS añadidas desde un cliente requieren validación.
-- Se conservan las fotos históricas legítimas y sus metadatos al editar.
-- Un copropietario puede subir sus propias imágenes para la mascota compartida.
create function public.validar_rutas_foto_v2()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_ruta text; yo uuid:=auth.uid();
begin
  if yo is null then return new; end if;
  for v_ruta in select f->>'ruta' from jsonb_array_elements(new.fotos) f loop
    if tg_op='UPDATE' then
      if old.fotos @> jsonb_build_array(jsonb_build_object('ruta',v_ruta)) then continue; end if;
    end if;
    if v_ruta is null or split_part(v_ruta,'/',1)<>yo::text
      or split_part(v_ruta,'/',2)<>new.id::text or split_part(v_ruta,'/',3)=''
      or split_part(v_ruta,'/',4)<>''
      or exists(select 1 from public.fotos_pendientes_borrado_v2 q where q.ruta=v_ruta)
      or not exists(select 1 from storage.objects o where o.bucket_id='fotos-mascotas' and o.name=v_ruta and o.owner_id=yo::text)
      then raise exception 'FOTO_NO_DISPONIBLE'; end if;
  end loop;
  return new;
end $$;
revoke all on function public.validar_rutas_foto_v2() from public,anon,authenticated;
create trigger al_guardar_rutas_foto_v2 before insert or update of fotos on public.mascotas
  for each row execute function public.validar_rutas_foto_v2();

-- Las rutas retiradas se registran en la MISMA transacción que la ficha.
-- Si falla el cambio o el borrado, no se autoriza ninguna limpieza nueva.
create function public.registrar_fotos_retiradas_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then
    insert into public.fotos_pendientes_borrado_v2(ruta)
      select distinct f->>'ruta' from jsonb_array_elements(old.fotos) f where nullif(f->>'ruta','') is not null
      on conflict(ruta) do update set retirada_en=now();
    return old;
  end if;
  insert into public.fotos_pendientes_borrado_v2(ruta)
    select distinct f->>'ruta' from jsonb_array_elements(old.fotos) f
      where nullif(f->>'ruta','') is not null
        and not(new.fotos @> jsonb_build_array(jsonb_build_object('ruta',f->>'ruta')))
    on conflict(ruta) do update set retirada_en=now();
  return new;
end $$;
revoke all on function public.registrar_fotos_retiradas_v2() from public,anon,authenticated;
create trigger al_retirar_fotos_v2 after update of fotos or delete on public.mascotas
  for each row execute function public.registrar_fotos_retiradas_v2();

-- Hasta desplegar la operación de migración de objetos por Storage API, una
-- cuenta con objetos propios no se dará de baja a costa de perder imágenes.
-- La baja sin objetos conserva intacto el traspaso de mascotas de SQL51.
create or replace function public.borrar_mi_cuenta()
returns void language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid();
begin
  if yo is null or not exists(select 1 from auth.users where id=yo) then raise exception 'HAY_QUE_ENTRAR'; end if;
  if exists(select 1 from storage.objects o where o.owner_id=yo::text
      or (o.bucket_id='fotos-mascotas' and split_part(o.name,'/',1)=yo::text))
    then raise exception 'BAJA_FOTOS_PENDIENTE'; end if;
  delete from auth.users where id=yo;
end $$;
revoke all on function public.borrar_mi_cuenta() from public,anon,authenticated;
grant execute on function public.borrar_mi_cuenta() to authenticated;
commit;
