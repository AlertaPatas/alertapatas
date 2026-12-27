-- 77: activar un producto físico pide una clave que no está en su QR. Una sola clave por caja.
--   · Antes bastaba con conocer el código público del QR para quedarse un producto sin estrenar.
--   · Cada caja (un kit, un kit con complementos o una pieza suelta) lleva una clave aleatoria y un número de piezas de cada tipo.
--     La clave activa ese número de piezas y ninguna más. No hace falta apuntar qué piezas van en cada caja.
--   · La clave se escribe una vez: quien ya la usó activa el resto de su caja sin repetirla. Otra persona de la casa puede usar la misma.
--   · Solo vale si la caja está entregada y no anulada. Aquí solo se guarda la huella de la clave.
--   · Una pieza desactivada deja libre su hueco: así se cambia una defectuosa o perdida sin otra clave.
--   · Lo ya activado sigue igual, y volver a poner una placa que retiraste tú no pide clave.
-- No fabrica nada ni crea cajas. Se pega entero en Supabase, SQL Editor, DESPUÉS del 75 y ANTES de publicar la web
-- (no depende del 76). Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.detalles_avisos_v2(uuid[])') is null then raise exception 'Aplica primero el SQL 75'; end if;
end $$;

create table if not exists public.cajas_v2(
  id uuid primary key default gen_random_uuid(),
  numero integer generated always as identity unique,
  huella text not null unique,
  placas smallint not null check(placas between 0 and 20),
  tarjetas smallint not null check(tarjetas between 0 and 20),   -- cada tarjeta y cada llavero cuentan por separado
  carteles smallint not null check(carteles between 0 and 20),
  referencia text not null default '' check(char_length(referencia)<=80),
  creada_en timestamptz not null default now(), entregada_en timestamptz, anulada_en timestamptz,
  check(placas+tarjetas+carteles>0)
);
create table if not exists public.piezas_caja_v2(
  codigo text primary key references public.codigos_fisicos(codigo) on delete cascade,
  caja_id uuid not null references public.cajas_v2(id) on delete cascade,
  usuario_id uuid references public.propietarios(id) on delete set null,
  usada_en timestamptz not null default now()
);
create index if not exists piezas_caja_caja_idx on public.piezas_caja_v2(caja_id);
create index if not exists piezas_caja_usuario_idx on public.piezas_caja_v2(usuario_id);
create table if not exists public.fallos_activacion_v2(
  id bigint generated always as identity primary key,
  usuario_id uuid not null references public.propietarios(id) on delete cascade, creado_en timestamptz not null default now());
create index if not exists fallos_activacion_idx on public.fallos_activacion_v2(usuario_id,creado_en);
alter table public.cajas_v2 enable row level security;
alter table public.piezas_caja_v2 enable row level security;
alter table public.fallos_activacion_v2 enable row level security;
revoke all on public.cajas_v2,public.piezas_caja_v2,public.fallos_activacion_v2 from public,anon,authenticated;

-- Se escribe a mano: da igual en mayúsculas, con espacios o con guiones.
create or replace function public.huella_clave_v2(p_clave text) returns text
language sql immutable set search_path='' as $$
  select encode(extensions.digest('caja:'||regexp_replace(upper(p_clave),'[^A-Z0-9]','','g'),'sha256'),'hex'); $$;
create or replace function public.clave_nueva_v2() returns text
language plpgsql volatile set search_path='' as $$
declare letras constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; b bytea:=extensions.gen_random_bytes(12); s text:='';
begin
  for i in 0..11 loop s:=s||substr(letras,(get_byte(b,i)%32)+1,1)||case when i in (3,7) then '-' else '' end; end loop;
  return s;
