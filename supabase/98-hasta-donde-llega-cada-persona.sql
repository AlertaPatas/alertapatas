-- 98: hasta qué paso llega cada persona, para saber qué mejorar.
--   · Siete pasos: se registra, añade su mascota, invita a un contacto, el contacto acepta, prepara su tarjeta,
--     hace un simulacro y sale bien. Cuenta el último que cumple sin saltarse ninguno.
--   · Se pueden marcar cuentas «de prueba» para que no cuenten.
--   · Quien solo es contacto de alguien o miembro de la Comunidad no necesita mascota: va aparte.
--   · Solo lo ve la administración. No sigue los clics ni guarda nada en el navegador.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 97 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regclass('public.historial_cajas_v2') is null then raise exception 'Falta el SQL 97'; end if;
end $$;

-- Las alertas se borran con el tiempo: del simulacro se guarda solo la fecha
create table if not exists public.camino_cuentas_v2(
  usuario_id uuid primary key references auth.users(id) on delete cascade,
  de_prueba boolean not null default false, simulacro_en timestamptz, simulacro_bien_en timestamptz);
alter table public.camino_cuentas_v2 enable row level security;
revoke all on public.camino_cuentas_v2 from public,anon,authenticated;

create or replace function public.apuntar_simulacro_v2(p_aviso uuid) returns void
language sql security definer set search_path='' as $$
  insert into public.camino_cuentas_v2 as c(usuario_id,simulacro_en,simulacro_bien_en)
  select a.propietario_id,coalesce(a.terminado_en,a.resuelto_en),
    case when exists(select 1 from public.avisos_mascotas m where m.aviso_id=a.id)
      and not exists(select 1 from public.avisos_mascotas m where m.aviso_id=a.id and m.cubierta_por is null)
      then coalesce(a.terminado_en,a.resuelto_en) end
  from public.avisos a where a.id=p_aviso and a.es_prueba and a.tipo='accidente' and coalesce(a.terminado_en,a.resuelto_en) is not null
    and exists(select 1 from auth.users u where u.id=a.propietario_id)
  on conflict(usuario_id) do update set simulacro_en=greatest(c.simulacro_en,excluded.simulacro_en),
    simulacro_bien_en=greatest(c.simulacro_bien_en,excluded.simulacro_bien_en); $$;
create or replace function public.al_acabar_simulacro_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.apuntar_simulacro_v2(new.id); return null;
exception when others then return null;   -- contar nunca puede estropear lo que se cuenta
end $$;
revoke all on function public.apuntar_simulacro_v2(uuid),public.al_acabar_simulacro_v2() from public,anon,authenticated;
drop trigger if exists apuntar_simulacro_v2 on public.avisos;
create trigger apuntar_simulacro_v2 after update of terminado_en,resuelto_en on public.avisos for each row
  when (new.es_prueba and new.tipo='accidente' and coalesce(new.terminado_en,new.resuelto_en) is not null
    and (old.terminado_en,old.resuelto_en) is distinct from (new.terminado_en,new.resuelto_en)) execute function public.al_acabar_simulacro_v2();
select count(public.apuntar_simulacro_v2(id)) from public.avisos where es_prueba and tipo='accidente';   -- los que ya se han hecho

-- El listado de cuentas de siempre, con su paso. paso: null = no le toca (administración, provisional o solo ayuda), 0 = sin confirmar el email
create or replace function public.admin_cuentas_v3() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'NO_ADMIN'; end if;
  return (with suyas as (
      select propietario_id usuario_id,id mascota_id from public.mascotas
      union select usuario_id,mascota_id from public.mascota_propietarios
    ), c as (
      select u.id,u.email,coalesce(p.nombre,'') nombre,u.created_at alta,u.last_sign_in_at ultimo_acceso,u.email_confirmed_at is not null email_confirmado,
        (select count(*) from public.mascotas m where m.propietario_id=u.id) mascotas,
        (select count(*) from public.mascotas m where m.propietario_id=u.id and m.modo_perdida) en_busqueda,
        (select count(*) from public.personas_confianza x where x.propietario_id=u.id and x.aceptada_en is not null) contactos_confianza,
        (select count(*) from public.personas_confianza x where x.usuario_id=u.id and x.aceptada_en is not null) es_contacto_de,
        exists(select 1 from public.comunidad_miembros x where x.usuario_id=u.id and x.activo) comunidad,
        (select count(*) from public.comunidad_zonas z where z.usuario_id=u.id) zonas,
        exists(select 1 from public.suscripciones_push s where s.usuario_id=u.id) avisos_movil,
        exists(select 1 from public.administradores a where a.usuario_id=u.id) es_admin,
        coalesce(u.is_anonymous,false) provisional,
        coalesce(k.de_prueba,false) de_prueba,
        exists(select 1 from suyas s where s.usuario_id=u.id) t_mascota,
        exists(select 1 from public.personas_confianza x where x.propietario_id=u.id)
          or exists(select 1 from suyas s join public.confianza_mascotas cm on cm.mascota_id=s.mascota_id where s.usuario_id=u.id) t_invita,
        exists(select 1 from suyas s join public.confianza_mascotas cm on cm.mascota_id=s.mascota_id
          join public.personas_confianza x on x.id=cm.persona_id where s.usuario_id=u.id and x.estado='aceptada') t_acepta,
        coalesce(p.codigo_tarjeta in (p.tarjeta_preparada,p.tarjeta_comprobada),false)
          or exists(select 1 from public.codigos_fisicos f where f.usuario_id=u.id and f.tipo='tarjeta' and f.activado_en is not null and f.revocado_en is null) t_tarjeta,
        k.simulacro_en is not null t_simulacro,k.simulacro_bien_en is not null t_bien
      from auth.users u left join public.propietarios p on p.id=u.id left join public.camino_cuentas_v2 k on k.usuario_id=u.id
    ), d as (select c.*,not t_mascota and (es_contacto_de>0 or comunidad) solo_ayuda from c)
    select coalesce(jsonb_agg((to_jsonb(d)-'{t_mascota,t_invita,t_acepta,t_tarjeta,t_simulacro,t_bien}'::text[])||jsonb_build_object('paso',case
      when es_admin or provisional or (solo_ayuda and email_confirmado) then null when not email_confirmado then 0
      when not t_mascota then 1 when not t_invita then 2 when not t_acepta then 3
      when not t_tarjeta then 4 when not t_simulacro then 5 when not t_bien then 6 else 7 end) order by alta desc),'[]'::jsonb) from d);
end $$;

create or replace function public.admin_cuenta_de_prueba_v2(p_usuario uuid,p_prueba boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'NO_ADMIN'; end if;
  if p_prueba is null or not exists(select 1 from auth.users where id=p_usuario) then raise exception 'NO_EXISTE'; end if;
  insert into public.camino_cuentas_v2(usuario_id,de_prueba) values(p_usuario,p_prueba)
    on conflict(usuario_id) do update set de_prueba=excluded.de_prueba;
end $$;
revoke all on function public.admin_cuentas_v3(),public.admin_cuenta_de_prueba_v2(uuid,boolean) from public,anon,authenticated;
grant execute on function public.admin_cuentas_v3(),public.admin_cuenta_de_prueba_v2(uuid,boolean) to authenticated;
commit;

-- Para volver atrás: drop trigger apuntar_simulacro_v2 on public.avisos; borrar las cuatro funciones de arriba y drop table public.camino_cuentas_v2.
