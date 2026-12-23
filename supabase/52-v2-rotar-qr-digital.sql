-- 52 · V2: sustituir un QR descargable perdido sin retirar piezas de fábrica.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.proteger_telefono_placa_v2()') is null then raise exception 'Aplica primero la migración 51'; end if;
end $$;

create table public.codigos_digitales_retirados_v2 (
  codigo text primary key,
  tipo text not null check(tipo in ('placa','tarjeta','cartel')),
  objetivo uuid,
  retirado_en timestamptz not null default now()
);
alter table public.codigos_digitales_retirados_v2 enable row level security;
revoke all on public.codigos_digitales_retirados_v2 from public,anon,authenticated;

-- Al eliminar la ficha o cuenta solo queda la reserva del código, sin vínculo.
create function public.desvincular_qr_retirados_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  update public.codigos_digitales_retirados_v2 set objetivo=null
    where objetivo=old.id and ((tg_table_name='mascotas' and tipo='placa')
      or (tg_table_name='propietarios' and tipo in ('tarjeta','cartel')));
  return old;
end $$;
revoke all on function public.desvincular_qr_retirados_v2() from public,anon,authenticated;
create trigger al_borrar_mascota_desvincular_qr_v2 before delete on public.mascotas
  for each row execute function public.desvincular_qr_retirados_v2();
create trigger al_borrar_propietario_desvincular_qr_v2 before delete on public.propietarios
  for each row execute function public.desvincular_qr_retirados_v2();

-- Conservar la longitud del QR. Nunca volver a emitir un código retirado.
create or replace function public.generar_codigo()
returns text language plpgsql volatile security definer set search_path='' as $$
declare letras constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea; candidato text;
begin
  for intento in 1..100 loop
    bytes:=extensions.gen_random_bytes(8); candidato:='';
    for i in 0..7 loop
      candidato:=candidato||substr(letras,(get_byte(bytes,i)%32)+1,1);
    end loop;
    perform pg_advisory_xact_lock(hashtextextended('qr:'||candidato,0));
    if not exists(
      select 1 from public.codigos_digitales_retirados_v2 where codigo=candidato
      union all select 1 from public.codigos_fisicos where codigo=candidato
      union all select 1 from public.mascotas where codigo_placa=candidato or codigo_compartir=candidato
      union all select 1 from public.propietarios where codigo_tarjeta=candidato or codigo_cartel=candidato or codigo_invitar=candidato
    ) then return candidato; end if;
  end loop;
  raise exception 'QR_NO_DISPONIBLE';
end $$;

create or replace function public.codigo_real(p_codigo text,p_tipo text)
returns text language sql stable security definer set search_path='' as $$
  select case when exists(select 1 from public.codigos_digitales_retirados_v2 where codigo=upper(p_codigo))
    then null
    when exists(select 1 from public.codigos_fisicos where codigo=upper(p_codigo))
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

create or replace function public.estado_codigo(p_codigo text)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(
    (select jsonb_build_object('tipo',tipo,'activado',activado_en is not null,'revocado',revocado_en is not null)
      from public.codigos_fisicos where codigo=upper(p_codigo)),
    (select jsonb_build_object('tipo',tipo,'activado',true,'revocado',true)
      from public.codigos_digitales_retirados_v2 where codigo=upper(p_codigo))
  );
$$;

-- Exclusivamente titular. Repetir la solicitud con el código anterior no
-- invalida el nuevo QR si se perdió la respuesta HTTP.
create function public.rotar_qr_digital_v2(p_tipo text,p_anterior text,p_mascota uuid default null)
returns text language plpgsql security definer set search_path='' as $$
declare titular uuid:=auth.uid(); objetivo_id uuid; actual text; nuevo text;
begin
  if titular is null or p_anterior is null or p_anterior !~ '^[A-Z0-9]{8}$' then raise exception 'QR_NO_DISPONIBLE'; end if;
  if p_tipo='placa' and p_mascota is not null then
    objetivo_id:=p_mascota;
    select codigo_placa into actual from public.mascotas where id=p_mascota and propietario_id=titular for update;
  elsif p_tipo in ('tarjeta','cartel') and p_mascota is null then
    objetivo_id:=titular;
    select case p_tipo when 'tarjeta' then codigo_tarjeta else codigo_cartel end
      into actual from public.propietarios where id=titular for update;
  else raise exception 'QR_NO_DISPONIBLE'; end if;
  if actual is null then raise exception 'QR_NO_DISPONIBLE'; end if;
  if actual<>p_anterior then
    if exists(select 1 from public.codigos_digitales_retirados_v2 where codigo=p_anterior and tipo=p_tipo and objetivo=objetivo_id)
      then return actual; end if;
    raise exception 'QR_CAMBIO';
  end if;
  -- No bloquear un código que históricamente pueda coincidir con otro producto.
  if exists(
    select 1 from public.codigos_fisicos where codigo=actual
    union all select 1 from public.mascotas where
      (codigo_placa=actual and not(p_tipo='placa' and id=objetivo_id)) or codigo_compartir=actual
    union all select 1 from public.propietarios where
      (codigo_tarjeta=actual and not(p_tipo='tarjeta' and id=objetivo_id))
      or (codigo_cartel=actual and not(p_tipo='cartel' and id=objetivo_id)) or codigo_invitar=actual
  ) then raise exception 'QR_NO_DISPONIBLE'; end if;
  nuevo:=public.generar_codigo();
  insert into public.codigos_digitales_retirados_v2(codigo,tipo,objetivo) values(actual,p_tipo,objetivo_id);
  if p_tipo='placa' then update public.mascotas set codigo_placa=nuevo where id=objetivo_id;
  elsif p_tipo='tarjeta' then update public.propietarios set codigo_tarjeta=nuevo where id=titular;
  else update public.propietarios set codigo_cartel=nuevo where id=titular;
  end if;
  return nuevo;
end $$;
revoke all on function public.rotar_qr_digital_v2(text,text,uuid) from public,anon,authenticated;
grant execute on function public.rotar_qr_digital_v2(text,text,uuid) to authenticated;
commit;
