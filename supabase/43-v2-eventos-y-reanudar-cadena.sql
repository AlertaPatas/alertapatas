-- 43 · V2: eventos de aviso persistentes y reanudación de cadenas agotadas.
-- Solo V2. No dispara HTTP, no activa transportes ni reenvía historial.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.reabrir_cadena_v2(uuid)') is null then raise exception 'Aplica primero la migración 42'; end if;
end $$;

-- El evento se guarda en la misma transacción que el cambio de estado. Sin direcciones,
-- tokens públicos ni mensajes del informante. Identidad estable incluso si se reintenta.
create table public.eventos_aviso_v2 (
  id uuid primary key default gen_random_uuid(),
  aviso_id uuid not null references public.avisos(id) on delete cascade,
  cadena_id uuid references public.avisos_cadena(id) on delete cascade,
  tipo text not null check(tipo in ('nuevo','paso','sin_respuesta','me_encargo','estoy_bien','cobertura_perdida')),
  ronda integer not null check(ronda>=1),
  clave text not null unique,
  creado_en timestamptz not null default now(),
  caduca_en timestamptz not null,
  planificado_en timestamptz,
  check((tipo='paso')=(cadena_id is not null))
);
create index eventos_aviso_v2_pendientes_idx on public.eventos_aviso_v2(creado_en) where planificado_en is null;
create index eventos_aviso_v2_aviso_idx on public.eventos_aviso_v2(aviso_id);
alter table public.eventos_aviso_v2 enable row level security;
revoke all on public.eventos_aviso_v2 from public,anon,authenticated;
grant select on public.eventos_aviso_v2 to service_role;

