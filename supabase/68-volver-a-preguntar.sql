-- 68: que ninguna mascota se quede sin cuidador si todavía se puede preguntar a alguien.
--   · Cuando no queda nadie más, se vuelve a preguntar a quien ya respondió y dejó esa mascota
--     sin saber que era la última opción (una vez por ronda, a todas esas personas a la vez).
--   · A cada contacto se le dice si no hay nadie más para una mascota.
--   · Quien elige a sus contactos ve si reciben los avisos por email y en el móvil.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 67 y ANTES de publicar la web. Se puede repetir.
begin;

alter table public.avisos_cadena
  add column if not exists repregunta boolean not null default false,
  add column if not exists mascotas_sin_alternativa uuid[] not null default '{}';
alter table public.avisos_cadena drop constraint if exists avisos_cadena_aviso_id_persona_id_ronda_key;
alter table public.avisos_cadena drop constraint if exists avisos_cadena_un_turno_por_ronda;
alter table public.avisos_cadena add constraint avisos_cadena_un_turno_por_ronda unique (aviso_id,persona_id,ronda,repregunta);

-- ¿Hay otro contacto que pueda cuidar de esta mascota: uno al que aún no le ha tocado o que
-- está dentro de su tiempo para responder?
create or replace function public.queda_otra_persona_v2(p_aviso uuid,p_persona uuid,p_mascota uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.avisos a
    join public.propietarios d on d.id=a.propietario_id
    join public.personas_confianza pc on pc.propietario_id=a.propietario_id and pc.estado='aceptada'
    where a.id=p_aviso and pc.id is distinct from p_persona
      and public.cuidador_elegible_aviso(a.id,pc.id,p_mascota)
      and case when exists(select 1 from public.avisos_cadena x where x.aviso_id=a.id and x.persona_id=pc.id and x.ronda=a.ronda_cadena)
        then exists(select 1 from public.avisos_cadena x where x.aviso_id=a.id and x.persona_id=pc.id and x.ronda=a.ronda_cadena
          and x.respuesta is null and x.sin_entrega_en is null and p_mascota=any(x.mascotas_ofrecidas)
          and x.avisado_en>now()-make_interval(mins=>coalesce(d.espera_cadena_min,15)))
        else not exists(select 1 from public.avisos_cadena x where x.aviso_id=a.id and x.persona_id=pc.id
          and x.respuesta is not null and p_mascota=any(x.mascotas_ofrecidas)) end
  );
