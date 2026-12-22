-- 38 · V2: retirar permanentemente un identificador físico sin cambiar los demás QR.
-- Aplicar únicamente en V2 y después de 35–37. No ejecutado ni validado aún en PostgreSQL.
begin;
do $$
begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists (select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
end $$;

alter table public.codigos_fisicos add column if not exists revocado_en timestamptz;
alter table public.codigos_fisicos add constraint codigo_revocado_activado
  check (revocado_en is null or activado_en is not null);

-- Solo los propietarios actuales de la mascota, o el titular del producto personal/hogar.
-- Un antiguo copropietario no conserva acceso por haber activado la pieza.
drop policy if exists "Mis productos activados" on public.codigos_fisicos;
create policy "Mis productos activados" on public.codigos_fisicos for select to authenticated
using ((tipo='placa' and mascota_id is not null and public.es_mi_mascota(mascota_id::text))
  or (tipo in ('tarjeta','cartel') and usuario_id=(select auth.uid())));

revoke insert, update, delete on public.codigos_fisicos from public, anon, authenticated;

-- Un QR físico reservado nunca cae al código maestro o compartido, incluso en caso
-- de coincidencia accidental entre espacios de códigos, tipo erróneo o pieza retirada.
create or replace function public.codigo_real(p_codigo text,p_tipo text)
returns text language sql stable security definer set search_path='' as $$
  select case when exists(select 1 from public.codigos_fisicos where codigo=upper(p_codigo))
    then (select case f.tipo
      when 'placa' then (select m.codigo_placa from public.mascotas m where m.id=f.mascota_id)
      when 'tarjeta' then (select p.codigo_tarjeta from public.propietarios p where p.id=f.usuario_id)
      when 'cartel' then (select p.codigo_cartel from public.propietarios p where p.id=f.usuario_id)
      end from public.codigos_fisicos f
      where f.codigo=upper(p_codigo) and f.tipo=p_tipo and f.activado_en is not null and f.revocado_en is null)
    else coalesce(case when p_tipo='placa' then
      (select m.codigo_placa from public.mascotas m where m.codigo_compartir=upper(p_codigo)) end, upper(p_codigo))
    end;
$$;
revoke all on function public.codigo_real(text,text) from public,anon,authenticated;

create or replace function public.estado_codigo(p_codigo text)
returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('tipo',tipo,'activado',activado_en is not null,'revocado',revocado_en is not null)
  from public.codigos_fisicos where codigo=upper(p_codigo);
$$;
revoke all on function public.estado_codigo(text) from public,anon,authenticated;
grant execute on function public.estado_codigo(text) to anon,authenticated;

create or replace function public.activar_codigo(p_codigo text,p_mascota uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos;
begin
  if auth.uid() is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  if f.revocado_en is not null then raise exception 'PRODUCTO_REVOCADO'; end if;
  if f.activado_en is not null then raise exception 'YA_ACTIVADO'; end if;
  if f.tipo='placa' then
    if p_mascota is null or not public.es_mi_mascota(p_mascota::text) then raise exception 'ELIGE_MASCOTA'; end if;
    update public.codigos_fisicos set activado_en=now(),usuario_id=auth.uid(),mascota_id=p_mascota where codigo=f.codigo;
  else
    update public.codigos_fisicos set activado_en=now(),usuario_id=auth.uid() where codigo=f.codigo;
  end if;
  return f.tipo;
end $$;
revoke all on function public.activar_codigo(text,uuid) from public,anon,authenticated;
grant execute on function public.activar_codigo(text,uuid) to authenticated;

-- Irreversible e idempotente: conservar el código reservado para que nadie lo reactive.
-- No cierra avisos, no cambia códigos digitales y no retira otras piezas físicas.
create function public.revocar_producto(p_codigo text)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos; instante timestamptz;
begin
  if auth.uid() is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) for update;
  if not found or f.activado_en is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if not coalesce(case when f.tipo='placa' then f.mascota_id is not null and public.es_mi_mascota(f.mascota_id::text)
    else f.usuario_id=auth.uid() end,false) then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if f.revocado_en is not null then return f.revocado_en; end if;
  update public.codigos_fisicos set revocado_en=now() where codigo=f.codigo returning revocado_en into instante;
  return instante;
end $$;
revoke all on function public.revocar_producto(text) from public,anon,authenticated;
grant execute on function public.revocar_producto(text) to authenticated;
commit;
