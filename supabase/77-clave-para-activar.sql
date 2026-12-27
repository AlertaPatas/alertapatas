-- 77: activar un producto físico pide una clave que no está en su QR.
--   · Antes bastaba con conocer el código público del QR para quedarse un producto sin estrenar.
--   · Cada unidad lleva una clave aleatoria de un solo uso, que se entrega aparte. Aquí solo se guarda su huella.
--   · Solo se activa una unidad entregada. Los fallos no dicen si el código existe, si la clave es mala o si ya es de otra persona.
--   · Lo ya activado sigue igual, y volver a poner una placa que retiraste tú no pide clave.
-- No fabrica nada ni crea lotes. Se pega entero en Supabase, SQL Editor, DESPUÉS del 75 y ANTES de publicar la web
-- (no depende del 76). Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.detalles_avisos_v2(uuid[])') is null then raise exception 'Aplica primero el SQL 75'; end if;
end $$;

create table if not exists public.claves_activacion_v2(
  codigo text primary key references public.codigos_fisicos(codigo) on delete cascade,
  huella text not null,
  creada_en timestamptz not null default now(),
  entregada_en timestamptz, referencia text not null default '' check(char_length(referencia)<=80),
  usada_en timestamptz, usada_por uuid references public.propietarios(id) on delete set null,
  anulada_en timestamptz,
  sustituye_a text references public.codigos_fisicos(codigo) on delete set null
);
create index if not exists claves_activacion_usada_idx on public.claves_activacion_v2(usada_por);
create index if not exists claves_activacion_sustituye_idx on public.claves_activacion_v2(sustituye_a);
create table if not exists public.fallos_activacion_v2(
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.propietarios(id) on delete cascade, creado_en timestamptz not null default now());
create index if not exists fallos_activacion_idx on public.fallos_activacion_v2(usuario_id,creado_en);
alter table public.claves_activacion_v2 enable row level security;
alter table public.fallos_activacion_v2 enable row level security;
revoke all on public.claves_activacion_v2,public.fallos_activacion_v2 from public,anon,authenticated;

-- Se escribe a mano: da igual en mayúsculas, con espacios o con guiones.
create or replace function public.huella_clave_v2(p_codigo text,p_clave text) returns text
language sql immutable set search_path='' as $$
  select encode(extensions.digest(upper(p_codigo)||':'||regexp_replace(upper(p_clave),'[^A-Z0-9]','','g'),'sha256'),'hex'); $$;

-- La anterior: solo para volver a poner una placa propia.
CREATE OR REPLACE FUNCTION public.activar_codigo(p_codigo text, p_mascota uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  elsif f.activado_en is not null then raise exception 'YA_ACTIVADO';
  else raise exception 'FALTA_CLAVE'; end if;
  if f.tipo='placa' then
    update public.codigos_fisicos set activado_en=now(),usuario_id=yo,mascota_id=p_mascota,liberado_en=null where codigo=f.codigo;
  else
    update public.codigos_fisicos set activado_en=now(),usuario_id=yo where codigo=f.codigo;
  end if;
  return f.tipo;
end $function$;

-- Devuelve «activado», «no_valida», «espera» o «elige_mascota». Lanzar un error borraría la cuenta de fallos.
create or replace function public.activar_producto_v2(p_codigo text,p_clave text,p_mascota uuid default null) returns text
language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos; k public.claves_activacion_v2; yo uuid:=auth.uid();
begin
  if yo is null or not exists(select 1 from auth.users where id=yo and email_confirmed_at is not null and not coalesce(is_anonymous,false))
    then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform pg_advisory_xact_lock(hashtextextended('activar:'||yo::text,0));
  if (select count(*) from public.fallos_activacion_v2 where usuario_id=yo and creado_en>now()-interval '1 hour')>=10 then return 'espera'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) for update;
  select * into k from public.claves_activacion_v2 where codigo=f.codigo for update;
  if f.codigo is null or k.codigo is null or k.huella<>public.huella_clave_v2(f.codigo,coalesce(p_clave,''))
    or k.entregada_en is null or k.anulada_en is not null or f.revocado_en is not null or f.liberado_en is not null
    or (k.usada_en is not null and (k.usada_por is distinct from yo or f.usuario_id is distinct from yo or f.mascota_id is distinct from p_mascota))
    or (k.usada_en is null and f.activado_en is not null) then
    insert into public.fallos_activacion_v2(usuario_id) values(yo);
    return 'no_valida';
  end if;
  if k.usada_en is not null then return 'activado'; end if;   -- la misma persona repite: ya estaba
  if f.tipo='placa' then
    perform 1 from public.mascotas where id=p_mascota for share;
    if not found or not public.es_mi_mascota(p_mascota::text) then return 'elige_mascota'; end if;
  elsif p_mascota is not null then return 'elige_mascota'; end if;
  update public.codigos_fisicos set activado_en=now(),usuario_id=yo,mascota_id=p_mascota where codigo=f.codigo;
  update public.claves_activacion_v2 set usada_en=now(),usada_por=yo where codigo=f.codigo;
  return 'activado';
