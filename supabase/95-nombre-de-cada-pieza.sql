-- 95: cada tarjeta y cada llavero comprados saben lo que son desde fábrica, y su dueño dice dónde lo lleva.
--   · Hasta ahora todas salían como «tarjeta o llavero». Desde aquí se fabrican por separado (panel, «Fabricar»).
--   · Al activarla solo se pregunta dónde va («Cartera», «Mochila»…). Si la pieza cambia de dueño, ese nombre se borra.
--   · Las de antes no se sabe qué son: siguen diciendo «Tarjeta o llavero» y funcionan igual.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 94 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.quitar_placa_v2(text)') is null then raise exception 'Falta el SQL 94'; end if;
end $$;

alter table public.lotes_fabricacion_v2 add column if not exists forma text;
alter table public.lotes_fabricacion_v2 drop constraint if exists forma_del_lote_v2;
alter table public.lotes_fabricacion_v2 add constraint forma_del_lote_v2 check (forma is null or (tipo='tarjeta' and forma in ('tarjeta','llavero')));
alter table public.codigos_fisicos add column if not exists forma text, add column if not exists nombre text;
alter table public.codigos_fisicos drop constraint if exists pieza_descrita_v2;
alter table public.codigos_fisicos add constraint pieza_descrita_v2 check (
  (forma is null or (tipo='tarjeta' and forma in ('tarjeta','llavero'))) and (nombre is null or (tipo='tarjeta' and char_length(nombre) between 1 and 30)));

create or replace function public.olvidar_pieza_v2() returns trigger language plpgsql set search_path='' as $$
begin new.nombre:=null; return new; end $$;
drop trigger if exists al_cambiar_dueno_olvidar_pieza_v2 on public.codigos_fisicos;
create trigger al_cambiar_dueno_olvidar_pieza_v2 before update on public.codigos_fisicos
  for each row when (old.usuario_id is distinct from new.usuario_id and old.nombre is not null) execute function public.olvidar_pieza_v2();

-- Dónde se lleva: solo quien la activó
create or replace function public.nombrar_pieza_v2(p_codigo text, p_nombre text) returns boolean
language plpgsql security definer set search_path='' as $$
declare limpio text:=nullif(btrim(regexp_replace(coalesce(p_nombre,''),'\s+',' ','g')),'');
begin
  if auth.uid() is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if char_length(limpio)>30 then raise exception 'PIEZA_NO_VALIDA'; end if;
  update public.codigos_fisicos set nombre=limpio
    where codigo=upper(p_codigo) and tipo='tarjeta' and usuario_id=auth.uid() and activado_en is not null and revocado_en is null;
  if not found then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  return true;
end $$;
revoke all on function public.nombrar_pieza_v2(text,text) from public,anon,authenticated;
grant execute on function public.nombrar_pieza_v2(text,text) to authenticated;

-- Igual que en el SQL 55, y además dice si es tarjeta o llavero
create or replace function public.estado_codigo(p_codigo text)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(
    (select jsonb_build_object('tipo',tipo,'activado',activado_en is not null,'revocado',revocado_en is not null)
      || case when liberado_en is not null and revocado_en is null then '{"liberado":true}'::jsonb else '{}'::jsonb end
      || case when forma is not null then jsonb_build_object('forma',forma) else '{}'::jsonb end
      from public.codigos_fisicos where codigo=upper(p_codigo)),
    (select jsonb_build_object('tipo',tipo,'activado',true,'revocado',true)
      from public.codigos_digitales_retirados_v2 where codigo=upper(p_codigo))
  );
$$;

