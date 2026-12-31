-- 94: quitar una placa del kit a una mascota sin anularla. Se queda en la cuenta, en espera, y se puede poner a otra.
--   · Hasta ahora solo se podía al eliminar la ficha (SQL 55). Aquí la ficha no se toca.
--   · Puede hacerlo quien también puede retirarla: la persona titular o quien la activó, si aún tiene la mascota (SQL 67).
--   · La placa la conserva quien la activó; si ya no comparte la mascota, la persona titular. Nadie más puede volver a vincularla.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 93 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.dejar_de_ser_contacto_v2(text)') is null then raise exception 'Falta el SQL 93'; end if;
end $$;

create or replace function public.quitar_placa_v2(p_codigo text) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos; m public.mascotas; yo uuid:=auth.uid(); quien uuid; instante timestamptz;
begin
  if yo is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) and tipo='placa';
  -- Primero la ficha y después la placa: el mismo orden que al vincularla y al eliminar la mascota
  if f.mascota_id is not null then select * into m from public.mascotas where id=f.mascota_id for update; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) and tipo='placa' for update;
  if not found or f.activado_en is null or f.revocado_en is not null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if f.liberado_en is not null and f.usuario_id=yo then return f.liberado_en; end if;   -- se repite la petición
  if m.id is null or f.mascota_id is distinct from m.id or not public.es_mi_mascota(m.id::text)
    or not (m.propietario_id=yo or coalesce(f.usuario_id=yo,false)) then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  quien:=case when f.usuario_id=m.propietario_id or exists(select 1 from public.mascota_propietarios mp
    where mp.mascota_id=m.id and mp.usuario_id=f.usuario_id) then f.usuario_id else m.propietario_id end;
  update public.codigos_fisicos set mascota_id=null,liberado_en=now(),usuario_id=quien where codigo=f.codigo returning liberado_en into instante;
  if not exists(select 1 from public.codigos_fisicos where tipo='placa' and mascota_id=m.id and activado_en is not null and revocado_en is null) then
    update public.mascotas set placa=null where id=m.id and placa='kit';
  end if;
  return instante;
end $$;
revoke all on function public.quitar_placa_v2(text) from public,anon,authenticated;
grant execute on function public.quitar_placa_v2(text) to authenticated;
commit;

-- Para volver atrás: drop function public.quitar_placa_v2(text);
