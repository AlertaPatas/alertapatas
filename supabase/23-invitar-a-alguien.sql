-- =====================================================================
-- 23. INVITAR A ALGUIEN (referidos)
--
-- Cada cuenta tiene su enlace: alertapatas.es/?r=CODIGO. Quien entra por ese enlace y crea
-- su cuenta queda apuntado como «invitado por» esa persona. Cuando la persona invitada
-- COMPLETA SU PLAN (al menos una mascota y un contacto de confianza que haya aceptado),
-- las dos ganan meses gratis de suscripción (ajuste «invitar_meses_premio», 1 por defecto).
-- Así se premia a quien trae gente que de verdad usa la web, no altas vacías.
-- Los meses se van sumando en propietarios.meses_ganados y se descontarán cuando empiece el cobro.
--
-- Se puede ejecutar varias veces sin problema. Va después del 22.
-- =====================================================================

alter table public.propietarios add column if not exists codigo_invitar text unique default public.generar_codigo();
update public.propietarios set codigo_invitar = public.generar_codigo() where codigo_invitar is null;
alter table public.propietarios add column if not exists invitado_por uuid references public.propietarios (id) on delete set null;
alter table public.propietarios add column if not exists premio_invitacion_en timestamptz;
alter table public.propietarios add column if not exists meses_ganados int not null default 0;

-- Nadie puede cambiarse a mano los meses ni quién le invitó: desde la web (rol authenticated)
-- estos campos no cambian nunca; solo las funciones de abajo (que van como administrador).
create or replace function public.proteger_invitaciones()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.codigo_invitar := old.codigo_invitar;
    new.invitado_por := old.invitado_por;
    new.premio_invitacion_en := old.premio_invitacion_en;
    new.meses_ganados := old.meses_ganados;
  end if;
  return new;
end;
$$;
drop trigger if exists proteger_invitaciones on public.propietarios;
create trigger proteger_invitaciones before update on public.propietarios
  for each row execute function public.proteger_invitaciones();

insert into public.ajustes (clave, valor, minimo, maximo, nombre, explicacion, grupo, orden) values
  ('invitar_meses_premio', 1, 0, 12, 'Meses gratis por invitar',
   'Cuando una persona invitada completa su plan, ella y quien la invitó ganan estos meses de suscripción. 0 = sin premio.',
   'Invitaciones', 1)
on conflict (clave) do nothing;

-- ---------- 1. Apuntar quién te invitó (se llama al entrar por primera vez) ----------
-- Solo vale en los 7 primeros días de la cuenta, una sola vez y nunca contigo.
create or replace function public.apuntar_invitacion(p_codigo text)
returns boolean
language plpgsql
security definer set search_path = ''
as $$
declare
  v_quien uuid;
begin
  if auth.uid() is null then return false; end if;
  select id into v_quien from public.propietarios where codigo_invitar = upper(p_codigo);
  if v_quien is null or v_quien = auth.uid() then return false; end if;
  update public.propietarios set invitado_por = v_quien
  where id = auth.uid() and invitado_por is null and creado_en > now() - interval '7 days';
  return found;
end;
$$;
revoke execute on function public.apuntar_invitacion(text) from public, anon;
grant execute on function public.apuntar_invitacion(text) to authenticated;

-- ---------- 2. Dar el premio cuando la persona invitada completa su plan ----------
-- Se llama desde «Tu plan» cuando está listo. Lo comprueba todo aquí (no se fía de la web).
create or replace function public.revisar_premio_invitacion()
returns int
language plpgsql
security definer set search_path = ''
as $$
declare
  yo public.propietarios;
  v_meses int := public.ajuste('invitar_meses_premio', 1)::int;
begin
  select * into yo from public.propietarios where id = auth.uid() for update;
  if yo.id is null or yo.invitado_por is null or yo.premio_invitacion_en is not null or v_meses <= 0 then return 0; end if;
  if not exists (select 1 from public.mascotas m where public.es_mi_mascota(m.id::text))
     or not exists (select 1 from public.personas_confianza where propietario_id = yo.id and estado = 'aceptada') then
    return 0;
  end if;
  update public.propietarios set premio_invitacion_en = now(), meses_ganados = meses_ganados + v_meses where id = yo.id;
  update public.propietarios set meses_ganados = meses_ganados + v_meses where id = yo.invitado_por;
  return v_meses;
end;
$$;
revoke execute on function public.revisar_premio_invitacion() from public, anon;
grant execute on function public.revisar_premio_invitacion() to authenticated;

-- ---------- 3. Lo que ve cada cual de sus invitaciones ----------
create or replace function public.mis_invitaciones()
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'codigo', p.codigo_invitar,
    'meses_ganados', p.meses_ganados,
    'meses_premio', public.ajuste('invitar_meses_premio', 1),
    'invitadas', (select count(*) from public.propietarios x where x.invitado_por = p.id),
    'con_plan', (select count(*) from public.propietarios x where x.invitado_por = p.id and x.premio_invitacion_en is not null))
  from public.propietarios p where p.id = auth.uid();
$$;
revoke execute on function public.mis_invitaciones() from public, anon;
grant execute on function public.mis_invitaciones() to authenticated;

-- ---------- 4. Prueba gratis de 90 días (decidido por Jon el 21-dic; antes 60) ----------
-- Solo si sigue en 60: si ya se cambió desde el panel de administración, se respeta.
update public.ajustes set valor = 90, actualizado_en = now() where clave = 'suscripcion_dias_prueba' and valor = 60;
