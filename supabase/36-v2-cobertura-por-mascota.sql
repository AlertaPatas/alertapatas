-- 36 · V2: cobertura por mascota. Aplicar después de 35, junto con frontend V2.2.
-- Borrador pendiente de pruebas en PostgreSQL. Solo Supabase V2 aislado.
begin;
do $$
begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists (select 1 from public.ap_v2_guard where project_ref = 'cvuveafeczdcgclzkqoy') then
    raise exception 'Proyecto V2 incorrecto';
  end if;
  if exists (select 1 from public.avisos where tipo = 'accidente' and terminado_en is null
             and creado_en > now() - interval '72 hours') then
    raise exception 'Cierra los simulacros abiertos antes de migrar';
  end if;
end $$;

-- Distinguir los avisos históricos, sin reinterpretar sus respuestas.
alter table public.avisos add column cobertura_individual boolean not null default false;
alter table public.avisos_cadena add column mascotas_ofrecidas uuid[] not null default '{}';
create table public.avisos_mascotas (
  aviso_id uuid not null references public.avisos(id) on delete cascade,
  mascota_id uuid not null, -- identidad al iniciar, incluso si se elimina después
  nombre text not null,
  cubierta_por uuid references public.avisos_cadena(id) deferrable initially deferred,
  aceptada_en timestamptz,
  primary key (aviso_id, mascota_id),
  check ((cubierta_por is null) = (aceptada_en is null))
);
alter table public.avisos_mascotas enable row level security;
revoke all on public.avisos_mascotas from public, anon, authenticated;
grant select on public.avisos_mascotas to service_role;

-- Permisos vigentes, incluidos copropietarios. No vale estar asignado a otra mascota.
create function public.cuidador_elegible_aviso(p_aviso uuid, p_persona uuid, p_mascota uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.avisos a
    join public.personas_confianza pc on pc.propietario_id = a.propietario_id
    join public.confianza_mascotas cm on cm.persona_id = pc.id
    join public.mascotas m on m.id = cm.mascota_id
    where a.id = p_aviso and pc.id = p_persona and pc.estado = 'aceptada' and m.id = p_mascota
      and (m.propietario_id = a.propietario_id or exists (
        select 1 from public.mascota_propietarios mp where mp.mascota_id = m.id and mp.usuario_id = a.propietario_id))
  );
$$;
revoke all on function public.cuidador_elegible_aviso(uuid,uuid,uuid) from public, anon, authenticated;

-- La bandeja y los pasos de la cadena deben respetar la misma autorización que el enlace.
-- Para alertas nuevas, tener otras mascotas asignadas no basta: al menos una ofrecida sigue autorizada.
create function public.puedo_ver_paso_v2(p_paso uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.avisos_cadena c
    join public.avisos a on a.id=c.aviso_id
    join public.personas_confianza pc on pc.id=c.persona_id
      and pc.propietario_id=a.propietario_id and pc.estado='aceptada'
    where c.id=p_paso and pc.usuario_id=auth.uid()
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
create or replace function public.me_han_avisado(p_aviso uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.avisos_cadena c where c.aviso_id=p_aviso
    and public.puedo_ver_paso_v2(c.id));
$$;
revoke all on function public.me_han_avisado(uuid) from public, anon;
grant execute on function public.me_han_avisado(uuid) to authenticated;
drop policy if exists "Ver la cadena de mis alertas" on public.avisos_cadena;
create policy "Ver la cadena de mis alertas" on public.avisos_cadena for select to authenticated
  using (public.alerta_es_mia(aviso_id) or public.puedo_ver_paso_v2(id));

-- El cliente puede activar el nuevo recorrido únicamente si está instalada la migración.
create function public.cobertura_individual_disponible() returns boolean language sql stable as $$ select true $$;
revoke all on function public.cobertura_individual_disponible() from public, anon;
grant execute on function public.cobertura_individual_disponible() to authenticated;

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
     or v.resuelto_en is not null or v.cadena_agotada_en is not null then return; end if;
  -- Bloqueo del aviso + comprobación del último paso dentro del bloqueo: cron simultáneo
  -- no puede saltarse el tiempo de espera ni crear dos pasos.
  select * into ultimo from public.avisos_cadena c where c.aviso_id = v.id order by c.paso desc limit 1;
  select espera_cadena_min into espera from public.propietarios where id = v.propietario_id;
  if ultimo.id is not null and ultimo.respuesta is null
     and ultimo.avisado_en > now() - make_interval(mins => coalesce(espera,15))
     and exists (select 1 from public.avisos_mascotas am
       where am.aviso_id = v.id and am.cubierta_por is null
         and am.mascota_id = any(ultimo.mascotas_ofrecidas)
         and public.cuidador_elegible_aviso(v.id,ultimo.persona_id,am.mascota_id)) then return; end if;

  select pc.id, pc.nombre into candidato from public.personas_confianza pc
  where pc.propietario_id = v.propietario_id and pc.estado = 'aceptada'
    and not exists (select 1 from public.avisos_cadena c where c.aviso_id = v.id and c.persona_id = pc.id)
    and exists (select 1 from public.avisos_mascotas am where am.aviso_id = v.id and am.cubierta_por is null
      and public.cuidador_elegible_aviso(v.id,pc.id,am.mascota_id))
  order by pc.orden,pc.creado_en,pc.id limit 1;

  if not found then
    update public.avisos set cadena_agotada_en = now() where id = v.id;
    perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v.id,'evento','sin_respuesta'));
    return;
  end if;
  select array_agg(am.mascota_id order by am.mascota_id) into ofrecidas from public.avisos_mascotas am
    where am.aviso_id = v.id and am.cubierta_por is null and public.cuidador_elegible_aviso(v.id,candidato.id,am.mascota_id);
  if coalesce(cardinality(ofrecidas),0) = 0 then return; end if; -- permisos cambiaron durante la consulta; cron reintentará
  select coalesce(max(paso),0)+1 into v_paso from public.avisos_cadena where aviso_id = v.id;
  insert into public.avisos_cadena(aviso_id,persona_id,nombre,paso,mascotas_ofrecidas)
    values (v.id,candidato.id,candidato.nombre,v_paso,ofrecidas) returning id into v_id;
  perform public.llamar_enviar_aviso(jsonb_build_object('cadena_id',v_id));