end $$;
-- Piezas de un tipo que quedan por activar en una caja. Las desactivadas no ocupan hueco.
create or replace function public.huecos_caja_v2(p_caja uuid,p_tipo text) returns integer
language sql stable security definer set search_path='' as $$
  select (case p_tipo when 'placa' then c.placas when 'tarjeta' then c.tarjetas when 'cartel' then c.carteles else 0 end
    -(select count(*) from public.piezas_caja_v2 p join public.codigos_fisicos f on f.codigo=p.codigo
      where p.caja_id=c.id and f.tipo=p_tipo and f.revocado_en is null))::integer from public.cajas_v2 c where c.id=p_caja; $$;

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

-- Lo que le queda por activar, sin volver a escribir la clave, a quien ya usó una.
create or replace function public.pendientes_caja_v2() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_object_agg(t,(select coalesce(sum(greatest(public.huecos_caja_v2(c.id,t),0)),0) from public.cajas_v2 c
    where c.entregada_en is not null and c.anulada_en is null
      and exists(select 1 from public.piezas_caja_v2 p where p.caja_id=c.id and p.usuario_id=(select auth.uid()))))
  from unnest(array['placa','tarjeta','cartel']) t; $$;

-- Devuelve «activado», «falta_clave», «no_valida», «completa», «espera» o «elige_mascota». Lanzar un error borraría la cuenta de fallos.
create or replace function public.activar_producto_v2(p_codigo text,p_clave text,p_mascota uuid default null) returns text
language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos; c public.cajas_v2; yo uuid:=auth.uid(); con_clave boolean:=btrim(coalesce(p_clave,''))<>'';
begin
  if yo is null or not exists(select 1 from auth.users where id=yo and email_confirmed_at is not null and not coalesce(is_anonymous,false))
    then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform pg_advisory_xact_lock(hashtextextended('activar:'||yo::text,0));
  if (select count(*) from public.fallos_activacion_v2 where usuario_id=yo and creado_en>now()-interval '1 hour')>=10 then return 'espera'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(p_codigo) for update;
  if f.activado_en is not null and f.revocado_en is null and f.liberado_en is null and f.usuario_id=yo and f.mascota_id is not distinct from p_mascota
    and exists(select 1 from public.piezas_caja_v2 where codigo=f.codigo and usuario_id=yo) then return 'activado'; end if;   -- la misma persona repite
  if con_clave then
    select * into c from public.cajas_v2 where huella=public.huella_clave_v2(p_clave) for update;
  else
    select k.* into c from public.cajas_v2 k where k.entregada_en is not null and k.anulada_en is null
      and exists(select 1 from public.piezas_caja_v2 p where p.caja_id=k.id and p.usuario_id=yo)
      and public.huecos_caja_v2(k.id,f.tipo)>0 order by k.numero limit 1 for update;
    if c.id is null then return 'falta_clave'; end if;
  end if;
  if f.codigo is null or c.id is null or c.entregada_en is null or c.anulada_en is not null or f.activado_en is not null or f.revocado_en is not null then
    insert into public.fallos_activacion_v2(usuario_id) values(yo);
    return 'no_valida';
  end if;
  if public.huecos_caja_v2(c.id,f.tipo)<1 then return 'completa'; end if;
  if f.tipo='placa' then
    perform 1 from public.mascotas where id=p_mascota for share;
    if not found or not public.es_mi_mascota(p_mascota::text) then return 'elige_mascota'; end if;
  elsif p_mascota is not null then return 'elige_mascota'; end if;
  update public.codigos_fisicos set activado_en=now(),usuario_id=yo,mascota_id=p_mascota where codigo=f.codigo;
  insert into public.piezas_caja_v2(codigo,caja_id,usuario_id) values(f.codigo,c.id,yo)
    on conflict(codigo) do update set caja_id=excluded.caja_id,usuario_id=excluded.usuario_id,usada_en=now();
  return 'activado';
end $$;

