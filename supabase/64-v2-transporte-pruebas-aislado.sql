-- 64 · V2: control de transporte cerrado por defecto, sin secretos ni HTTP.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.renovar_mapa_busqueda_v2(uuid)') is null then raise exception 'Aplica primero la migración 63'; end if;
end $$;
create table public.transporte_ventana_v2(
  unica boolean primary key default true check(unica),
  desde timestamptz,
  hasta timestamptz,
  check((desde is null and hasta is null) or (desde is not null and hasta is not null and hasta>desde and hasta<=desde+interval '2 hours'))
);
insert into public.transporte_ventana_v2(unica) values(true);
create table public.transporte_cuentas_v2(usuario_id uuid primary key references auth.users(id) on delete cascade);
create table public.transporte_emails_v2(email text primary key check(email=lower(btrim(email)) and email<>''));
create table public.transporte_dispositivos_v2(suscripcion_id uuid primary key references public.suscripciones_push(id) on delete cascade);
alter table public.transporte_ventana_v2 enable row level security;
alter table public.transporte_cuentas_v2 enable row level security;
alter table public.transporte_emails_v2 enable row level security;
alter table public.transporte_dispositivos_v2 enable row level security;
revoke all on public.transporte_ventana_v2,public.transporte_cuentas_v2,public.transporte_emails_v2,public.transporte_dispositivos_v2
from public,anon,authenticated,service_role;

create function public.evento_en_ventana_prueba_v2(p_evento uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.eventos_aviso_v2 e
    join public.avisos a on a.id=e.aviso_id
    join public.transporte_cuentas_v2 c on c.usuario_id=a.propietario_id
    cross join public.transporte_ventana_v2 v
    where e.id=p_evento and v.desde<=now() and v.hasta>now()
      and e.creado_en>=v.desde and e.creado_en<v.hasta and e.caduca_en>now());
$$;

create function public.planificar_pruebas_pendientes_v2(p_limite integer default 20)
returns integer language plpgsql security definer set search_path='' as $$
declare v_evento uuid; n integer:=0;
begin
  for v_evento in select e.id from public.eventos_aviso_v2 e
    where e.planificado_en is null and public.evento_en_ventana_prueba_v2(e.id)
    order by e.creado_en,e.id limit least(50,greatest(1,coalesce(p_limite,20))) for update skip locked
  loop
    perform public.planificar_evento_v2(v_evento);
    n:=n+1;
  end loop;
  return n;
end $$;

-- El trabajador nuevo no consume eventos históricos ni de cuentas ajenas a la prueba.
create function public.reservar_entregas_prueba_v2(p_limite integer default 5)
returns setof public.entregas_aviso_v2 language plpgsql security definer set search_path='' as $$
declare t public.entregas_aviso_v2; vigente record;
begin
  for t in select e.* from public.entregas_aviso_v2 e
    where e.estado in ('pendiente','reintento','en_proceso') and e.siguiente_en<=now()
      and (e.lease_hasta is null or e.lease_hasta<=now()) and public.evento_en_ventana_prueba_v2(e.evento_id)
    order by e.siguiente_en,e.id limit least(10,greatest(1,coalesce(p_limite,5))) for update skip locked
  loop
    select * into vigente from public.destino_vigente_entrega_v2(t.id);
    if not found or t.intentos>=5 then
      update public.entregas_aviso_v2 set estado=case when t.intentos>=5 then 'fallida' else 'omitida' end,
        motivo=case when t.intentos>=5 then 'intentos_agotados' else 'ya_no_vigente' end,
        lease_id=null,lease_hasta=null,actualizado_en=now() where id=t.id;
    else
      update public.entregas_aviso_v2 set estado='en_proceso',intentos=intentos+1,persona_id=vigente.persona_id,
        lease_id=gen_random_uuid(),lease_hasta=now()+interval '90 seconds',
        actualizado_en=now() where id=t.id returning * into t;
      return next t;
    end if;
  end loop;
end $$;
revoke all on function public.evento_en_ventana_prueba_v2(uuid),public.planificar_pruebas_pendientes_v2(integer),
  public.reservar_entregas_prueba_v2(integer) from public,anon,authenticated;
grant execute on function public.planificar_pruebas_pendientes_v2(integer),public.reservar_entregas_prueba_v2(integer) to service_role;
commit;
