-- 58 · V2: baja recuperable, copia previa y limpieza posterior por Storage API.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.fotos_pendientes_borrado_v2') is null then raise exception 'Aplica primero la migración 57'; end if;
end $$;

create table public.bajas_cuenta_v2 (
  usuario_id uuid primary key,
  trabajador uuid,
  reserva_hasta timestamptz,
  completada_en timestamptz,
  actualizada_en timestamptz not null default now()
);
create table public.recibos_baja_v2 (
  recibo uuid primary key,
  usuario_id uuid not null references public.bajas_cuenta_v2(usuario_id) on delete cascade
);
create table public.copias_baja_v2 (
  usuario_id uuid not null references public.bajas_cuenta_v2(usuario_id) on delete cascade,
  origen text not null,
  destino text not null unique,
  confirmada_en timestamptz,
  primary key(usuario_id,origen)
);
alter table public.bajas_cuenta_v2 enable row level security;
alter table public.copias_baja_v2 enable row level security;
alter table public.recibos_baja_v2 enable row level security;
revoke all on public.bajas_cuenta_v2,public.copias_baja_v2,public.recibos_baja_v2 from public,anon,authenticated;
alter table public.fotos_pendientes_borrado_v2 add column limpiada_en timestamptz;
alter table public.fotos_pendientes_borrado_v2 add column reservada_hasta timestamptz;

-- Mismo bloqueo en altas de fotos y en inicio de baja. Se libera entre
-- lotes. Tras un fallo la cuenta sigue utilizable y puede reintentar.
create function public.puede_subir_foto_v2(p_ruta text)
returns boolean language plpgsql volatile security definer set search_path='' as $$
declare yo uuid:=auth.uid();
begin
  if yo is null or split_part(p_ruta,'/',1)<>yo::text then return false; end if;
  if exists(select 1 from public.bajas_cuenta_v2 b where b.usuario_id=yo and b.reserva_hasta>now() and b.completada_en is null) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('baja-cuenta:'||yo::text,0));
  return exists(select 1 from public.propietarios where id=yo)
    and not exists(select 1 from public.bajas_cuenta_v2 b where b.usuario_id=yo and b.reserva_hasta>now() and b.completada_en is null)
    and not exists(select 1 from public.fotos_pendientes_borrado_v2 q where q.ruta=p_ruta);
end $$;
revoke all on function public.puede_subir_foto_v2(text) from public,anon,authenticated;
grant execute on function public.puede_subir_foto_v2(text) to authenticated;
drop policy "Subir fotos solo con cuenta activa" on storage.objects;
create policy "Subir fotos solo con cuenta activa" on storage.objects as restrictive for insert to authenticated
  with check(bucket_id<>'fotos-mascotas' or public.puede_subir_foto_v2(name));
-- No permitir sobrescribir o mover imágenes por la API de Storage con sesión de usuario.
create policy "No modificar objetos de fotos" on storage.objects as restrictive for update to authenticated
  using(bucket_id<>'fotos-mascotas') with check(bucket_id<>'fotos-mascotas');

-- Para nuevas referencias, serializar con el proceso que traslada las fotos.
create or replace function public.validar_rutas_foto_v2()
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
      or split_part(v_ruta,'/',4)<>'' or not public.puede_subir_foto_v2(v_ruta)
      or not exists(select 1 from storage.objects o where o.bucket_id='fotos-mascotas' and o.name=v_ruta and o.owner_id=yo::text)
      then raise exception 'FOTO_NO_DISPONIBLE'; end if;
  end loop;
  return new;
end $$;

-- El cliente antiguo conserva la baja sin objetos, pero no puede interferir
-- con una operación de servidor que tenga la reserva activa.
create or replace function public.borrar_mi_cuenta()
returns void language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid();
begin
  if yo is null or not exists(select 1 from auth.users where id=yo) then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform pg_advisory_xact_lock(hashtextextended('baja-cuenta:'||yo::text,0));
  if exists(select 1 from public.bajas_cuenta_v2 b where b.usuario_id=yo and b.completada_en is null)
    then raise exception 'BAJA_FOTOS_PENDIENTE'; end if;
  if exists(select 1 from storage.objects o where o.owner_id=yo::text
      or (o.bucket_id='fotos-mascotas' and split_part(o.name,'/',1)=yo::text))
    then raise exception 'BAJA_FOTOS_PENDIENTE'; end if;
  delete from auth.users where id=yo;
end $$;

