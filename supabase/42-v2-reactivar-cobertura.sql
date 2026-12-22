-- V2.3: pérdida de cobertura y reactivación automática.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.reordenar_contactos_v2(uuid[],uuid[])') is null then raise exception 'Aplica primero 40 y 41'; end if;
end $$;
alter table public.avisos add column ronda_cadena integer not null default 1;
alter table public.avisos_cadena add column ronda integer not null default 1;
alter table public.avisos_cadena add column mascotas_renunciadas uuid[] not null default '{}';
alter table public.avisos_mascotas add column retirada_en timestamptz;
alter table public.avisos_cadena drop constraint avisos_cadena_aviso_id_persona_id_key;
alter table public.avisos_cadena add unique(aviso_id,persona_id,ronda);

create or replace function public.puedo_ver_paso_v2(p_paso uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.avisos_cadena c
    join public.avisos a on a.id=c.aviso_id
    join public.personas_confianza pc on pc.id=c.persona_id
      and pc.propietario_id=a.propietario_id and pc.estado='aceptada'
    where c.id=p_paso and pc.usuario_id=auth.uid()
      and (not a.cobertura_individual or c.ronda=a.ronda_cadena or c.respuesta is not null)
      and (
        (a.cobertura_individual and exists (
          select 1 from public.avisos_mascotas am
          where am.aviso_id=a.id and am.mascota_id=any(c.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(a.id,c.persona_id,am.mascota_id)
        ))
        or (not a.cobertura_individual and exists (
          select 1 from public.confianza_mascotas cm where cm.persona_id=pc.id
        ))
      )
  );
$$;
revoke all on function public.puedo_ver_paso_v2(uuid) from public, anon;
grant execute on function public.puedo_ver_paso_v2(uuid) to authenticated;

-- Solo se llama bajo bloqueo del aviso; las marcas de entrega pertenecen a la ronda.
create function public.reabrir_cadena_v2(p_aviso uuid)
returns void language sql security definer set search_path='' as $$
  update public.avisos set ronda_cadena=ronda_cadena+1,resuelto_en=null,resuelto_por=null,
    cadena_agotada_en=null,cierre_enviado_en=null,agotada_enviado_en=null
  where id=p_aviso and tipo='accidente' and cobertura_individual and terminado_en is null;
$$;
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
  if v.resuelto_en is not null or v.cadena_agotada_en is not null then return; end if;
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
    and ((a.resuelto_en is null and a.cadena_agotada_en is null) or exists (
      select 1 from public.avisos_mascotas am left join public.avisos_cadena ac on ac.id=am.cubierta_por
      where am.aviso_id=a.id and am.cubierta_por is not null
      and not public.cuidador_elegible_aviso(a.id,ac.persona_id,am.mascota_id)))
  loop
    perform public.avanzar_cadena(v.id);
  end loop;
end $$;
revoke all on function public.revisar_cadenas() from public,anon,authenticated;


create or replace function public.ver_alerta(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.avisos; c public.avisos_cadena; resultado jsonb;
begin
  select * into c from public.avisos_cadena where token = p_token;
  if not found then return null; end if;
  select * into v from public.avisos where id = c.aviso_id and creado_en > now() - interval '72 hours';
  if not found then return null; end if;
  resultado := public.ver_alerta_anterior_v2(p_token);
  if resultado is null then return null; end if;
  resultado := resultado || jsonb_build_object('origen_qr',v.solicitud_publica is not null);
  if not v.cobertura_individual then return resultado; end if;
  -- No afirmar cobertura completa si el cron aún no ha reparado un permiso retirado.
  if v.terminado_en is null and exists(select 1 from public.avisos_mascotas am
    left join public.avisos_cadena ac on ac.id=am.cubierta_por where am.aviso_id=v.id and am.cubierta_por is not null
    and not public.cuidador_elegible_aviso(v.id,ac.persona_id,am.mascota_id)) then
    resultado:=resultado || jsonb_build_object('resuelto_en',null,'resuelto_por',null);
  end if;
  if not exists (select 1 from public.avisos_mascotas am where am.aviso_id=v.id
    and am.mascota_id=any(c.mascotas_ofrecidas) and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id)) then
    return null;
  end if;
  -- Mostrar solo las mascotas ofrecidas y aún autorizadas (o ya aceptadas por este mismo paso).
  -- Estado del enlace, diferente del estado global. Solo nombres de mascotas ofrecidas
  -- a esta persona y cuya autorización sigue vigente; nunca la ficha de otra mascota.
  resultado:=resultado || jsonb_build_object('solicitud_sustituida',c.ronda<>v.ronda_cadena and c.respuesta is null,
    'ofrecidas_atendidas',coalesce((
      select jsonb_agg(am.nombre order by am.nombre)
      from public.avisos_mascotas am join public.avisos_cadena ac on ac.id=am.cubierta_por
      where am.aviso_id=v.id and am.mascota_id=any(c.mascotas_ofrecidas)
        and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id)
        and public.cuidador_elegible_aviso(v.id,ac.persona_id,am.mascota_id)
        and am.cubierta_por<>c.id
    ),'[]'::jsonb));
  if c.ronda<>v.ronda_cadena and c.respuesta is null then
    return resultado || jsonb_build_object('cobertura_individual',true,'renunciadas','[]'::jsonb,
      'mascotas','[]'::jsonb,'mensaje',null,'lugar',null,'telefono',null,'latitud',null,'longitud',null);
  end if;
  resultado:=resultado || jsonb_build_object('cobertura_individual',true,'renunciadas',c.mascotas_renunciadas,'mascotas',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',m.id,'nombre',m.nombre,'especie',m.especie,'dieta',m.dieta,'medicacion',m.medicacion,
      'alergias',m.alergias,'cuidados',m.cuidados,'veterinario_nombre',m.veterinario_nombre,
      'veterinario_telefono',m.veterinario_telefono,'campos_extra',m.campos_extra,
      'aceptada',am.cubierta_por = c.id) order by m.nombre)
    from public.avisos_mascotas am join public.mascotas m on m.id = am.mascota_id
    where am.aviso_id = v.id and am.mascota_id = any(c.mascotas_ofrecidas)
      and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id)
      and ((c.respuesta is null and am.cubierta_por is null) or am.cubierta_por = c.id)
  ),'[]'::jsonb));
  if c.respuesta is null and jsonb_array_length(resultado->'mascotas')=0 then
    resultado:=resultado||jsonb_build_object('mensaje',null,'lugar',null,'telefono',null,'latitud',null,'longitud',null);
  end if;
  return resultado;
