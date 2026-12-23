-- 61 · V2: distinguir cuentas provisionales sin cambiar el contrato del panel anterior.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.lotes_fabricacion_v2') is null then raise exception 'Aplica primero la migración 60'; end if;
end $$;
create function public.admin_cuentas_v2()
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
  es_admin            boolean,
  provisional         boolean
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
    exists (select 1 from public.administradores a where a.usuario_id = u.id),
    coalesce(u.is_anonymous,false)
  from auth.users u
  left join public.propietarios p on p.id = u.id
  order by u.created_at desc;
end;
$$;


create function public.admin_resumen_v2()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'NO_ADMIN'; end if;
  return public.admin_resumen()||jsonb_build_object(
    'cuentas',(select count(*) from auth.users where not coalesce(is_anonymous,false)),
    'cuentas_activas_30',(select count(*) from auth.users where not coalesce(is_anonymous,false) and last_sign_in_at>now()-interval '30 days'),
    'cuentas_provisionales',(select count(*) from auth.users where coalesce(is_anonymous,false))
  );
end $$;
revoke all on function public.admin_cuentas_v2(),public.admin_resumen_v2() from public,anon,authenticated;
grant execute on function public.admin_cuentas_v2(),public.admin_resumen_v2() to authenticated;
commit;
