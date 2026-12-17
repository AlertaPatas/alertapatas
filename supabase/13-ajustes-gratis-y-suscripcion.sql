-- =====================================================================
-- 13 · AJUSTES PARA LA VERSIÓN GRATUITA Y LA SUSCRIPCIÓN
-- =====================================================================
-- Qué hace este archivo (se pega entero en el SQL Editor de Supabase,
-- después del 12):
--
--   · Cada ajuste puede tener dos valores: «Gratis» y «Con suscripción».
--     Los que son iguales para todo el mundo (los que frenan abusos)
--     siguen teniendo un solo valor.
--   · Añade los ajustes de la suscripción: precio, días de prueba,
--     mascotas, personas de confianza, alcance de la alerta a la
--     Comunidad, alertas por email e historial.
--   · Los que llevan «se_aplica = false» se guardan ya, pero la web todavía
--     no los usa: empezarán a funcionar con la prueba gratis y la
--     suscripción. Hasta entonces TODAS las cuentas tienen lo de
--     «Con suscripción» (como si estuvieran en la prueba).
--
-- Se puede pegar más de una vez sin problema.
-- =====================================================================

alter table public.ajustes
  add column if not exists valor_gratis numeric,                      -- null = igual para todos
  add column if not exists decimales    smallint not null default 0,  -- 2 para el precio
  add column if not exists se_aplica    boolean  not null default true;

insert into public.ajustes (clave, valor, valor_gratis, minimo, maximo, decimales, se_aplica, nombre, explicacion, grupo, orden) values
  ('suscripcion_precio_anual', 15.90, null, 0, 100, 2, false, 'Precio de la suscripción (€ al año, IVA incluido)',
   'Lo que paga cada hogar al año.', 'Suscripción', 1),
  ('suscripcion_dias_prueba', 60, null, 0, 365, 0, false, 'Días de prueba gratis',
   'Cuántos días tiene todo incluido una cuenta nueva. Vale para las cuentas que se creen después del cambio.', 'Suscripción', 2),
  ('plan_mascotas_max', 10, 1, 1, 50, 0, false, 'Mascotas por cuenta',
   'Las mascotas que ya estaban registradas siguen protegidas aunque se pase del número.', 'Gratis y suscripción', 1),
  ('plan_confianza_max', 20, 1, 1, 50, 0, false, 'Contactos de confianza',
   'Cuántos contactos de confianza puede tener cada cuenta.', 'Gratis y suscripción', 2),
  ('plan_alcance_busqueda_km', 20, 2, 1, 20, 0, false, 'Alcance de la alerta a la Comunidad (km)',
   'Cuando una mascota está en búsqueda, hasta qué distancia se avisa a los miembros.', 'Gratis y suscripción', 3),
  ('plan_alertas_por_email', 1, 0, 0, 1, 0, false, 'Alertas de la Comunidad por email',
   '1 = sí, 0 = no (solo al móvil, que no cuesta nada).', 'Gratis y suscripción', 4),
  ('plan_historial_dias', 3650, 30, 7, 3650, 0, false, 'Días de historial de alertas',
   'Cuántos días atrás se pueden ver las alertas en Mi cuenta.', 'Gratis y suscripción', 5)
on conflict (clave) do nothing;

-- Las zonas de la Comunidad ya tienen límite: se le añade el valor «Gratis»
update public.ajustes set valor_gratis = 1 where clave = 'comunidad_zonas_max' and valor_gratis is null;

-- Guardar un ajuste: ahora con el valor «Gratis» opcional y decimales
drop function if exists public.admin_guardar_ajuste(text, numeric);
create or replace function public.admin_guardar_ajuste(p_clave text, p_valor numeric, p_valor_gratis numeric default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  a public.ajustes;
begin
  if not public.es_admin() then
    raise exception 'NO_ADMIN';
  end if;
  select * into a from public.ajustes where clave = p_clave;
  if not found then
    raise exception 'AJUSTE_NO_EXISTE';
  end if;
  if p_valor is null or p_valor < a.minimo or p_valor > a.maximo then
    raise exception 'AJUSTE_FUERA_DE_RANGO';
  end if;
  if a.valor_gratis is not null and (p_valor_gratis is null or p_valor_gratis < a.minimo or p_valor_gratis > a.maximo) then
    raise exception 'AJUSTE_FUERA_DE_RANGO';
  end if;
  update public.ajustes
  set valor = round(p_valor, a.decimales),
      valor_gratis = case when a.valor_gratis is not null then round(p_valor_gratis, a.decimales) end,
      actualizado_en = now()
  where clave = p_clave;
end;
$$;
revoke all on function public.admin_guardar_ajuste(text, numeric, numeric) from public, anon;
grant execute on function public.admin_guardar_ajuste(text, numeric, numeric) to authenticated;
