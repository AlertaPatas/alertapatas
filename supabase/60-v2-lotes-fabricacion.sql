-- 60 · V2: lotes recuperables e idempotentes, exclusivamente administración.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.difusiones_comunidad_v2') is null then raise exception 'Aplica primero la migración 59'; end if;
end $$;
create table public.lotes_fabricacion_v2(
  id uuid primary key,
  tipo text not null check(tipo in ('placa','tarjeta','cartel')),
  nombre text not null,
  cantidad integer not null check(cantidad between 1 and 1000),
  creado_en timestamptz not null default now()
);
alter table public.lotes_fabricacion_v2 enable row level security;
revoke all on public.lotes_fabricacion_v2 from public,anon,authenticated;
alter table public.codigos_fisicos add column lote_id uuid references public.lotes_fabricacion_v2(id);
create index on public.codigos_fisicos(lote_id);

create function public.admin_lote_codigos_v2(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare l public.lotes_fabricacion_v2;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  select * into l from public.lotes_fabricacion_v2 where id=p_id;
  if not found then raise exception 'LOTE_NO_EXISTE'; end if;
  return to_jsonb(l)||jsonb_build_object('codigos',coalesce(
    (select jsonb_agg(c.codigo order by c.codigo) from public.codigos_fisicos c where c.lote_id=l.id),'[]'::jsonb));
end $$;
create function public.admin_generar_lote_v2(p_id uuid,p_tipo text,p_cantidad integer,p_nombre text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l public.lotes_fabricacion_v2; nombre_lote text:=btrim(coalesce(p_nombre,''));
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_id is null or p_tipo is null or p_tipo not in ('placa','tarjeta','cartel')
     or p_cantidad is null or p_cantidad not between 1 and 1000 or length(nombre_lote)>60 then raise exception 'DATOS_NO_VALIDOS'; end if;
  perform pg_advisory_xact_lock(hashtextextended('lote-fabricacion:'||p_id::text,0));
  select * into l from public.lotes_fabricacion_v2 where id=p_id;
  if found then
    if l.tipo<>p_tipo or l.cantidad<>p_cantidad or l.nombre<>nombre_lote then raise exception 'LOTE_DATOS_DISTINTOS'; end if;
  else
    insert into public.lotes_fabricacion_v2(id,tipo,nombre,cantidad) values(p_id,p_tipo,nombre_lote,p_cantidad);
    for i in 1..p_cantidad loop
      insert into public.codigos_fisicos(codigo,tipo,lote,lote_id) values(public.generar_codigo(),p_tipo,nombre_lote,p_id);
    end loop;
  end if;
  return public.admin_lote_codigos_v2(p_id);
end $$;
create function public.admin_listar_lotes_v2(p_antes timestamptz default null,p_id_antes uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return coalesce((select jsonb_agg(to_jsonb(l) order by l.creado_en desc,l.id desc) from (
    select * from public.lotes_fabricacion_v2 where p_antes is null or (creado_en,id)<(p_antes,p_id_antes)
    order by creado_en desc,id desc limit 50
  ) l),'[]'::jsonb);
end $$;
revoke all on function public.admin_lote_codigos_v2(uuid),public.admin_generar_lote_v2(uuid,text,integer,text),
  public.admin_listar_lotes_v2(timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.admin_lote_codigos_v2(uuid),public.admin_generar_lote_v2(uuid,text,integer,text),
  public.admin_listar_lotes_v2(timestamptz,uuid) to authenticated;
-- El panel anterior también deja un lote recuperable, aunque no puede
-- identificar un reintento sin el UUID que aporta el panel nuevo.
create or replace function public.admin_generar_codigos(p_tipo text,p_cantidad int,p_lote text default '')
returns setof text language plpgsql security definer set search_path='' as $$
declare resultado jsonb;
begin
  resultado:=public.admin_generar_lote_v2(gen_random_uuid(),p_tipo,p_cantidad,p_lote);
  return query select jsonb_array_elements_text(resultado->'codigos');
end $$;
commit;
