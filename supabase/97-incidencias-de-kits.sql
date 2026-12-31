-- 97: resolver incidencias de los kits desde el panel.
--   · Se ve en qué cuenta está cada kit y se puede pasar a otra. Solo cambia de cuenta el kit: las piezas activadas siguen donde están.
--   · Cada caja guarda su historial (ventas, claves, cambios, piezas) y las notas que se apunten. Sin datos personales.
--   · Antes de usar la clave de un kit sin estrenar, la web pregunta si debe quedarse en esa cuenta (clave_de_kit_nuevo_v2).
--   · Las funciones son las de los SQL 77 y 83 con eso añadido.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 96 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='avisos' and column_name='pieza_forma') then raise exception 'Falta el SQL 96'; end if;
end $$;
create table if not exists public.historial_cajas_v2(
  id bigint generated always as identity primary key, caja_id uuid not null references public.cajas_v2(id) on delete cascade,
  creado_en timestamptz not null default now(), hecho text not null, nota text not null default '' check(char_length(nota)<=300));
create index if not exists historial_cajas_idx on public.historial_cajas_v2(caja_id);
alter table public.historial_cajas_v2 enable row level security;
revoke all on public.historial_cajas_v2 from public,anon,authenticated;

create or replace function public.admin_caja_v2(p_id uuid,p_accion text,p_texto text default '') returns text
language plpgsql security definer set search_path='' as $$
declare c public.cajas_v2; s text:=''; quien uuid; nota text:=left(btrim(coalesce(p_texto,'')),300);
begin
  perform pg_advisory_xact_lock(hashtextextended('cajas',0));   -- de una en una (SQL 86)
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  select * into c from public.cajas_v2 where id=p_id for update;
  if not found then raise exception 'DATOS_NO_VALIDOS'; end if;
  case p_accion
    when 'vender' then
      if btrim(coalesce(p_texto,''))='' then raise exception 'FALTA_PEDIDO'; end if;
      update public.cajas_v2 set entregada_en=coalesce(entregada_en,now()),referencia=left(btrim(p_texto),80) where id=p_id;
    when 'entregar' then update public.cajas_v2 set entregada_en=coalesce(entregada_en,now()),enviada_en=coalesce(enviada_en,now()) where id=p_id;
    when 'no_enviada' then update public.cajas_v2 set enviada_en=null where id=p_id;
    when 'no_entregada' then
      if exists(select 1 from public.piezas_caja_v2 where caja_id=p_id) then raise exception 'CAJA_EN_USO'; end if;
      update public.cajas_v2 set entregada_en=null,enviada_en=null,referencia='' where id=p_id;
    when 'anular' then update public.cajas_v2 set anulada_en=coalesce(anulada_en,now()) where id=p_id;
    when 'recuperar' then update public.cajas_v2 set anulada_en=null where id=p_id;
    when 'clave' then s:=public.clave_nueva_v2(); update public.cajas_v2 set huella=public.huella_clave_v2(s) where id=p_id;
    when 'pedido' then update public.cajas_v2 set referencia=left(btrim(coalesce(p_texto,'')),80) where id=p_id;
    when 'retirar' then
      update public.cajas_v2 set anulada_en=coalesce(anulada_en,now()) where id=p_id;
      update public.codigos_fisicos f set revocado_en=now(),liberado_en=null from public.piezas_caja_v2 p where p.caja_id=p_id and f.codigo=p.codigo and f.revocado_en is null;
    when 'cuenta' then   -- pasa las ventajas del kit; las piezas activadas se quedan donde están
      if not c.es_kit then raise exception 'SIN_KIT'; end if;
      if c.anulada_en is not null then raise exception 'CAJA_ANULADA'; end if;
      if not exists(select 1 from public.piezas_caja_v2 where caja_id=p_id) then raise exception 'KIT_SIN_ESTRENAR'; end if;
      select u.id into quien from auth.users u join public.propietarios p on p.id=u.id where lower(u.email)=lower(nota) and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false);
      if quien is null then raise exception 'CUENTA_NO_ENCONTRADA'; end if;
      if quien=c.usuario_id then raise exception 'YA_ES_SU_KIT'; end if;
      update public.cajas_v2 set usuario_id=quien where id=p_id;
    when 'nota' then if nota='' then raise exception 'DATOS_NO_VALIDOS'; end if;
    else raise exception 'DATOS_NO_VALIDOS';
  end case;
  -- El email no se copia: la cuenta actual se ve en la caja
  insert into public.historial_cajas_v2(caja_id,hecho,nota) values(p_id,p_accion,case when p_accion in ('nota','pedido','vender') then nota else '' end);
  return s;
end $$;