$$;
revoke all on function public.queda_otra_persona_v2(uuid,uuid,uuid) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.avanzar_cadena(p_aviso uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.avisos;
  ultimo public.avisos_cadena;
  candidato record;
  ofrecidas uuid[];
  v_paso smallint;
  v_id uuid;
  espera integer;
  eliminadas integer;
  nombres text;
  nuevos uuid[] := '{}';
begin
  select * into v from public.avisos where id = p_aviso for update;
  if not found or v.tipo <> 'accidente' or not v.cobertura_individual or v.terminado_en is not null
     then return; end if;
  -- Quitar del conjunto activo solo fichas que han desaparecido realmente.
  -- No confundir la revocación del acceso con la eliminación de la mascota.
  delete from public.avisos_mascotas am where am.aviso_id=v.id
    and not exists(select 1 from public.mascotas m where m.id=am.mascota_id);
  get diagnostics eliminadas=row_count;
  if eliminadas>0 then
    update public.avisos set mascotas_eliminadas_v2=mascotas_eliminadas_v2+eliminadas where id=v.id;
  end if;
  if not exists(select 1 from public.avisos_mascotas am where am.aviso_id=v.id) then
    -- El accidente puede seguir activo, aunque no tenga mascotas asociadas.
    update public.avisos set resuelto_en=null,resuelto_por=null,cadena_agotada_en=null
      where id=v.id and (resuelto_en is not null or resuelto_por is not null or cadena_agotada_en is not null);
    update public.eventos_aviso_v2 set caduca_en=now() where aviso_id=v.id and caduca_en>now()
      and tipo in ('paso','sin_respuesta','me_encargo','cobertura_perdida');
    return;
  end if;
  if eliminadas>0 and not exists(
    select 1 from public.avisos_mascotas am left join public.avisos_cadena ac on ac.id=am.cubierta_por
    where am.aviso_id=v.id and (am.cubierta_por is null or not public.cuidador_elegible_aviso(v.id,ac.persona_id,am.mascota_id))
  ) then
    select string_agg(distinct ac.nombre, ', ' order by ac.nombre) into nombres
      from public.avisos_mascotas am join public.avisos_cadena ac on ac.id=am.cubierta_por where am.aviso_id=v.id;
    update public.avisos set resuelto_en=coalesce(resuelto_en,now()),resuelto_por=nombres,cadena_agotada_en=null where id=v.id;
    if v.resuelto_en is null and v.creado_en>now()-interval '72 hours' then
      perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v.id,'evento','me_encargo','ronda',v.ronda_cadena));
    end if;
    return;
  end if;
  if v.creado_en<=now()-interval '72 hours' then return; end if;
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
  if ultimo.id is not null and not ultimo.repregunta and ultimo.respuesta is null and ultimo.sin_entrega_en is null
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
    -- Antes de darlo por perdido, volver a preguntar a la vez a quien ya respondió y dejó una
    -- mascota sin saber que no quedaba nadie más. Nunca a quien renunció a ella, ni a quien
    -- dijo que no sabiéndolo. Los pasos se crean antes del evento, cuya clave usa el último paso.
    select coalesce(max(paso),0) into v_paso from public.avisos_cadena where aviso_id=v.id;
    for candidato in
      select pc.id,pc.nombre,array_agg(am.mascota_id order by am.mascota_id) mascotas
      from public.personas_confianza pc join public.avisos_mascotas am on am.aviso_id=v.id and am.cubierta_por is null
      where pc.propietario_id=v.propietario_id and pc.estado='aceptada'
        and public.cuidador_elegible_aviso(v.id,pc.id,am.mascota_id)
        and exists(select 1 from public.avisos_cadena x where x.aviso_id=v.id and x.persona_id=pc.id
          and x.respuesta is not null and am.mascota_id=any(x.mascotas_ofrecidas))
        and not exists(select 1 from public.avisos_cadena x where x.aviso_id=v.id and x.persona_id=pc.id
          and (am.mascota_id=any(x.mascotas_renunciadas) or am.mascota_id=any(x.mascotas_sin_alternativa)
            or (x.repregunta and x.ronda=v.ronda_cadena)))
      group by pc.id,pc.nombre,pc.orden,pc.creado_en order by pc.orden,pc.creado_en,pc.id
    loop
      v_paso:=v_paso+1;
      insert into public.avisos_cadena(aviso_id,persona_id,nombre,paso,mascotas_ofrecidas,ronda,repregunta)
        values(v.id,candidato.id,candidato.nombre,v_paso,candidato.mascotas,v.ronda_cadena,true) returning id into v_id;
      nuevos:=nuevos||v_id;
    end loop;
    foreach v_id in array nuevos loop
      perform public.llamar_enviar_aviso(jsonb_build_object('cadena_id',v_id));
    end loop;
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
end $function$;