-- ============ Panel: cajas (solo administración) ============
-- La clave se ve UNA vez, al crear la caja. Si se pierde, se pide otra y la anterior deja de valer.
create or replace function public.admin_crear_cajas_v2(p_cuantas integer,p_placas integer,p_tarjetas integer,p_carteles integer,p_referencia text default '',p_entregada boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s text; n integer; i_d uuid; salida jsonb:='[]'::jsonb;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_cuantas is null or p_cuantas not between 1 and 100 or least(p_placas,p_tarjetas,p_carteles)<0 or greatest(p_placas,p_tarjetas,p_carteles)>20
    or coalesce(p_placas+p_tarjetas+p_carteles,0)<1 then raise exception 'DATOS_NO_VALIDOS'; end if;
  for i in 1..p_cuantas loop
    s:=public.clave_nueva_v2();
    insert into public.cajas_v2(huella,placas,tarjetas,carteles,referencia,entregada_en)
      values(public.huella_clave_v2(s),p_placas,p_tarjetas,p_carteles,left(btrim(coalesce(p_referencia,'')),80),case when p_entregada then now() end) returning id,numero into i_d,n;
    salida:=salida||jsonb_build_object('id',i_d,'numero',n,'clave',s,'placas',p_placas,'tarjetas',p_tarjetas,'carteles',p_carteles);
  end loop;
  return salida;
end $$;

create or replace function public.estado_caja_v2(c public.cajas_v2) returns text
language sql stable security definer set search_path='' as $$
  select case when c.anulada_en is not null then 'anulada' when c.entregada_en is null then 'preparada'
    when not exists(select 1 from public.piezas_caja_v2 where caja_id=c.id) then 'entregada'
    when public.huecos_caja_v2(c.id,'placa')+public.huecos_caja_v2(c.id,'tarjeta')+public.huecos_caja_v2(c.id,'cartel')>0 then 'empezada' else 'completa' end; $$;

-- Busca por número, pedido, código de una pieza, correo de la cuenta o la propia clave.
create or replace function public.admin_cajas_v2(p_buscar text default '',p_estado text default 'todas',p_antes integer default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare b text:=lower(btrim(coalesce(p_buscar,'')));
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return jsonb_build_object('cifras',(select coalesce(jsonb_object_agg(e,n),'{}'::jsonb) from (select public.estado_caja_v2(c) e,count(*) n from public.cajas_v2 c group by 1) x),
    'cajas',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'numero',c.numero,'placas',c.placas,'tarjetas',c.tarjetas,'carteles',c.carteles,
      'referencia',c.referencia,'creada_en',c.creada_en,'entregada_en',c.entregada_en,'estado',public.estado_caja_v2(c),
      'piezas',(select coalesce(jsonb_agg(jsonb_build_object('codigo',f.codigo,'tipo',f.tipo,'activa',f.revocado_en is null,'cuenta',u.email) order by p.usada_en),'[]'::jsonb)
        from public.piezas_caja_v2 p join public.codigos_fisicos f on f.codigo=p.codigo left join auth.users u on u.id=p.usuario_id where p.caja_id=c.id)) order by c.numero desc)
    from (select k.* from public.cajas_v2 k where (p_antes is null or k.numero<p_antes) and (p_estado='todas' or public.estado_caja_v2(k)=p_estado)
      and (b='' or k.numero::text=ltrim(b,'#') or strpos(lower(k.referencia),b)>0 or k.huella=public.huella_clave_v2(b)
        or exists(select 1 from public.piezas_caja_v2 p left join auth.users u on u.id=p.usuario_id where p.caja_id=k.id and (lower(p.codigo)=b or strpos(lower(u.email),b)>0)))
      order by k.numero desc limit 30) c),'[]'::jsonb));
end $$;

