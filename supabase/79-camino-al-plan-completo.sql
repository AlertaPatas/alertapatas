-- 79 · Cuántas cuentas llegan a tener el plan completo.
-- Después del 78. Solo suma cantidades: no guarda quién, ni nombres, ni direcciones. Se puede repetir.
begin;
do $$ begin
  if to_regclass('public.estadisticas') is null or to_regprocedure('public.fallos_prueba_v2(uuid)') is null
    or to_regclass('public.cajas_v2') is null then raise exception 'Faltan SQL anteriores (12, 71 o 77)'; end if;
end $$;

create or replace function public.contar_camino_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='propietarios' then perform public.apuntar('tarjeta_comprobada');
  elsif tg_table_name='codigos_fisicos' then perform public.apuntar('producto_activado',new.tipo);
  elsif cardinality(public.fallos_prueba_v2(new.id))=0
    and exists(select 1 from public.avisos_mascotas m where m.aviso_id=new.id)
    and not exists(select 1 from public.avisos_mascotas m where m.aviso_id=new.id and m.cubierta_por is null) then
    perform public.apuntar('simulacro_completo');
  end if;
  return null;
exception when others then return null;   -- contar nunca puede estropear lo que se cuenta
end $$;
revoke all on function public.contar_camino_v2() from public,anon,authenticated;

drop trigger if exists contar_tarjeta_comprobada_v2 on public.propietarios;
create trigger contar_tarjeta_comprobada_v2 after update of tarjeta_comprobada on public.propietarios for each row
  when (old.tarjeta_comprobada is null and new.tarjeta_comprobada is not null) execute function public.contar_camino_v2();
drop trigger if exists contar_simulacro_v2 on public.avisos;
create trigger contar_simulacro_v2 after update of terminado_en,resuelto_en on public.avisos for each row
  when (new.es_prueba and new.tipo='accidente' and old.terminado_en is null and old.resuelto_en is null
    and coalesce(new.terminado_en,new.resuelto_en) is not null) execute function public.contar_camino_v2();
drop trigger if exists contar_producto_v2 on public.codigos_fisicos;
create trigger contar_producto_v2 after update of activado_en on public.codigos_fisicos for each row
  when (old.activado_en is null and new.activado_en is not null and new.revocado_en is null) execute function public.contar_camino_v2();

-- Personas distintas (no veces) que han llegado a cada paso. Las cuentas de administración no cuentan.
create or replace function public.admin_camino_v2() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'NO_ADMIN'; end if;
  return (with u as (
      select a.id, exists(select 1 from public.mascotas m where m.propietario_id=a.id) mascota,
        -- Todas sus mascotas con al menos un contacto que ha aceptado
        exists(select 1 from public.mascotas m where m.propietario_id=a.id)
          and not exists(select 1 from public.mascotas m where m.propietario_id=a.id and not exists(
            select 1 from public.confianza_mascotas cm join public.personas_confianza p on p.id=cm.persona_id
            where cm.mascota_id=m.id and p.propietario_id=a.id and p.estado='aceptada')) contacto,
        p.tarjeta_comprobada is not null and p.tarjeta_comprobada=p.codigo_tarjeta tarjeta
      from auth.users a join public.propietarios p on p.id=a.id
      where a.email_confirmed_at is not null and not coalesce(a.is_anonymous,false)
        and not exists(select 1 from public.administradores d where d.usuario_id=a.id))
    select jsonb_build_object('confirmadas',count(*),'con_mascota',count(*) filter(where mascota),
      'con_contacto',count(*) filter(where contacto),'con_tarjeta',count(*) filter(where mascota and contacto and tarjeta)) from u);
end $$;
revoke all on function public.admin_camino_v2() from public,anon;
grant execute on function public.admin_camino_v2() to authenticated;
commit;
-- Para volver atrás: borrar los tres disparadores «contar_…_v2» y las dos funciones. Lo ya contado puede quedarse.
