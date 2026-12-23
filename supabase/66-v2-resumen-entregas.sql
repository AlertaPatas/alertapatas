-- 66 · Consulta privada de entregas. No planifica, reserva ni envía.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.contexto_entrega_prueba_v2(uuid,uuid)') is null then raise exception 'Aplica primero la migración 65'; end if;
end $$;

create function public.resumen_entregas_aviso_v2(p_aviso uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  with propio as (
    select a.id from public.avisos a where a.id=p_aviso and a.propietario_id=auth.uid()
  ), eventos as (
    select e.id,e.planificado_en,
      case e.tipo when 'estoy_bien' then 'cierre' when 'nuevo' then 'inicio' else 'seguimiento' end fase,
      public.evento_en_ventana_prueba_v2(e.id) disponible
    from public.eventos_aviso_v2 e join propio p on p.id=e.aviso_id
  ), fases as (
    select e.fase,count(*) eventos,
      count(*) filter(where e.planificado_en is null and e.disponible) por_planificar,
      count(*) filter(where e.planificado_en is null and not e.disponible) sin_planificar,
      count(*) filter(where e.planificado_en is not null and not exists(
        select 1 from public.entregas_aviso_v2 t where t.evento_id=e.id)) sin_entregas
    from eventos e group by e.fase
  ), canales as (
    select e.fase,t.canal,
      count(*) filter(where t.estado='aceptada') aceptadas,
      count(*) filter(where t.estado='fallida') fallidas,
      count(*) filter(where t.estado='omitida') omitidas,
      count(*) filter(where t.estado in ('pendiente','reintento','en_proceso') and e.disponible) pendientes,
      count(*) filter(where t.estado in ('pendiente','reintento','en_proceso') and not e.disponible) detenidas
    from eventos e join public.entregas_aviso_v2 t on t.evento_id=e.id
    group by e.fase,t.canal
  )
  select case when exists(select 1 from propio) then jsonb_build_object(
    'fases',coalesce((select jsonb_agg(to_jsonb(f) order by f.fase) from fases f),'[]'::jsonb),
    'canales',coalesce((select jsonb_agg(to_jsonb(c) order by c.fase,c.canal) from canales c),'[]'::jsonb)
  ) else null end;
$$;
revoke all on function public.resumen_entregas_aviso_v2(uuid) from public,anon,authenticated;
grant execute on function public.resumen_entregas_aviso_v2(uuid) to authenticated;
commit;