-- Todas las funciones siguientes son exclusivamente del servidor.
create function public.iniciar_baja_cuenta_v2(p_usuario uuid,p_recibo uuid,p_trabajador uuid)
returns text language plpgsql security definer set search_path='' as $$
declare b public.bajas_cuenta_v2;
begin
  if p_usuario is null or p_recibo is null or p_trabajador is null then raise exception 'BAJA_NO_VALIDA'; end if;
  perform pg_advisory_xact_lock(hashtextextended('baja-cuenta:'||p_usuario::text,0));
  select * into b from public.bajas_cuenta_v2 where usuario_id=p_usuario for update;
  if b.completada_en is not null then return 'completada'; end if;
  if not exists(select 1 from auth.users where id=p_usuario) then raise exception 'BAJA_NO_VALIDA'; end if;
  if b.reserva_hasta>now() and b.trabajador is distinct from p_trabajador then return 'ocupada'; end if;
  insert into public.bajas_cuenta_v2(usuario_id,trabajador,reserva_hasta)
    values(p_usuario,p_trabajador,now()+interval '3 minutes')
    on conflict(usuario_id) do update set trabajador=excluded.trabajador,
      reserva_hasta=excluded.reserva_hasta,actualizada_en=now();
  insert into public.recibos_baja_v2(recibo,usuario_id) values(p_recibo,p_usuario) on conflict(recibo) do nothing;
  if not exists(select 1 from public.recibos_baja_v2 r where r.recibo=p_recibo and r.usuario_id=p_usuario)
    then raise exception 'BAJA_NO_VALIDA'; end if;
  return 'lista';
end $$;

