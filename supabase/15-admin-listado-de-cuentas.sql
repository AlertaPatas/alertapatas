-- =====================================================================
-- 15-admin-listado-de-cuentas.sql
-- Añade al panel de administración el listado de cuentas.
--
-- Qué hace: crea la función admin_cuentas(), que devuelve una fila por
-- cuenta con datos básicos y números (nunca teléfonos, nombres de
-- mascotas, ubicaciones ni zonas). Igual que las otras funciones del
-- panel, solo responde a administradores: a cualquier otra persona le
-- da el error NO_ADMIN y ningún dato.
--
-- Se puede pegar más de una vez sin problema.
-- =====================================================================

drop function if exists public.admin_cuentas();
create or replace function public.admin_cuentas()
returns table (
  email               text,
  nombre              text,
  alta                timestamptz,
  ultimo_acceso       timestamptz,
  email_confirmado    boolean,
  mascotas            bigint,
  en_busqueda         bigint,
  contactos_confianza bigint,
  es_contacto_de      bigint,
  comunidad           boolean,
  zonas               bigint,
  avisos_movil        boolean,
  es_admin            boolean
)
language plpgsql
stable
security definer set search_path = ''
as $$
begin
  if not public.es_admin() then
    raise exception 'NO_ADMIN';
  end if;
  return query
  select
    u.email::text,
    coalesce(p.nombre, ''),
    u.created_at,
    u.last_sign_in_at,
    u.email_confirmed_at is not null,
    (select count(*) from public.mascotas m where m.propietario_id = u.id),
    (select count(*) from public.mascotas m where m.propietario_id = u.id and m.modo_perdida),
    (select count(*) from public.personas_confianza c where c.propietario_id = u.id and c.aceptada_en is not null),
    (select count(*) from public.personas_confianza c where c.usuario_id = u.id and c.aceptada_en is not null),
    exists (select 1 from public.comunidad_miembros cm where cm.usuario_id = u.id and cm.activo),
    (select count(*) from public.comunidad_zonas z where z.usuario_id = u.id),
    exists (select 1 from public.suscripciones_push s where s.usuario_id = u.id),
    exists (select 1 from public.administradores a where a.usuario_id = u.id)
  from auth.users u
  left join public.propietarios p on p.id = u.id
  order by u.created_at desc;
end;
$$;

revoke all on function public.admin_cuentas() from public, anon;
grant execute on function public.admin_cuentas() to authenticated;