-- entregar, no_entregada, anular, recuperar, clave (devuelve la nueva), pedido y retirar (anula la caja y desactiva todas sus piezas).
create or replace function public.admin_caja_v2(p_id uuid,p_accion text,p_texto text default '') returns text
language plpgsql security definer set search_path='' as $$
declare c public.cajas_v2; s text:='';
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  select * into c from public.cajas_v2 where id=p_id for update;
  if not found then raise exception 'DATOS_NO_VALIDOS'; end if;
  case p_accion
    when 'entregar' then update public.cajas_v2 set entregada_en=coalesce(entregada_en,now()) where id=p_id;
    when 'no_entregada' then
      if exists(select 1 from public.piezas_caja_v2 where caja_id=p_id) then raise exception 'CAJA_EN_USO'; end if;
      update public.cajas_v2 set entregada_en=null where id=p_id;
    when 'anular' then update public.cajas_v2 set anulada_en=coalesce(anulada_en,now()) where id=p_id;
    when 'recuperar' then update public.cajas_v2 set anulada_en=null where id=p_id;
    when 'clave' then s:=public.clave_nueva_v2(); update public.cajas_v2 set huella=public.huella_clave_v2(s) where id=p_id;
    when 'pedido' then update public.cajas_v2 set referencia=left(btrim(coalesce(p_texto,'')),80) where id=p_id;
    when 'retirar' then
      update public.cajas_v2 set anulada_en=coalesce(anulada_en,now()) where id=p_id;
      update public.codigos_fisicos f set revocado_en=now(),liberado_en=null from public.piezas_caja_v2 p where p.caja_id=p_id and f.codigo=p.codigo and f.revocado_en is null;
    else raise exception 'DATOS_NO_VALIDOS';
  end case;
  return s;
end $$;

-- ============ Panel: una pieza ============
create or replace function public.admin_pieza_v2(p_codigo text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return (select jsonb_build_object('codigo',f.codigo,'tipo',f.tipo,'lote',f.lote,'cuenta',u.email,'caja',c.numero,'activado_en',f.activado_en,
    'estado',case when f.revocado_en is not null then 'desactivada' when f.liberado_en is not null then 'sin_mascota' when f.activado_en is not null then 'activa' else 'nueva' end,
    'reactivable',f.revocado_en is not null and f.usuario_id is not null and (f.tipo<>'placa' or f.mascota_id is not null) and (c.id is null or public.huecos_caja_v2(c.id,f.tipo)>0))
    from public.codigos_fisicos f left join public.piezas_caja_v2 p on p.codigo=f.codigo left join public.cajas_v2 c on c.id=p.caja_id left join auth.users u on u.id=f.usuario_id
    where f.codigo=upper(btrim(p_codigo)));
end $$;

-- desactivar (su QR deja de abrir nada), reactivar (vuelve con la misma cuenta) y como_nueva (sin dueño: pide clave otra vez).
create or replace function public.admin_cambiar_pieza_v2(p_codigo text,p_accion text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare f public.codigos_fisicos;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  select * into f from public.codigos_fisicos where codigo=upper(btrim(p_codigo)) for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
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
  return public.admin_pieza_v2(f.codigo);
end $$;

revoke all on function public.huella_clave_v2(text),public.clave_nueva_v2(),public.huecos_caja_v2(uuid,text),public.estado_caja_v2(public.cajas_v2),public.pendientes_caja_v2(),
  public.activar_producto_v2(text,text,uuid),public.admin_crear_cajas_v2(integer,integer,integer,integer,text,boolean),public.admin_cajas_v2(text,text,integer),
  public.admin_caja_v2(uuid,text,text),public.admin_pieza_v2(text),public.admin_cambiar_pieza_v2(text,text) from public,anon,authenticated;
grant execute on function public.pendientes_caja_v2(),public.activar_producto_v2(text,text,uuid),public.admin_crear_cajas_v2(integer,integer,integer,integer,text,boolean),
  public.admin_cajas_v2(text,text,integer),public.admin_caja_v2(uuid,text,text),public.admin_pieza_v2(text),public.admin_cambiar_pieza_v2(text,text) to authenticated;   -- las de administración lo comprueban dentro
commit;

-- Para volver atrás: repetir la definición de activar_codigo del SQL 55. Las tablas pueden quedarse; no afectan a lo ya activado.