create or replace function public.llamar_enviar_aviso(p_cuerpo jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  a public.avisos; c public.avisos_cadena; clase text; identidad text; turno integer;
begin
  if p_cuerpo ? 'cadena_id' then
    select * into strict c from public.avisos_cadena where id=(p_cuerpo->>'cadena_id')::uuid;
    select * into strict a from public.avisos where id=c.aviso_id;
    clase:='paso'; turno:=c.ronda; identidad:='paso:'||c.id;
  else
    select * into strict a from public.avisos where id=(p_cuerpo->>'aviso_id')::uuid;
    clase:=coalesce(p_cuerpo->>'evento','nuevo'); turno:=a.ronda_cadena;
    identidad:=a.id||':'||clase;
    if clase in ('sin_respuesta','me_encargo','cobertura_perdida') then
      identidad:=identidad||':'||turno;
      -- En la misma ronda, una persona nueva puede recibir otro turno y no responder.
      -- El máximo de paso diferencia agotamientos, sin duplicar la misma transición.
      if clase='sin_respuesta' then
        identidad:=identidad||':'||(select coalesce(max(paso),0) from public.avisos_cadena where aviso_id=a.id);
      end if;
    end if;
  end if;
  insert into public.eventos_aviso_v2(aviso_id,cadena_id,tipo,ronda,clave,caduca_en)
    values(a.id,c.id,clase,turno,identidad,
      case when clase in ('nuevo','estoy_bien') then now()+interval '24 hours'
        else greatest(now(),a.creado_en+interval '72 hours') end)
    on conflict(clave) do nothing;
end $$;
revoke all on function public.llamar_enviar_aviso(jsonb) from public,anon,authenticated;

create or replace function public.avisar_por_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',new.id));
  return new;
end $$;
revoke all on function public.avisar_por_email() from public,anon,authenticated;
drop trigger if exists al_crear_aviso_enviar_email on public.avisos;
create trigger al_crear_aviso_enviar_email after insert on public.avisos for each row
  when (new.tipo in ('encontrada','accidente','casa','perdida','en_casa','busqueda_quitada','confianza_baja','objeto_encontrado'))
  execute function public.avisar_por_email();

create or replace function public.reabrir_cadena_v2(p_aviso uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  update public.avisos set ronda_cadena=ronda_cadena+1,resuelto_en=null,resuelto_por=null,
    cadena_agotada_en=null,cierre_enviado_en=null,agotada_enviado_en=null
  where id=p_aviso and tipo='accidente' and cobertura_individual and terminado_en is null;
  if found then
    perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',p_aviso,'evento','cobertura_perdida'));
  end if;
end $$;
revoke all on function public.reabrir_cadena_v2(uuid) from public,anon,authenticated;

create or replace function public.avanzar_cadena(p_aviso uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.avisos;
  ultimo public.avisos_cadena;
  candidato record;
  ofrecidas uuid[];
  v_paso smallint;
  v_id uuid;
  espera integer;
begin
  select * into v from public.avisos where id = p_aviso for update;
  if not found or v.tipo <> 'accidente' or not v.cobertura_individual or v.terminado_en is not null
     or v.creado_en <= now()-interval '72 hours' then return; end if;
  -- Revalidar aunque la cadena anterior hubiese terminado por cobertura completa.
  update public.avisos_mascotas am set cubierta_por=null,aceptada_en=null,retirada_en=now()
    where am.aviso_id=v.id and am.cubierta_por is not null
      and not exists(select 1 from public.avisos_cadena ac where ac.id=am.cubierta_por
        and public.cuidador_elegible_aviso(v.id,ac.persona_id,am.mascota_id));
  if found then
    perform public.reabrir_cadena_v2(v.id);
    select * into v from public.avisos where id=p_aviso;
  end if;
  if v.resuelto_en is not null then return; end if;
  -- Bloqueo del aviso + comprobación del último paso dentro del bloqueo: cron simultáneo
  -- no puede saltarse el tiempo de espera ni crear dos pasos.
  select * into ultimo from public.avisos_cadena c where c.aviso_id = v.id and c.ronda=v.ronda_cadena order by c.paso desc limit 1;
  select espera_cadena_min into espera from public.propietarios where id = v.propietario_id;
  if ultimo.id is not null and ultimo.respuesta is null
     and ultimo.avisado_en > now() - make_interval(mins => coalesce(espera,15))
     and exists (select 1 from public.avisos_mascotas am
       where am.aviso_id = v.id and am.cubierta_por is null
         and am.mascota_id = any(ultimo.mascotas_ofrecidas)
         and public.cuidador_elegible_aviso(v.id,ultimo.persona_id,am.mascota_id)) then return; end if;

  select pc.id, pc.nombre into candidato from public.personas_confianza pc
  where pc.propietario_id = v.propietario_id and pc.estado = 'aceptada'
    and not exists (select 1 from public.avisos_cadena c where c.aviso_id = v.id and c.persona_id = pc.id and c.ronda=v.ronda_cadena)
    and exists (select 1 from public.avisos_mascotas am where am.aviso_id = v.id and am.cubierta_por is null
      and public.cuidador_elegible_aviso(v.id,pc.id,am.mascota_id)
      and not exists (select 1 from public.avisos_cadena anterior
        where anterior.aviso_id=v.id and anterior.persona_id=pc.id and anterior.respuesta is not null
        and am.mascota_id=any(anterior.mascotas_ofrecidas)))
  order by pc.orden,pc.creado_en,pc.id limit 1;

  if not found then
    if v.cadena_agotada_en is not null then return; end if;
    update public.avisos set cadena_agotada_en = now() where id = v.id;
    perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v.id,'evento','sin_respuesta','ronda',v.ronda_cadena));
    return;
  end if;
  select array_agg(am.mascota_id order by am.mascota_id) into ofrecidas from public.avisos_mascotas am
    where am.aviso_id = v.id and am.cubierta_por is null and public.cuidador_elegible_aviso(v.id,candidato.id,am.mascota_id)
    and not exists(select 1 from public.avisos_cadena anterior
       where anterior.aviso_id=v.id and anterior.persona_id=candidato.id and anterior.respuesta is not null
       and am.mascota_id=any(anterior.mascotas_ofrecidas));
  if coalesce(cardinality(ofrecidas),0) = 0 then return; end if; -- permisos cambiaron durante la consulta; cron reintentará
  select coalesce(max(paso),0)+1 into v_paso from public.avisos_cadena where aviso_id = v.id;
  -- Un contacto nuevo reanuda la misma ronda: no repetir los que ya recibieron su turno.
  if v.cadena_agotada_en is not null then
    update public.avisos set cadena_agotada_en=null,agotada_enviado_en=null where id=v.id;
  end if;
  insert into public.avisos_cadena(aviso_id,persona_id,nombre,paso,mascotas_ofrecidas,ronda)
    values (v.id,candidato.id,candidato.nombre,v_paso,ofrecidas,v.ronda_cadena) returning id into v_id;
  perform public.llamar_enviar_aviso(jsonb_build_object('cadena_id',v_id));
end $$;
revoke all on function public.avanzar_cadena(uuid) from public, anon, authenticated;


create or replace function public.revisar_cadenas()
returns void language plpgsql security definer set search_path='' as $$
declare v record;
begin
  for v in select a.id from public.avisos a where a.tipo='accidente' and a.cobertura_individual
    and a.terminado_en is null and a.creado_en>now()-interval '72 hours'
    and ((a.resuelto_en is null and (a.cadena_agotada_en is null or exists (
      select 1 from public.personas_confianza pc
      where pc.propietario_id=a.propietario_id and pc.estado='aceptada'
        and not exists(select 1 from public.avisos_cadena c
          where c.aviso_id=a.id and c.persona_id=pc.id and c.ronda=a.ronda_cadena)
        and exists(select 1 from public.avisos_mascotas am
          where am.aviso_id=a.id and am.cubierta_por is null
            and public.cuidador_elegible_aviso(a.id,pc.id,am.mascota_id)
            and not exists(select 1 from public.avisos_cadena anterior
              where anterior.aviso_id=a.id and anterior.persona_id=pc.id
                and anterior.respuesta is not null and am.mascota_id=any(anterior.mascotas_ofrecidas)))
    ))) or exists (
      select 1 from public.avisos_mascotas am left join public.avisos_cadena ac on ac.id=am.cubierta_por
      where am.aviso_id=a.id and am.cubierta_por is not null
      and not public.cuidador_elegible_aviso(a.id,ac.persona_id,am.mascota_id)))
  loop
    perform public.avanzar_cadena(v.id);
  end loop;
end $$;
revoke all on function public.revisar_cadenas() from public,anon,authenticated;


commit;