end $$;
revoke all on function public.ver_alerta(text) from public;
grant execute on function public.ver_alerta(text) to anon,authenticated;
create or replace function public.responder_alerta_mascotas(p_token text,p_respuesta text,p_mascotas uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.avisos_cadena;
  v public.avisos;
  cantidad integer;
  nombres text;
begin
  if p_respuesta is null or p_respuesta not in ('me_encargo','no_puedo') then raise exception 'RESPUESTA_NO_VALIDA'; end if;
  select * into c from public.avisos_cadena where token=p_token;
  if not found then raise exception 'ALERTA_NO_VALIDA'; end if;
  select * into v from public.avisos where id=c.aviso_id for update;
  if not found or not v.cobertura_individual then raise exception 'ALERTA_NO_VALIDA'; end if;
  select * into c from public.avisos_cadena where token=p_token for update;
  if not found then raise exception 'ALERTA_NO_VALIDA'; end if;
  if v.creado_en < now() - interval '72 hours' then raise exception 'ALERTA_CADUCADA'; end if;
  if v.terminado_en is not null or v.resuelto_en is not null then raise exception 'ALERTA_RESUELTA'; end if;
  if c.ronda<>v.ronda_cadena then raise exception 'ALERTA_NO_VALIDA'; end if;
  if c.respuesta is not null then raise exception 'YA_HAS_RESPONDIDO'; end if;
  if not exists (select 1 from public.avisos_mascotas am where am.aviso_id=v.id
    and am.cubierta_por is null and am.mascota_id=any(c.mascotas_ofrecidas) and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id))
    then raise exception 'COBERTURA_CAMBIADA'; end if;
  if p_respuesta='me_encargo' then
    if coalesce(cardinality(p_mascotas),0)=0 then raise exception 'ELIGE_MASCOTA'; end if;
    update public.avisos_mascotas am set cubierta_por=c.id,aceptada_en=now()
      where am.aviso_id=v.id and am.cubierta_por is null
        and am.mascota_id=any(p_mascotas) and am.mascota_id=any(c.mascotas_ofrecidas)
        and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id);
    get diagnostics cantidad = row_count;
    if cantidad <> cardinality(p_mascotas) then raise exception 'COBERTURA_CAMBIADA'; end if; -- rollback atómico
  end if;
  update public.avisos_cadena set respuesta=p_respuesta,respondido_en=now() where id=c.id;
  if p_respuesta='me_encargo' and not exists (
    select 1 from public.avisos_mascotas am left join public.avisos_cadena ac on ac.id=am.cubierta_por
    where am.aviso_id=v.id and (am.cubierta_por is null or not public.cuidador_elegible_aviso(v.id,ac.persona_id,am.mascota_id))
  ) then
    select string_agg(distinct ac.nombre, ', ' order by ac.nombre) into nombres
      from public.avisos_mascotas am join public.avisos_cadena ac on ac.id=am.cubierta_por where am.aviso_id=v.id;
    update public.avisos set resuelto_en=now(),resuelto_por=nombres,cadena_agotada_en=null where id=v.id;
    perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v.id,'evento','me_encargo','ronda',v.ronda_cadena));
  else
    perform public.avanzar_cadena(v.id);
  end if;