end $$;
revoke all on function public.avanzar_cadena(uuid) from public, anon, authenticated;

create or replace function public.empezar_cadena()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.avisos set cobertura_individual = true where id = new.id;
  insert into public.avisos_mascotas(aviso_id,mascota_id,nombre)
    select new.id,m.id,m.nombre from public.mascotas m
    where m.propietario_id = new.propietario_id or exists (
      select 1 from public.mascota_propietarios mp where mp.mascota_id = m.id and mp.usuario_id = new.propietario_id);
  perform public.avanzar_cadena(new.id);
  return new;
end $$;
-- Sin capturar errores: si no se puede inicializar la cobertura, no fingir que el registro tuvo éxito.
revoke all on function public.empezar_cadena() from public, anon, authenticated;

create or replace function public.revisar_cadenas()
returns void language plpgsql security definer set search_path = '' as $$
declare v record;
begin
  -- avanzar_cadena comprueba espera y elegibilidad dentro de la fila bloqueada.
  for v in select id from public.avisos where tipo = 'accidente' and cobertura_individual
    and terminado_en is null and resuelto_en is null and cadena_agotada_en is null
    and creado_en > now() - interval '24 hours'
  loop
    perform public.avanzar_cadena(v.id);
  end loop;
end $$;
revoke all on function public.revisar_cadenas() from public, anon, authenticated;

-- El enlace histórico conserva el resultado original, nunca inventa cobertura.
alter function public.ver_alerta(text) rename to ver_alerta_anterior_v2;
revoke all on function public.ver_alerta_anterior_v2(text) from public, anon, authenticated;
create function public.ver_alerta(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.avisos; c public.avisos_cadena; resultado jsonb;
begin
  select * into c from public.avisos_cadena where token = p_token;
  if not found then return null; end if;
  select * into v from public.avisos where id = c.aviso_id and creado_en > now() - interval '72 hours';
  if not found then return null; end if;
  resultado := public.ver_alerta_anterior_v2(p_token);
  if resultado is null or not v.cobertura_individual then return resultado; end if;
  if not exists (select 1 from public.avisos_mascotas am where am.aviso_id=v.id
    and am.mascota_id=any(c.mascotas_ofrecidas) and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id)) then
    return null;
  end if;
  -- Mostrar solo las mascotas ofrecidas y aún autorizadas (o ya aceptadas por este mismo paso).
  return resultado || jsonb_build_object('cobertura_individual',true,'mascotas',coalesce((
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
end $$;
revoke all on function public.ver_alerta(text) from public;
grant execute on function public.ver_alerta(text) to anon,authenticated;

-- Aceptación explícita de los animales seleccionados; ni doble asignación ni aceptación
-- de animales que no eran visibles / ya estaban cubiertos cuando se confirma.
create function public.responder_alerta_mascotas(p_token text,p_respuesta text,p_mascotas uuid[])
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
  if c.respuesta is not null then raise exception 'YA_HAS_RESPONDIDO'; end if;
  if not exists (select 1 from public.avisos_mascotas am where am.aviso_id=v.id
    and am.mascota_id=any(c.mascotas_ofrecidas) and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id))
    then raise exception 'ALERTA_NO_VALIDA'; end if;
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
    update public.avisos set resuelto_en=now(),resuelto_por=nombres where id=v.id;
    perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v.id,'evento','me_encargo'));
  else
    perform public.avanzar_cadena(v.id);
  end if;
end $$;
revoke all on function public.responder_alerta_mascotas(text,text,uuid[]) from public;
grant execute on function public.responder_alerta_mascotas(text,text,uuid[]) to anon,authenticated;

-- Clientes antiguos NO pueden cerrar todas las mascotas mediante el RPC anterior.
create or replace function public.responder_alerta(p_token text,p_respuesta text)
returns void language plpgsql security definer set search_path = '' as $$
begin raise exception 'ACTUALIZA_PAGINA'; end $$;
revoke all on function public.responder_alerta(text,text) from public;
grant execute on function public.responder_alerta(text,text) to anon,authenticated;

-- Cobertura visible solamente al propietario. No se exponen tokens ni identificadores de contactos.
create function public.estado_cobertura_aviso(p_aviso uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('individual',a.cobertura_individual,'agotada',a.cadena_agotada_en is not null,
    'mascotas',coalesce((
      select jsonb_agg(jsonb_build_object('nombre',am.nombre,'cuidador',c.nombre,
        'estado',case when am.cubierta_por is null then 'pendiente'
          when public.cuidador_elegible_aviso(a.id,c.persona_id,am.mascota_id) then 'confirmada'
          else 'revision' end) order by am.nombre)
      from public.avisos_mascotas am left join public.avisos_cadena c on c.id=am.cubierta_por
      where am.aviso_id=a.id),'[]'::jsonb))
  from public.avisos a where a.id=p_aviso and a.propietario_id=auth.uid() and a.tipo='accidente';
$$;
revoke all on function public.estado_cobertura_aviso(uuid) from public,anon;
grant execute on function public.estado_cobertura_aviso(uuid) to authenticated;
commit;