CREATE OR REPLACE FUNCTION public.responder_alerta_mascotas(p_token text, p_respuesta text, p_mascotas uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  update public.avisos_cadena set respuesta=p_respuesta,respondido_en=now(),
    -- Las que deja sabiendo que no queda nadie más: no se le vuelve a preguntar por ellas
    mascotas_sin_alternativa=coalesce((select array_agg(am.mascota_id order by am.mascota_id) from public.avisos_mascotas am
      where am.aviso_id=v.id and am.cubierta_por is null and am.mascota_id=any(c.mascotas_ofrecidas)
        and not public.queda_otra_persona_v2(v.id,c.persona_id,am.mascota_id)),'{}'::uuid[])
    where id=c.id;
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
end $function$;

CREATE OR REPLACE FUNCTION public.ver_alerta_sin_aportaciones_v2(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  resultado:=resultado || jsonb_build_object('cobertura_individual',true,'renunciadas',c.mascotas_renunciadas,'repregunta',c.repregunta,'mascotas',coalesce((
    select jsonb_agg(jsonb_build_object(
      'id',m.id,'nombre',m.nombre,'especie',m.especie,'dieta',m.dieta,'medicacion',m.medicacion,
      'alergias',m.alergias,'cuidados',m.cuidados,'veterinario_nombre',m.veterinario_nombre,
      'veterinario_telefono',m.veterinario_telefono,'campos_extra',m.campos_extra,
      'aceptada',am.cubierta_por = c.id,
      'sin_alternativa',v.terminado_en is null and not public.queda_otra_persona_v2(v.id,c.persona_id,m.id)) order by m.nombre)
    from public.avisos_mascotas am join public.mascotas m on m.id = am.mascota_id
    where am.aviso_id = v.id and am.mascota_id = any(c.mascotas_ofrecidas)
      and public.cuidador_elegible_aviso(v.id,c.persona_id,am.mascota_id)
      and ((c.respuesta is null and am.cubierta_por is null) or am.cubierta_por = c.id)
  ),'[]'::jsonb));
  if c.respuesta is null and jsonb_array_length(resultado->'mascotas')=0 then
    resultado:=resultado||jsonb_build_object('mensaje',null,'lugar',null,'telefono',null,'latitud',null,'longitud',null);
  end if;
  return resultado;
end $function$;

CREATE OR REPLACE FUNCTION public.contexto_entrega_v2(p_entrega uuid, p_lease uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.entregas_aviso_v2; e public.eventos_aviso_v2; a public.avisos; d record; m public.mascotas;
  ap public.aportaciones_emergencia_v2; paso public.avisos_cadena; dueno public.propietarios;
  v_email text; v_movil jsonb; de_mascota boolean; completo boolean; nombres text[]; permitidos text[]; v_solas text[]; v_repreguntados text[];
begin
  select * into t from public.entregas_aviso_v2 where id=p_entrega and lease_id=p_lease
    and estado='en_proceso' and lease_hasta>now()+interval '15 seconds';
  if not found then return null; end if;
  select * into d from public.destino_vigente_entrega_v2(t.id);
  if not found then return null; end if;
  select * into e from public.eventos_aviso_v2 where id=t.evento_id;
  select * into a from public.avisos where id=e.aviso_id;
  select * into dueno from public.propietarios where id=a.propietario_id;
  if d.usuario_id is not null then
    -- Una búsqueda sin cuenta («He perdido a mi mascota») todavía no ha confirmado su email.
    select lower(btrim(case when u.email_confirmed_at is not null and nullif(u.email,'') is not null then u.email
      when coalesce(u.is_anonymous,false) then coalesce(nullif(u.email,''),nullif(u.email_change,'')) end)) into v_email
      from auth.users u where u.id=d.usuario_id;
  else
    select lower(btrim(p.email)) into v_email from public.personas_confianza p where p.id=d.persona_id and p.estado='aceptada';
  end if;
  select solo_para into permitidos from public.entorno_v2;
  if permitidos is not null and not coalesce(v_email=any(permitidos),false) then return null; end if;
  if t.canal='push' then
    select jsonb_build_object('endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth) into v_movil
      from public.suscripciones_push s where s.id=t.suscripcion_id and s.usuario_id=d.usuario_id;
    if v_movil is null then return null; end if;
  elsif nullif(v_email,'') is null then return null; end if;
  if a.mascota_id is not null then select * into m from public.mascotas where id=a.mascota_id; end if;
  if t.alcance='contacto' and a.tipo='accidente' then
    select p.* into paso from public.avisos_cadena p
      where p.aviso_id=a.id and p.persona_id=d.persona_id and (e.cadena_id is null or p.id=e.cadena_id)
        and (e.tipo in ('estoy_bien','aportacion') or p.ronda=e.ronda)
      order by p.paso desc limit 1;
    if paso.token is null then return null; end if;
  end if;
  if e.tipo='aportacion' then
    select * into ap from public.aportaciones_emergencia_v2 where solicitud=split_part(e.clave,':',3)::uuid;
    if not found then return null; end if;
  end if;
  de_mascota:=a.tipo in ('encontrada','perdida','en_casa','busqueda_quitada','traspaso_mascota');
  completo:=(t.alcance<>'copropietario' or de_mascota) and e.tipo in ('nuevo','paso','sin_respuesta','aportacion') and a.tipo<>'objeto_encontrado';
  if t.alcance='copropietario' and not de_mascota then
    select array_agg(x.nombre order by x.nombre) into nombres from public.mascotas x
      where (x.propietario_id=d.usuario_id or exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=x.id and mp.usuario_id=d.usuario_id))
        and (x.propietario_id=a.propietario_id or exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=x.id and mp.usuario_id=a.propietario_id));
  end if;
  if paso.id is not null and e.tipo in ('paso','sin_respuesta') then
    select array_agg(am.nombre order by am.nombre) into v_solas from public.avisos_mascotas am
      where am.aviso_id=a.id and am.cubierta_por is null and am.mascota_id=any(paso.mascotas_ofrecidas)
        and public.cuidador_elegible_aviso(a.id,paso.persona_id,am.mascota_id)
        and not public.queda_otra_persona_v2(a.id,paso.persona_id,am.mascota_id);
  elsif t.alcance='propietario' and e.tipo='sin_respuesta' then
    select array_agg(x.nombre order by x.paso) into v_repreguntados from public.avisos_cadena x
      where x.aviso_id=a.id and x.ronda=e.ronda and x.repregunta and x.respuesta is null and x.sin_entrega_en is null;
  end if;
  return jsonb_build_object('repregunta',coalesce(paso.repregunta,false),'sin_alternativa',to_jsonb(v_solas),
    'repreguntados',to_jsonb(v_repreguntados),'entrega',t.id,'canal',t.canal,'alcance',t.alcance,'tipo_evento',e.tipo,
    'email',v_email,'movil',v_movil,'token',paso.token,'se_encargaba',coalesce(paso.respuesta='me_encargo',false),
    'propietario',case when t.alcance='copropietario' and not de_mascota then null else dueno.nombre end,
    'espera',coalesce(dueno.espera_cadena_min,15),
    'mascota',m.nombre,'codigo_placa',m.codigo_placa,'mascotas',to_jsonb(nombres),
    'aviso',jsonb_build_object('id',a.id,'tipo',a.tipo,'es_prueba',a.es_prueba,'resuelto_por',
        case when t.alcance='copropietario' then null else a.resuelto_por end,
      'mensaje',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.mensaje else ap.mensaje end end,
      'lugar',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.lugar else ap.lugar end end,
      'telefono',case when completo then case when ap.solicitud is null then a.telefono else ap.telefono end end,
      'latitud',case when completo then case when ap.solicitud is null then a.latitud else ap.latitud end end,
      'longitud',case when completo then case when ap.solicitud is null then a.longitud else ap.longitud end end,
      'creado_en',coalesce(ap.creado_en,a.creado_en)));
end $function$;

CREATE OR REPLACE FUNCTION public.destinatarios_evento_v2(p_evento uuid)
 RETURNS TABLE(destinatario text, usuario_id uuid, persona_id uuid, alcance text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with contexto as (
    select e.id evento,e.tipo evento_tipo,e.cadena_id,e.ronda,e.creado_en evento_en,
      a.id aviso,a.tipo aviso_tipo,a.propietario_id,a.mascota_id,a.ronda_cadena,
      a.terminado_en,a.resuelto_en,a.cadena_agotada_en,a.creado_por,a.cobertura_individual,a.es_prueba,a.creado_en aviso_en,
      (e.tipo='nuevo' and a.mascota_id is not null and a.tipo in ('perdida','en_casa','busqueda_quitada','encontrada')) aviso_de_mascota
    from public.eventos_aviso_v2 e join public.avisos a on a.id=e.aviso_id
    where e.id=p_evento and e.caduca_en>now()
      and (e.tipo in ('nuevo','estoy_bien') or (a.terminado_en is null and (e.tipo='aportacion' or e.ronda=a.ronda_cadena)))
      and not (e.tipo='nuevo' and a.tipo='accidente' and a.terminado_en is not null)
      and (e.tipo<>'sin_respuesta' or (a.cadena_agotada_en is not null and e.clave=a.id||':sin_respuesta:'||a.ronda_cadena||':'||(select coalesce(max(ac.paso),0) from public.avisos_cadena ac where ac.aviso_id=a.id)))
      and (e.tipo<>'me_encargo' or a.resuelto_en is not null)
      and (e.tipo<>'cobertura_perdida' or a.resuelto_en is null)
  ), mascotas_afectadas as (
    select c.evento,m.id mascota,m.propietario_id titular
    from contexto c join public.mascotas m on
      m.id=c.mascota_id
      or (c.aviso_tipo='accidente' and exists(
        select 1 from public.avisos_mascotas am where am.aviso_id=c.aviso and am.mascota_id=m.id))
      or (c.aviso_tipo='casa' and (m.propietario_id=c.propietario_id or exists(
        select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id)))
    -- El propietario original debe conservar acceso a la mascota, también al reintentar.
    where m.propietario_id=c.propietario_id or exists(
      select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id)
  ), candidatos as (
    select c.propietario_id usuario,null::uuid persona,'propietario' rol,1 prioridad
      from contexto c where c.evento_tipo<>'paso'
    union all
    select ma.titular,null::uuid,'copropietario',2
      from contexto c join mascotas_afectadas ma on ma.evento=c.evento
      where c.evento_tipo<>'paso' and c.aviso_tipo<>'confianza_baja' and ma.titular<>c.propietario_id
    union all
    select mp.usuario_id,null::uuid,'copropietario',2
      from contexto c join mascotas_afectadas ma on ma.evento=c.evento
      join public.mascota_propietarios mp on mp.mascota_id=ma.mascota
      where c.evento_tipo<>'paso' and c.aviso_tipo<>'confianza_baja' and mp.usuario_id<>c.propietario_id
    union all
    select pc.usuario_id,pc.id,'contacto',3
      from contexto c join public.personas_confianza pc on pc.estado='aceptada' and (pc.propietario_id=c.propietario_id
        or (c.aviso_de_mascota and exists(select 1 from public.contactos_vigentes_mascota_v2(c.mascota_id) cm where cm.id=pc.id)))
      where (pc.usuario_id is not null or nullif(btrim(pc.email),'') is not null)
      and (
        (c.evento_tipo='paso' and c.terminado_en is null and c.resuelto_en is null and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.id=c.cadena_id and ac.persona_id=pc.id and ac.respuesta is null
            and am.cubierta_por is null and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)))
        or (c.evento_tipo in ('sin_respuesta','me_encargo','estoy_bien') and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.aviso_id=c.aviso and ac.persona_id=pc.id and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)
            and (c.evento_tipo='estoy_bien'
              or (c.evento_tipo='me_encargo' and ac.respuesta is null)
              or (c.evento_tipo='sin_respuesta' and ac.ronda=c.ronda and not ac.repregunta and ac.respuesta is null and am.cubierta_por is null))))
        -- Información nueva: a quien tiene mascotas a su cargo o aún puede ayudar. Pasadas doce
        -- horas puede ser otro accidente: también a quien dijo que no podía.
        or (c.evento_tipo='aportacion' and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.aviso_id=c.aviso and ac.persona_id=pc.id and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)
            and (c.evento_en>c.aviso_en+interval '12 hours' or am.cubierta_por=ac.id
              or (am.cubierta_por is null and ac.respuesta is null))))
        or (c.evento_tipo='nuevo' and exists(
          select 1 from mascotas_afectadas ma join public.confianza_mascotas cm on cm.mascota_id=ma.mascota
          join public.mascotas m on m.id=ma.mascota
          where ma.evento=c.evento and cm.persona_id=pc.id
            and (not c.aviso_de_mascota or exists(select 1 from public.contactos_vigentes_mascota_v2(ma.mascota) cv where cv.id=pc.id))
            and (c.aviso_tipo in ('casa','perdida','en_casa','busqueda_quitada')
              or (c.aviso_tipo='encontrada' and m.modo_perdida))))
      )
  ), identificados as (
    select coalesce('u:'||usuario,'p:'||persona) identidad,usuario,persona,rol,prioridad
    from candidatos cross join contexto c
    where (usuario is not null or persona is not null)
      -- En un simulacro solo se avisa a los contactos. Quien pulsa «Estoy bien» ya lo sabe.
      and (rol='contacto' or not c.es_prueba)
      and not (rol='propietario' and c.evento_tipo='estoy_bien')
      and not (rol='copropietario' and c.evento_tipo='aportacion')
  ), por_identidad as (
    select distinct on (i.identidad) i.identidad,i.usuario,i.persona,i.rol,i.prioridad
    from identificados i cross join contexto c
    where not (c.aviso_tipo in ('perdida','en_casa','busqueda_quitada')
      and i.usuario is not distinct from c.creado_por and c.creado_por is not null)
    order by i.identidad,i.prioridad,i.persona nulls first
  ), por_correo as (
    select i.*, case when c.aviso_de_mascota and i.usuario is null
      then 'e:'||encode(extensions.digest(lower(btrim(pc.email)),'sha256'),'hex') else i.identidad end agrupacion
    from por_identidad i cross join contexto c
    left join public.personas_confianza pc on pc.id=i.persona
    where not (c.aviso_de_mascota and i.usuario is null and exists(
      select 1 from auth.users u
      where u.email_confirmed_at is not null and lower(btrim(u.email))=lower(btrim(pc.email))
        and ((c.aviso_tipo in ('perdida','en_casa','busqueda_quitada') and u.id=c.creado_por)
          or exists(select 1 from por_identidad j where j.usuario=u.id))))
  )
  select distinct on (i.agrupacion) i.agrupacion,i.usuario,i.persona,i.rol
  from por_correo i
  order by i.agrupacion,i.prioridad,i.persona nulls first;
$function$;

-- Cómo recibe los avisos cada contacto que ha aceptado: por email y con notificaciones en el móvil.
-- Solo para quien eligió a esos contactos, y sin direcciones ni aparatos: únicamente sí o no.
create or replace function public.canales_contactos_v2()
returns table(persona_id uuid,email boolean,movil boolean) language sql stable security definer set search_path = '' as $$
  select pc.id,
    case when pc.usuario_id is null then nullif(btrim(pc.email),'') is not null
      else exists(select 1 from auth.users u where u.id=pc.usuario_id and u.email_confirmed_at is not null and nullif(u.email,'') is not null) end,
    exists(select 1 from public.suscripciones_push s where s.usuario_id=pc.usuario_id)
  from public.personas_confianza pc
  where pc.propietario_id=auth.uid() and pc.estado='aceptada';
$$;
revoke all on function public.canales_contactos_v2() from public,anon;
grant execute on function public.canales_contactos_v2() to authenticated;

commit;