end $$;
revoke all on function public.responder_alerta_mascotas(text,text,uuid[]) from public;
grant execute on function public.responder_alerta_mascotas(text,text,uuid[]) to anon,authenticated;


-- Renunciar sólo al compromiso de esta emergencia, no al permiso de la ficha.
-- Repetir exactamente una renuncia ya efectuada devuelve los mismos ids.
create function public.renunciar_ayuda_v2(p_token text,p_mascotas uuid[])
returns uuid[] language plpgsql security definer set search_path='' as $$
declare c public.avisos_cadena; v public.avisos; nuevas uuid[]; elegidas uuid[]; cantidad integer;
begin
  if p_mascotas is null or cardinality(p_mascotas)=0 or array_position(p_mascotas,null) is not null then raise exception 'ELIGE_MASCOTA'; end if;
  select coalesce(array_agg(distinct m order by m),'{}'::uuid[]) into elegidas from unnest(p_mascotas) x(m);
  select * into c from public.avisos_cadena where token=p_token;
  if not found then raise exception 'ALERTA_NO_VALIDA'; end if;
  select * into v from public.avisos where id=c.aviso_id for update;
  if not found or not v.cobertura_individual or v.terminado_en is not null then raise exception 'ALERTA_RESUELTA'; end if;
  if v.creado_en<=now()-interval '72 hours' then raise exception 'ALERTA_CADUCADA'; end if;
  select * into c from public.avisos_cadena where id=c.id for update;
  if not found or c.respuesta is distinct from 'me_encargo' then raise exception 'ALERTA_NO_VALIDA'; end if;
  if not exists(select 1 from public.avisos_mascotas am where am.aviso_id=v.id and am.mascota_id=any(c.mascotas_ofrecidas)
     and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id)) then raise exception 'ALERTA_NO_VALIDA'; end if;
  select coalesce(array_agg(m order by m),'{}'::uuid[]) into nuevas from unnest(elegidas) x(m) where not m=any(c.mascotas_renunciadas);
  if cardinality(nuevas)=0 then return elegidas; end if;
  update public.avisos_mascotas am set cubierta_por=null,aceptada_en=null,retirada_en=now()
    where am.aviso_id=v.id and am.cubierta_por=c.id and am.mascota_id=any(nuevas)
      and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id);
  get diagnostics cantidad=row_count;
  if cantidad<>cardinality(nuevas) then raise exception 'COBERTURA_CAMBIADA'; end if;
  update public.avisos_cadena set mascotas_renunciadas=mascotas_renunciadas||nuevas where id=c.id;
  perform public.reabrir_cadena_v2(v.id);
  perform public.avanzar_cadena(v.id);
  return elegidas;
end $$;
revoke all on function public.renunciar_ayuda_v2(text,uuid[]) from public;
grant execute on function public.renunciar_ayuda_v2(text,uuid[]) to anon,authenticated;

create or replace function public.estado_cobertura_aviso(p_aviso uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('individual',a.cobertura_individual,'agotada',a.cadena_agotada_en is not null,
    'mascotas',coalesce((
      select jsonb_agg(jsonb_build_object('nombre',am.nombre,'cuidador',c.nombre,
        'estado',case when am.cubierta_por is null then case when am.retirada_en is not null then 'reactivada' else 'pendiente' end
          when public.cuidador_elegible_aviso(a.id,c.persona_id,am.mascota_id) then 'confirmada'
          else 'revision' end) order by am.nombre)
      from public.avisos_mascotas am left join public.avisos_cadena c on c.id=am.cubierta_por
      where am.aviso_id=a.id),'[]'::jsonb))
  from public.avisos a where a.id=p_aviso and a.propietario_id=auth.uid() and a.tipo='accidente';
$$;
revoke all on function public.estado_cobertura_aviso(uuid) from public,anon;
grant execute on function public.estado_cobertura_aviso(uuid) to authenticated;

commit;
