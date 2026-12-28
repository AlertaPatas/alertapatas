-- 86: un cartel nunca avisa de la casa equivocada, y las piezas del kit se activan de una vez.
--   · Activar un cartel y decir en qué casa está es una sola operación: o se guarda todo o nada.
--   · Si un cartel desactivado vuelve a funcionar y su casa ya no existe, sigue avisando, pero la alerta no nombra
--     ninguna casa hasta que su dueño elija una. Antes pasaba a ser de la primera sin decir nada.
--   · El nombre y las mascotas de cada casa se comprueban también aquí, no solo en la página.
--   · Las operaciones a la vez sobre un cartel, una casa o una caja siguen siempre el mismo orden: no se bloquean entre sí.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 85 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.admin_vender_v2(boolean,integer,integer,integer,text,integer)') is null then raise exception 'Aplica primero el SQL 83'; end if;
end $$;

-- ============ 1. Cartel de una casa que ya no existe ============
alter table public.codigos_fisicos add column if not exists casa_pendiente boolean not null default false;   -- falta que su dueño diga dónde está
create or replace function public.soltar_casa_v2() returns trigger language plpgsql set search_path='' as $$
begin new.casa_id:=null; new.casa_pendiente:=false; return new; end $$;
drop trigger if exists al_cambiar_dueno_soltar_casa_v2 on public.codigos_fisicos;
create trigger al_cambiar_dueno_soltar_casa_v2 before update on public.codigos_fisicos
  for each row when (old.usuario_id is distinct from new.usuario_id and (new.casa_id is not null or new.casa_pendiente)) execute function public.soltar_casa_v2();

-- Igual que en el SQL 81. Un cartel sin casa elegida avisa a su dueño, sin decir que es la primera.
create or replace function public.cartel_destino_v2(p_codigo text) returns table(propietario_id uuid,casa_id uuid,nombre text)
language sql stable security definer set search_path='' as $$
  with c as (select public.codigo_real(p_codigo,'cartel') codigo,
    exists(select 1 from public.codigos_fisicos f where f.codigo=upper(p_codigo) and f.casa_pendiente) pendiente)
  select p.id,null::uuid,case when not c.pendiente and exists(select 1 from public.casas_v2 h where h.propietario_id=p.id) then p.cartel_nombre end
    from public.propietarios p,c where p.codigo_cartel=c.codigo and p.cartel_qr<>'ninguno'
  union all
  select h.propietario_id,h.id,h.nombre from c join public.casas_v2 h on h.codigo=c.codigo
    join public.propietarios p on p.id=h.propietario_id and p.cartel_qr<>'ninguno'; $$;

create or replace function public.ver_cartel(p_codigo text)
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'mostrar', p.cartel_qr,
    'mascotas', case when p.cartel_qr = 'cuidados' and not exists (select 1 from public.codigos_fisicos f where f.codigo = upper(p_codigo) and f.casa_pendiente) then coalesce((
      select jsonb_agg(jsonb_build_object(
        'nombre', m.nombre, 'especie', m.especie,
        'datos', (select coalesce(jsonb_agg(jsonb_build_object('campo', c, 'valor', to_jsonb(m) ->> c)), '[]'::jsonb)
                  from unnest(array['alergias', 'medicacion', 'dieta', 'cuidados', 'veterinario_nombre', 'veterinario_telefono']) c
                  where m.visibilidad ->> c = 'todos' and coalesce(to_jsonb(m) ->> c, '') <> '')) order by m.creado_en)
      from public.mascotas m
      -- La lista solo quita: nunca enseña una mascota que no sea de esta cuenta.
      where (case when h.id is null then p.cartel_mascotas is null or m.id = any(p.cartel_mascotas) else m.id = any(h.mascotas) end)
        and (m.propietario_id = p.id
          or exists (select 1 from public.mascota_propietarios x where x.mascota_id = m.id and x.usuario_id = p.id))), '[]'::jsonb)
    else '[]'::jsonb end)
  from public.cartel_destino_v2(p_codigo) d join public.propietarios p on p.id = d.propietario_id
    left join public.casas_v2 h on h.id = d.casa_id;
$$;

-- Quien nunca eligió mascotas enseña todas. Se deja escrito cuáles son hoy: las que añada después no saldrán sin elegirlas.
update public.propietarios p set cartel_mascotas=x.ids from (select p2.id,array_agg(m.id order by m.creado_en) ids from public.propietarios p2
    join public.mascotas m on m.propietario_id=p2.id or exists(select 1 from public.mascota_propietarios c where c.mascota_id=m.id and c.usuario_id=p2.id)
    where p2.cartel_qr='cuidados' and p2.cartel_mascotas is null group by p2.id) x where p.id=x.id;