-- Fabricar (SQL 60 y 83): «llavero» es una forma del tipo «tarjeta», porque su QR hace lo mismo
create or replace function public.admin_generar_lote_v2(p_id uuid,p_tipo text,p_cantidad integer,p_nombre text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.lotes_fabricacion_v2; nombre_lote text:=btrim(coalesce(p_nombre,''));
  de_forma text:=case when p_tipo in ('tarjeta','llavero') then p_tipo end; de_tipo text:=case p_tipo when 'llavero' then 'tarjeta' else p_tipo end;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_id is null or p_tipo is null or p_tipo not in ('placa','tarjeta','llavero','cartel')
     or p_cantidad is null or p_cantidad not between 1 and 1000 or length(nombre_lote)>60 then raise exception 'DATOS_NO_VALIDOS'; end if;
  perform pg_advisory_xact_lock(hashtextextended('lote-fabricacion:'||p_id::text,0));
  select * into l from public.lotes_fabricacion_v2 where id=p_id;
  if found then
    if l.tipo<>de_tipo or l.forma is distinct from de_forma or l.cantidad<>p_cantidad or l.nombre<>nombre_lote then raise exception 'LOTE_DATOS_DISTINTOS'; end if;
  else
    insert into public.lotes_fabricacion_v2(id,tipo,forma,nombre,cantidad) values(p_id,de_tipo,de_forma,nombre_lote,p_cantidad);
    for i in 1..p_cantidad loop
      insert into public.codigos_fisicos(codigo,tipo,forma,lote,lote_id) values(public.generar_codigo(),de_tipo,de_forma,nombre_lote,p_id);
    end loop;
  end if;
  return public.admin_lote_codigos_v2(p_id);
end $$;
create or replace function public.admin_generar_tanda_v2(p_id uuid,p_kits integer,p_nombre text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare salida jsonb:='[]'::jsonb; t text;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_id is null or p_kits is null or p_kits not between 1 and 200 then raise exception 'DATOS_NO_VALIDOS'; end if;
  foreach t in array array['placa','cartel','tarjeta','llavero'] loop
    salida:=salida||jsonb_build_array(public.admin_generar_lote_v2(md5(p_id::text||':'||t)::uuid,t,p_kits,p_nombre));
  end loop;
  return salida;
end $$;
-- Lo que queda en el almacén (SQL 83), y cuántas sin estrenar son tarjetas y cuántas llaveros
create or replace function public.piezas_libres_v2() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_object_agg(t,(select count(*) from public.codigos_fisicos f where f.tipo=t and f.activado_en is null and f.revocado_en is null)
    -(select coalesce(sum(greatest(public.huecos_caja_v2(c.id,t),0)),0) from public.cajas_v2 c where c.anulada_en is null))
    || (select jsonb_build_object('de_tarjeta',count(*) filter (where f.forma='tarjeta'),'de_llavero',count(*) filter (where f.forma='llavero'))
      from public.codigos_fisicos f where f.tipo='tarjeta' and f.activado_en is null and f.revocado_en is null)
  from unnest(array['placa','tarjeta','cartel']) t; $$;
-- Ficha de una pieza en el panel (SQL 86), con su forma
create or replace function public.admin_pieza_v2(p_codigo text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return (select jsonb_build_object('codigo',f.codigo,'tipo',f.tipo,'forma',f.forma,'lote',f.lote,'cuenta',u.email,'caja',c.numero,'activado_en',f.activado_en,'falta_casa',f.casa_pendiente,
    'estado',case when f.revocado_en is not null then 'desactivada' when f.liberado_en is not null then 'sin_mascota' when f.activado_en is not null then 'activa' else 'nueva' end,
    'reactivable',f.revocado_en is not null and f.usuario_id is not null and (f.tipo<>'placa' or f.mascota_id is not null) and (c.id is null or public.huecos_caja_v2(c.id,f.tipo)>0))
    from public.codigos_fisicos f left join public.piezas_caja_v2 p on p.codigo=f.codigo left join public.cajas_v2 c on c.id=p.caja_id left join auth.users u on u.id=f.usuario_id
    where f.codigo=upper(btrim(p_codigo)));
end $$;
commit;

-- Para volver atrás: repetir de los SQL 55, 60, 83 y 86 las funciones de arriba; drop function public.nombrar_pieza_v2(text,text);
--   drop trigger al_cambiar_dueno_olvidar_pieza_v2 on public.codigos_fisicos; drop function public.olvidar_pieza_v2(). Las columnas pueden quedarse.