create function public.comprobar_reserva_baja_v2(p_usuario uuid,p_trabajador uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.bajas_cuenta_v2 b where b.usuario_id=p_usuario and b.trabajador=p_trabajador
    and b.reserva_hasta>now() and b.completada_en is null for update;
  if not found then raise exception 'BAJA_RESERVA_CADUCADA'; end if;
end $$;

create function public.planificar_fotos_baja_v2(p_usuario uuid,p_trabajador uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare resultado jsonb;
begin
  perform public.comprobar_reserva_baja_v2(p_usuario,p_trabajador);
  -- No borrar objetos de otros productos, ni rutas incoherentes con su autor.
  if exists(select 1 from storage.objects o
    where (o.owner_id=p_usuario::text or (o.bucket_id='fotos-mascotas' and split_part(o.name,'/',1)=p_usuario::text))
      and (o.bucket_id<>'fotos-mascotas' or (o.owner_id is not null and o.owner_id<>p_usuario::text)))
    then raise exception 'BAJA_OBJETOS_NO_ADMITIDOS'; end if;
  insert into public.copias_baja_v2(usuario_id,origen,destino)
    select p_usuario,o.name,'conservadas/'||gen_random_uuid()||'/'||gen_random_uuid()
      from storage.objects o where o.bucket_id='fotos-mascotas'
      and (o.owner_id=p_usuario::text or split_part(o.name,'/',1)=p_usuario::text)
    on conflict(usuario_id,origen) do nothing;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.origen),'[]'::jsonb) into resultado from (
    select c.origen,c.destino,c.confirmada_en is not null as confirmada,
      exists(select 1 from public.mascotas m where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',c.origen))) as referenciada,
      exists(select 1 from storage.objects o where o.bucket_id='fotos-mascotas' and o.name=c.origen) as origen_existe
    from public.copias_baja_v2 c where c.usuario_id=p_usuario and
      (c.confirmada_en is null or exists(select 1 from storage.objects o where o.bucket_id='fotos-mascotas' and o.name=c.origen))
    order by c.origen limit 5
  ) x;
  return resultado;
end $$;

-- El trabajador solo confirma después de comparar los bytes de ambas copias.
-- Mientras haya referencias a la ruta antigua, jamás autorizar su eliminación.
create function public.confirmar_foto_baja_v2(p_usuario uuid,p_trabajador uuid,p_origen text,p_copia_verificada boolean)
returns void language plpgsql security definer set search_path='' as $$
declare c public.copias_baja_v2; v_ref boolean;
begin
  perform public.comprobar_reserva_baja_v2(p_usuario,p_trabajador);
  select * into c from public.copias_baja_v2 where usuario_id=p_usuario and origen=p_origen for update;
  if not found then raise exception 'BAJA_FOTO_NO_VALIDA'; end if;
  -- Bloquear todas las fichas afectadas y conservar el orden y los metadatos de
  -- todas las fotos, incluso modificaciones concurrentes de descripción.
  perform 1 from public.mascotas m where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',c.origen))
    order by m.id for update;
  v_ref:=exists(select 1 from public.mascotas m where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',c.origen)));
  if v_ref then
    if p_copia_verificada is distinct from true
      or not exists(select 1 from storage.objects o where o.bucket_id='fotos-mascotas' and o.name=c.destino and o.owner_id is null)
      then raise exception 'BAJA_COPIA_NO_VERIFICADA'; end if;
    update public.mascotas m set fotos=(select jsonb_agg(
      case when f->>'ruta'=c.origen then jsonb_set(f,'{ruta}',to_jsonb(c.destino)) else f end order by n)
      from jsonb_array_elements(m.fotos) with ordinality as x(f,n))
      where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',c.origen));
  end if;
  if exists(select 1 from public.mascotas m where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',c.origen)))
    then raise exception 'BAJA_COPIA_NO_VERIFICADA'; end if;
  insert into public.fotos_pendientes_borrado_v2(ruta) values(c.origen)
    on conflict(ruta) do update set retirada_en=now(),limpiada_en=null;
  -- Una copia realizada justo antes de que se retirase la referencia también
  -- debe limpiarse posteriormente, nunca deshacer la edición de la otra persona.
  if not exists(select 1 from public.mascotas m where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',c.destino))) then
    insert into public.fotos_pendientes_borrado_v2(ruta) values(c.destino)
      on conflict(ruta) do update set retirada_en=now(),limpiada_en=null;
  end if;
  update public.copias_baja_v2 set confirmada_en=coalesce(confirmada_en,now()) where usuario_id=p_usuario and origen=p_origen;
end $$;

-- La baja y el recibo se confirman juntos. Las fotos exclusivas se encolan
-- por el disparador de SQL57; las compartidas conservan sus nuevas referencias.
create function public.finalizar_baja_cuenta_v2(p_usuario uuid,p_trabajador uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('baja-cuenta:'||p_usuario::text,0));
  perform public.comprobar_reserva_baja_v2(p_usuario,p_trabajador);
  if exists(select 1 from storage.objects o where o.owner_id=p_usuario::text
       or (o.bucket_id='fotos-mascotas' and split_part(o.name,'/',1)=p_usuario::text))
     or exists(select 1 from public.copias_baja_v2 c where c.usuario_id=p_usuario and c.confirmada_en is null)
    then return false; end if;
  delete from auth.users where id=p_usuario;
  update public.bajas_cuenta_v2 set completada_en=now(),trabajador=null,reserva_hasta=null,actualizada_en=now()
    where usuario_id=p_usuario;
  return true;
end $$;
create function public.soltar_reserva_baja_v2(p_usuario uuid,p_trabajador uuid)
returns void language sql security definer set search_path='' as $$
  update public.bajas_cuenta_v2 set trabajador=null,reserva_hasta=null,actualizada_en=now()
    where usuario_id=p_usuario and trabajador=p_trabajador;
$$;
create function public.recibo_baja_cuenta_v2(p_recibo uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.recibos_baja_v2 r join public.bajas_cuenta_v2 b on b.usuario_id=r.usuario_id
    where r.recibo=p_recibo and b.completada_en is not null and b.completada_en>now()-interval '7 days');
$$;

-- Limpieza diferida: solo rutas expresamente retiradas, sin ninguna referencia.
-- El reservador no borra objetos; el servicio usa Storage API y vuelve a comprobar.
create function public.reservar_limpieza_fotos_v2()
returns text[] language plpgsql security definer set search_path='' as $$
declare rutas text[];
begin
  with lote as (select q.ruta from public.fotos_pendientes_borrado_v2 q
    where q.limpiada_en is null and q.retirada_en<now()-interval '1 hour'
      and (q.reservada_hasta is null or q.reservada_hasta<now())
      and not exists(select 1 from public.mascotas m where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',q.ruta)))
    order by q.retirada_en,q.ruta limit 20 for update skip locked),
  reservadas as (update public.fotos_pendientes_borrado_v2 q set reservada_hasta=now()+interval '5 minutes'
    from lote where q.ruta=lote.ruta returning q.ruta)
  select coalesce(array_agg(ruta),'{}'::text[]) into rutas from reservadas;
  return rutas;
end $$;
create function public.confirmar_limpieza_foto_v2(p_ruta text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from storage.objects o where o.bucket_id='fotos-mascotas' and o.name=p_ruta)
    or exists(select 1 from public.mascotas m where m.fotos @> jsonb_build_array(jsonb_build_object('ruta',p_ruta)))
    then return false; end if;
  update public.fotos_pendientes_borrado_v2 set limpiada_en=now(),reservada_hasta=null where ruta=p_ruta;
  return found;
end $$;
create function public.compactar_bajas_cuenta_v2()
returns void language sql security definer set search_path='' as $$
  delete from public.bajas_cuenta_v2 where completada_en<now()-interval '7 days';
  delete from public.fotos_pendientes_borrado_v2 where limpiada_en<now()-interval '7 days';
$$;

revoke all on function public.iniciar_baja_cuenta_v2(uuid,uuid,uuid),public.comprobar_reserva_baja_v2(uuid,uuid),
 public.planificar_fotos_baja_v2(uuid,uuid),public.confirmar_foto_baja_v2(uuid,uuid,text,boolean),
 public.finalizar_baja_cuenta_v2(uuid,uuid),public.soltar_reserva_baja_v2(uuid,uuid),public.recibo_baja_cuenta_v2(uuid),
 public.reservar_limpieza_fotos_v2(),public.confirmar_limpieza_foto_v2(text),public.compactar_bajas_cuenta_v2()
 from public,anon,authenticated;
grant execute on function public.iniciar_baja_cuenta_v2(uuid,uuid,uuid),
 public.planificar_fotos_baja_v2(uuid,uuid),public.confirmar_foto_baja_v2(uuid,uuid,text,boolean),
 public.finalizar_baja_cuenta_v2(uuid,uuid),public.soltar_reserva_baja_v2(uuid,uuid),public.recibo_baja_cuenta_v2(uuid),
 public.reservar_limpieza_fotos_v2(),public.confirmar_limpieza_foto_v2(text),public.compactar_bajas_cuenta_v2()
 to service_role;
commit;