-- ============ 2. El mismo orden siempre: cartel, cuenta y casa ============
create or replace function public.eliminar_casa_v2(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare h public.casas_v2;
begin
  perform 1 from public.codigos_fisicos where casa_id=p_id and usuario_id=auth.uid() order by codigo for update;
  perform 1 from public.propietarios where id=auth.uid() for update;
  select * into h from public.casas_v2 where id=p_id and propietario_id=auth.uid() for update;
  if not found then return; end if;
  if exists(select 1 from public.codigos_fisicos where casa_id=h.id and revocado_en is null) then raise exception 'CASA_CON_CARTEL'; end if;
  insert into public.codigos_digitales_retirados_v2(codigo,tipo,objetivo) values(h.codigo,'cartel',h.id) on conflict do nothing;
  update public.codigos_fisicos set casa_pendiente=true where casa_id=h.id;   -- por si algún día se vuelve a activar
  delete from public.casas_v2 where id=h.id;
end $$;

create or replace function public.asignar_cartel_casa_v2(p_codigo text,p_casa uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform 1 from public.codigos_fisicos where codigo=upper(p_codigo) and tipo='cartel' and usuario_id=auth.uid() and activado_en is not null and revocado_en is null for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  perform 1 from public.propietarios where id=auth.uid() for update;   -- el mismo turno que al eliminar una casa
  if p_casa is not null and not exists(select 1 from public.casas_v2 where id=p_casa and propietario_id=auth.uid()) then raise exception 'CASA_NO_VALIDA'; end if;
  update public.codigos_fisicos set casa_id=p_casa,casa_pendiente=false where codigo=upper(p_codigo);
end $$;

-- Como antes, pero cada QR anterior recuerda su casa: el de otra casa ya no se da por cambiado.
create or replace function public.rotar_qr_casa_v2(p_casa uuid,p_anterior text) returns text
language plpgsql security definer set search_path='' as $$
declare h public.casas_v2; nuevo text;
begin
  select * into h from public.casas_v2 where id=p_casa and propietario_id=auth.uid() for update;
  if not found or p_anterior is null then raise exception 'QR_NO_DISPONIBLE'; end if;
  if h.codigo<>p_anterior then
    if exists(select 1 from public.codigos_digitales_retirados_v2 where codigo=p_anterior and tipo='cartel' and objetivo=h.id) then return h.codigo; end if;
    raise exception 'QR_CAMBIO';
  end if;
  nuevo:=public.generar_codigo();
  insert into public.codigos_digitales_retirados_v2(codigo,tipo,objetivo) values(h.codigo,'cartel',h.id);
  update public.casas_v2 set codigo=nuevo where id=h.id;
  return nuevo;
end $$;

-- ============ 3. Nombre único y mascotas propias, se guarde por donde se guarde ============
create or replace function public.validar_casa_v2() returns trigger
language plpgsql security definer set search_path='' as $$
declare mias uuid[];
begin
  perform pg_advisory_xact_lock(hashtextextended('casas:'||new.propietario_id::text,0));
  new.nombre:=btrim(new.nombre);
  if (tg_op='INSERT' or new.nombre is distinct from old.nombre) and (
    exists(select 1 from public.casas_v2 x where x.propietario_id=new.propietario_id and x.id<>new.id and lower(x.nombre)=lower(new.nombre))
    or exists(select 1 from public.propietarios p where p.id=new.propietario_id and lower(p.cartel_nombre)=lower(new.nombre))) then raise exception 'CASA_REPETIDA'; end if;
  if auth.uid()=new.propietario_id and (tg_op='INSERT' or new.mascotas is distinct from old.mascotas) then
    select array_agg(x order by n) into mias from (select x,min(n) n from unnest(new.mascotas) with ordinality u(x,n) where x is not null group by x) y where public.es_mi_mascota(x::text);
    if mias is null then raise exception 'CASA_SIN_MASCOTAS'; end if;
    new.mascotas:=mias;
  end if;
  return new;
end $$;
drop trigger if exists al_guardar_casa_v2 on public.casas_v2;
create trigger al_guardar_casa_v2 before insert or update of nombre,mascotas on public.casas_v2 for each row execute function public.validar_casa_v2();

create or replace function public.validar_primera_casa_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('casas:'||new.id::text,0));
  if exists(select 1 from public.casas_v2 x where x.propietario_id=new.id and lower(x.nombre)=lower(btrim(new.cartel_nombre))) then raise exception 'CASA_REPETIDA'; end if;
  return new;
end $$;
drop trigger if exists al_nombrar_primera_casa_v2 on public.propietarios;
create trigger al_nombrar_primera_casa_v2 before update of cartel_nombre on public.propietarios for each row
  when (new.cartel_nombre is not null and new.cartel_nombre is distinct from old.cartel_nombre) execute function public.validar_primera_casa_v2();

-- ============ 4. Activar un cartel con su casa ============
-- p_destino: 'unica' (no se ha preguntado), 'primera', 'casa' (p_casa ya existe) o 'nueva' (p_casa es el identificador que pone la página).
-- Devuelve lo mismo que activar_producto_v2. Repetirla entera no activa otra pieza ni crea otra casa.
create or replace function public.activar_cartel_v2(p_codigo text,p_clave text,p_destino text,p_casa uuid default null,
  p_nombre text default null,p_nombre_primera text default null,p_mascotas uuid[] default null) returns text
language plpgsql security definer set search_path='' as $$
declare r text; yo uuid:=auth.uid();
begin
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  if p_destino is null or p_destino not in ('unica','primera','casa','nueva') or (p_destino in ('casa','nueva'))<>(p_casa is not null) then raise exception 'CASA_NO_VALIDA'; end if;
  if not exists(select 1 from public.codigos_fisicos where codigo=upper(p_codigo) and tipo='cartel') then raise exception 'CODIGO_NO_VALIDO'; end if;
  r:=public.activar_producto_v2(p_codigo,p_clave,null);
  if r<>'activado' then return r; end if;
  -- Desde aquí, cualquier error deshace también la activación: la clave no se gasta.
  if p_destino='unica' and exists(select 1 from public.casas_v2 where propietario_id=yo) then raise exception 'ELIGE_CASA'; end if;
  if p_destino='nueva' then perform public.anadir_casa_v2(p_casa,p_nombre,p_mascotas,p_nombre_primera); end if;
  perform public.asignar_cartel_casa_v2(p_codigo,p_casa);
  return 'activado';
end $$;

-- ============ 5. Cajas y piezas, de una en una ============
-- Activar, retirar una caja y cambiar una pieza esperan su turno: nunca se quedan esperándose.
do $$ declare f text; d text; begin
  foreach f in array array['public.activar_producto_v2(text,text,uuid)','public.admin_caja_v2(uuid,text,text)','public.admin_cambiar_pieza_v2(text,text)'] loop
    d:=replace(pg_get_functiondef(f::regprocedure),chr(13),'');   -- lo pegado desde el navegador guarda los saltos de línea de otra forma
    if position('''cajas''' in d)=0 then
      d:=regexp_replace(d,'\nbegin\n',E'\nbegin\n  perform pg_advisory_xact_lock(hashtextextended(''cajas'',0));\n');
      if position('''cajas''' in d)=0 then raise exception 'No se ha podido cambiar %',f; end if;
      execute d;
    end if;
  end loop;
end $$;

create or replace function public.admin_pieza_v2(p_codigo text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return (select jsonb_build_object('codigo',f.codigo,'tipo',f.tipo,'lote',f.lote,'cuenta',u.email,'caja',c.numero,'activado_en',f.activado_en,'falta_casa',f.casa_pendiente,
    'estado',case when f.revocado_en is not null then 'desactivada' when f.liberado_en is not null then 'sin_mascota' when f.activado_en is not null then 'activa' else 'nueva' end,
    'reactivable',f.revocado_en is not null and f.usuario_id is not null and (f.tipo<>'placa' or f.mascota_id is not null) and (c.id is null or public.huecos_caja_v2(c.id,f.tipo)>0))
    from public.codigos_fisicos f left join public.piezas_caja_v2 p on p.codigo=f.codigo left join public.cajas_v2 c on c.id=p.caja_id left join auth.users u on u.id=f.usuario_id
    where f.codigo=upper(btrim(p_codigo)));
end $$;

revoke all on function public.validar_casa_v2(),public.validar_primera_casa_v2(),public.activar_cartel_v2(text,text,text,uuid,text,text,uuid[]) from public,anon,authenticated;
grant execute on function public.activar_cartel_v2(text,text,text,uuid,text,text,uuid[]) to authenticated;
commit;

-- Para volver atrás: repetir el SQL 81, activar_producto_v2 y las de administración del 77 y admin_caja_v2 del 83. La columna puede quedarse.