create or replace function public.admin_cajas_v2(p_buscar text default '',p_estado text default 'todas',p_antes integer default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b text:=lower(btrim(coalesce(p_buscar,'')));
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return jsonb_build_object('stock',public.piezas_libres_v2(),'cifras',(select coalesce(jsonb_object_agg(e,n),'{}'::jsonb) from (select public.estado_caja_v2(c) e,count(*) n from public.cajas_v2 c group by 1) x),
    'cajas',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'numero',c.numero,'placas',c.placas,'tarjetas',c.tarjetas,'carteles',c.carteles,
      'referencia',c.referencia,'es_kit',c.es_kit,'enviada_en',c.enviada_en,'creada_en',c.creada_en,'entregada_en',c.entregada_en,'estado',public.estado_caja_v2(c),
      'cuenta',(select u.email from auth.users u where u.id=c.usuario_id),
      'historial',(select coalesce(jsonb_agg(jsonb_build_object('cuando',h.creado_en,'hecho',h.hecho,'nota',h.nota) order by h.id desc),'[]'::jsonb) from public.historial_cajas_v2 h where h.caja_id=c.id),
      'piezas',(select coalesce(jsonb_agg(jsonb_build_object('codigo',f.codigo,'tipo',f.tipo,'activa',f.revocado_en is null,'cuenta',u.email) order by p.usada_en),'[]'::jsonb)
        from public.piezas_caja_v2 p join public.codigos_fisicos f on f.codigo=p.codigo left join auth.users u on u.id=p.usuario_id where p.caja_id=c.id)) order by c.numero desc)
    from (select k.* from public.cajas_v2 k where (p_antes is null or k.numero<p_antes) and (p_estado='todas' or public.estado_caja_v2(k)=p_estado)
      and (b='' or k.numero::text=ltrim(b,'#') or strpos(lower(k.referencia),b)>0 or k.huella=public.huella_clave_v2(b)
        or exists(select 1 from auth.users u where u.id=k.usuario_id and strpos(lower(u.email),b)>0)
        or exists(select 1 from public.piezas_caja_v2 p left join auth.users u on u.id=p.usuario_id where p.caja_id=k.id and (lower(p.codigo)=b or strpos(lower(u.email),b)>0)))
      order by k.numero desc limit 30) c),'[]'::jsonb));
end $$;

create or replace function public.admin_cambiar_pieza_v2(p_codigo text,p_accion text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos; de_caja uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('cajas',0));   -- de una en una (SQL 86)
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(btrim(p_codigo)) for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  select caja_id into de_caja from public.piezas_caja_v2 where codigo=f.codigo;
  if p_accion='desactivar' then
    update public.codigos_fisicos set activado_en=coalesce(activado_en,now()),revocado_en=coalesce(revocado_en,now()),liberado_en=null where codigo=f.codigo;
  elsif p_accion='reactivar' then
    perform 1 from public.cajas_v2 c join public.piezas_caja_v2 p on p.caja_id=c.id where p.codigo=f.codigo for update of c;
    if not (public.admin_pieza_v2(f.codigo)->>'reactivable')::boolean then raise exception 'NO_REACTIVABLE'; end if;
    update public.codigos_fisicos set revocado_en=null where codigo=f.codigo;
  elsif p_accion='como_nueva' then
    update public.codigos_fisicos set activado_en=null,usuario_id=null,mascota_id=null,revocado_en=null,liberado_en=null where codigo=f.codigo;
    delete from public.piezas_caja_v2 where codigo=f.codigo;
  else raise exception 'DATOS_NO_VALIDOS'; end if;
  if de_caja is not null then insert into public.historial_cajas_v2(caja_id,hecho,nota) values(de_caja,p_accion,f.codigo); end if;
  return public.admin_pieza_v2(f.codigo);
end $$;

-- ¿Es la clave de un kit que todavía no está en ninguna cuenta? No activa nada. Si no lo es, no dice por qué.
create or replace function public.clave_de_kit_nuevo_v2(p_clave text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null
    and (select count(*) from public.fallos_activacion_v2 where usuario_id=auth.uid() and creado_en>now()-interval '1 hour')<10
    and exists(select 1 from public.cajas_v2 c where c.huella=public.huella_clave_v2(p_clave) and c.es_kit and c.usuario_id is null
      and c.entregada_en is not null and c.anulada_en is null); $$;
revoke all on function public.clave_de_kit_nuevo_v2(text) from public,anon,authenticated;
grant execute on function public.clave_de_kit_nuevo_v2(text) to authenticated;
commit;

-- Para volver atrás: repetir admin_caja_v2 y admin_cajas_v2 del SQL 83 y admin_cambiar_pieza_v2 del 77; drop function public.clave_de_kit_nuevo_v2(text); drop table public.historial_cajas_v2.
