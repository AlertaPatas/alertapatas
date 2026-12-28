-- 88: los días de prueba se cuentan desde que una cuenta añade su primera mascota, no desde que prepara el primer QR.
--   · Quien entra solo como contacto o como miembro de la Comunidad no gasta sus días hasta tener una mascota propia.
--   · La fecha se apunta una vez, en el servidor. Eliminar la mascota y crear otra, otro QR, otro PDF u otra casa no la mueven.
--   · Las cuentas que ya tenían mascota al encenderlo siguen con todo. Su plazo empieza cuando se les avisa, si se decide hacerlo
--     (prueba_cuenta_v2: condiciones_aceptadas_en e iniciada_en con la fecha del aviso).
--   · Confirmar el correo de una cuenta provisional no lo reinicia: es la misma cuenta.
--   · SIGUE APAGADO: mientras comercial_v2.activo sea falso no corre ningún plazo.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 87. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.tiene_kit_v2(uuid,timestamptz)') is null then raise exception 'Aplica primero el SQL 83'; end if;
end $$;

-- Preparar un identificador ya no pone en marcha nada.
drop trigger if exists al_preparar_empezar_prueba_v2 on public.propietarios;
drop trigger if exists al_preparar_empezar_prueba_v2 on public.mascotas;
drop function if exists public.empezar_prueba_al_preparar_v2();
drop function if exists public.empezar_prueba_v2(uuid,text);

-- La primera mascota de cada cuenta. Se apunta también con todo apagado, para que nadie parezca nuevo al encenderlo.
alter table public.prueba_cuenta_v2 add column if not exists primera_mascota_en timestamptz;
create or replace function public.apuntar_primera_mascota_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.prueba_cuenta_v2(usuario_id,primera_mascota_en) values(new.propietario_id,now())
    on conflict(usuario_id) do update set primera_mascota_en=excluded.primera_mascota_en where public.prueba_cuenta_v2.primera_mascota_en is null;
  return null;
end $$;
drop trigger if exists al_tener_primera_mascota_v2 on public.mascotas;
create trigger al_tener_primera_mascota_v2 after insert or update of propietario_id on public.mascotas
  for each row execute function public.apuntar_primera_mascota_v2();
insert into public.prueba_cuenta_v2(usuario_id,primera_mascota_en)
  select propietario_id,min(creado_en) from public.mascotas group by propietario_id
  on conflict(usuario_id) do update set primera_mascota_en=excluded.primera_mascota_en where public.prueba_cuenta_v2.primera_mascota_en is null;

-- Cuándo empezó la prueba de una cuenta. Sin fecha: aún no tiene mascota, o ya la tenía al encenderlo y no se le ha avisado.
create or replace function public.inicio_prueba_v2(p_usuario uuid) returns timestamptz
language sql stable security definer set search_path='' as $$
  select case when t.primera_mascota_en>=c.activo_desde then t.primera_mascota_en
      when t.primera_mascota_en is not null and t.condiciones_aceptadas_en is not null then coalesce(t.iniciada_en,t.condiciones_aceptadas_en) end
    from public.comercial_v2 c join public.prueba_cuenta_v2 t on t.usuario_id=p_usuario; $$;

create or replace function public.derechos_v2(p_usuario uuid,p_tipo text,p_mascota uuid default null,p_momento timestamptz default now()) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('estado',e.estado,'completo',e.estado<>'basico','termina_en',case when e.estado='prueba' then e.fin end)
  from (select i.inicio+make_interval(days=>c.dias_prueba) fin,case
      when not c.activo then 'sin_limites'
      when exists(select 1 from public.codigos_fisicos f where f.activado_en<=p_momento and (f.revocado_en is null or f.revocado_en>p_momento) and f.liberado_en is null
        and c.alcance->f.tipo ? p_tipo and case when f.tipo='placa' then f.mascota_id=p_mascota else f.usuario_id=p_usuario end) then 'fisico'
      when public.tiene_kit_v2(p_usuario,p_momento) then 'fisico'
      when not exists(select 1 from public.prueba_cuenta_v2 t where t.usuario_id=p_usuario and t.primera_mascota_en is not null) then 'sin_empezar'
      when i.inicio is null then 'anterior'
      when p_momento<i.inicio+make_interval(days=>c.dias_prueba) then 'prueba'
      when not c.hay_stock then 'prorroga'
      else 'basico' end estado
    from public.comercial_v2 c join public.propietarios p on p.id=p_usuario cross join lateral (select public.inicio_prueba_v2(p.id) inicio) i) e; $$;

create or replace function public.recordatorios_pendientes_v2() returns table(usuario_id uuid,dia integer)
language sql stable security definer set search_path='' as $$
  select p.id,max(d.dia)::integer from public.comercial_v2 c cross join public.propietarios p
    cross join lateral (select public.inicio_prueba_v2(p.id) inicio) i
    cross join lateral (values(c.dias_prueba-30),(c.dias_prueba-7),(c.dias_prueba)) d(dia)
  where d.dia>0 and c.activo and c.recordatorios and c.hay_stock and now()>=i.inicio+make_interval(days=>d.dia) and now()<i.inicio+make_interval(days=>d.dia+7)
    and public.derechos_v2(p.id,'tarjeta')->>'estado' in ('prueba','basico')
    and not exists(select 1 from public.recordatorios_prueba_v2 r where r.usuario_id=p.id and r.dia>=d.dia)
    and not exists(select 1 from public.avisos a where a.propietario_id=p.id and a.tipo='accidente' and a.terminado_en is null and a.eliminada_en is null)
    and not exists(select 1 from public.mascotas m where m.propietario_id=p.id and m.modo_perdida)
  group by p.id; $$;

revoke all on function public.apuntar_primera_mascota_v2(),public.inicio_prueba_v2(uuid),public.derechos_v2(uuid,text,uuid,timestamptz),public.recordatorios_pendientes_v2() from public,anon,authenticated;
update public.ajustes set explicacion='Desde que se añade la primera mascota. Después pasa al plan básico si no tiene un kit.' where clave='prueba_dias';
commit;