end $$;

-- ============ Taller: claves, entrega, retirada y sustitución (solo administración) ============
-- Las claves se ven UNA vez, al crearlas. Si se pierde el archivo, se crean otras y las anteriores dejan de valer.
create or replace function public.admin_crear_claves_v2(p_lote uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare letras constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c record; b bytea; s text; salida jsonb:='[]'::jsonb;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  for c in select f.codigo from public.codigos_fisicos f left join public.claves_activacion_v2 k on k.codigo=f.codigo
      where f.lote_id=p_lote and f.activado_en is null and k.entregada_en is null and k.anulada_en is null order by f.codigo for update of f loop
    b:=extensions.gen_random_bytes(12); s:='';
    for i in 0..11 loop s:=s||substr(letras,(get_byte(b,i)%32)+1,1)||case when i in (3,7) then '-' else '' end; end loop;
    insert into public.claves_activacion_v2(codigo,huella) values(c.codigo,public.huella_clave_v2(c.codigo,s))
      on conflict(codigo) do update set huella=excluded.huella,creada_en=now();
    salida:=salida||jsonb_build_object('codigo',c.codigo,'clave',s);
  end loop;
  return salida;
end $$;

create or replace function public.admin_entregar_v2(p_codigos text[],p_referencia text default '') returns integer
language plpgsql security definer set search_path='' as $$
declare n integer;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  update public.claves_activacion_v2 k set entregada_en=now(),referencia=left(btrim(coalesce(p_referencia,'')),80)
    where k.codigo in (select upper(btrim(x)) from unnest(p_codigos[1:1000]) x) and k.entregada_en is null and k.anulada_en is null;
  get diagnostics n=row_count; return n;
end $$;

-- Pérdida antes de estrenarla, defecto o devolución. Una ya activada se retira como hasta ahora (deja de abrir la ficha).
create or replace function public.admin_retirar_v2(p_codigo text) returns text
language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(btrim(p_codigo)) for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  update public.claves_activacion_v2 set anulada_en=coalesce(anulada_en,now()) where codigo=f.codigo;
  if f.activado_en is not null then
    update public.codigos_fisicos set revocado_en=coalesce(revocado_en,now()) where codigo=f.codigo;
    return 'retirado';
  elsif not exists(select 1 from public.claves_activacion_v2 where codigo=f.codigo) then
    insert into public.claves_activacion_v2(codigo,huella,anulada_en) values(f.codigo,'',now());
  end if;
  return 'anulado';
end $$;

create or replace function public.admin_sustituir_v2(p_anterior text,p_nuevo text,p_referencia text default '') returns void
language plpgsql security definer set search_path='' as $$
declare a public.codigos_fisicos; n public.codigos_fisicos;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  select * into a from public.codigos_fisicos where codigo=upper(btrim(p_anterior));
  select * into n from public.codigos_fisicos where codigo=upper(btrim(p_nuevo));
  if a.codigo is null or n.codigo is null or a.codigo=n.codigo or a.tipo<>n.tipo or n.activado_en is not null
    or not exists(select 1 from public.claves_activacion_v2 where codigo=n.codigo and entregada_en is null and anulada_en is null)
    then raise exception 'SUSTITUCION_NO_VALIDA'; end if;
  perform public.admin_retirar_v2(a.codigo);
  update public.claves_activacion_v2 set entregada_en=now(),referencia=left(btrim(coalesce(p_referencia,'')),80),sustituye_a=a.codigo where codigo=n.codigo;
end $$;

revoke all on function public.huella_clave_v2(text,text),public.activar_producto_v2(text,text,uuid),public.admin_crear_claves_v2(uuid),public.admin_entregar_v2(text[],text),public.admin_retirar_v2(text),public.admin_sustituir_v2(text,text,text) from public,anon,authenticated;
grant execute on function public.activar_producto_v2(text,text,uuid),public.admin_crear_claves_v2(uuid),public.admin_entregar_v2(text[],text),public.admin_retirar_v2(text),public.admin_sustituir_v2(text,text,text) to authenticated;   -- las de administración lo comprueban dentro
commit;

-- Para volver atrás: repetir la definición de activar_codigo del SQL 55. Las tablas pueden quedarse; no afectan a lo ya activado.
