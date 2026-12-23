-- 56 · V2: retirar fichas eliminadas del alcance de emergencias abiertas sin cerrar el accidente.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.borrar_mascota_con_placas_v2(uuid,text)') is null then raise exception 'Aplica primero la migración 55'; end if;
end $$;
alter table public.avisos add column mascotas_eliminadas_v2 integer not null default 0 check(mascotas_eliminadas_v2>=0);
create index avisos_mascotas_por_mascota_v2 on public.avisos_mascotas(mascota_id, aviso_id);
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
  eliminadas integer;
  nombres text;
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
    and a.terminado_en is null and (
      exists(select 1 from public.avisos_mascotas am where am.aviso_id=a.id
        and not exists(select 1 from public.mascotas m where m.id=am.mascota_id))
      or (a.creado_en>now()-interval '72 hours'
        and exists(select 1 from public.avisos_mascotas am where am.aviso_id=a.id)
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
      and not public.cuidador_elegible_aviso(a.id,ac.persona_id,am.mascota_id)))))
    order by a.id
  loop
    perform public.avanzar_cadena(v.id);
  end loop;
end $$;
revoke all on function public.revisar_cadenas() from public,anon,authenticated;

-- Después del borrado efectivo: mismos bloqueos que al responder, pasos históricos
-- conservados pero sin acceso a las fichas eliminadas.
create function public.recalcular_emergencias_al_borrar_v2()
returns trigger language plpgsql security definer set search_path='' as $$
declare v record;
begin
  for v in select a.id from public.avisos a join public.avisos_mascotas am on am.aviso_id=a.id
    where am.mascota_id=old.id and a.terminado_en is null and a.tipo='accidente' and a.cobertura_individual
    order by a.id
  loop
    perform public.avanzar_cadena(v.id);
  end loop;
  return old;
end $$;
revoke all on function public.recalcular_emergencias_al_borrar_v2() from public,anon,authenticated;
create trigger al_borrar_mascota_recalcular_emergencias_v2 after delete on public.mascotas
  for each row execute function public.recalcular_emergencias_al_borrar_v2();
create or replace function public.estado_cobertura_aviso(p_aviso uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('individual',a.cobertura_individual,'eliminadas',a.mascotas_eliminadas_v2,'agotada',a.cadena_agotada_en is not null,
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

-- Las emergencias cerradas quedan como historial. Las abiertas ya huérfanas
-- se reparan en la próxima revisión periódica, sin escanear ni enviar por esta migración.
commit;
