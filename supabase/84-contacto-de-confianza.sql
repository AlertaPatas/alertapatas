-- 84: el camino del contacto de confianza: poder decir que no, cómo recoger a la mascota y llamar a quien ha tenido la emergencia.
--   · «No puedo ser su contacto»: la invitación queda marcada y se avisa una vez a quien la mandó. El enlace sigue sirviendo si cambia de idea.
--   · «Cómo recogerla»: quién tiene llaves, dónde está el transportín… Va en su propia tabla, como la carta: quien puede leer la ficha no puede leer esto.
--     Un contacto solo lo lee en una emergencia real, cuando ha aceptado cuidar de esa mascota, y hasta «Estoy bien». En un simulacro, no.
--   · La alerta lleva el teléfono de quien ha tenido la emergencia, solo mientras el contacto tenga mascotas que atender en ella.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 83 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regclass('public.cartas_v2') is null then raise exception 'Aplica primero el SQL 82'; end if;
end $$;

-- ============ 1. Decir que no a la invitación ============
alter table public.personas_confianza add column if not exists rechazada_en timestamptz;

-- La negativa deja de contar si acepta, o si la invitación pasa a ser para otra dirección.
create or replace function public.olvidar_rechazo_v2() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.estado is distinct from old.estado or lower(btrim(coalesce(new.email,''))) is distinct from lower(btrim(coalesce(old.email,''))) then new.rechazada_en:=null; end if;
  return new;
end $$;
revoke all on function public.olvidar_rechazo_v2() from public,anon,authenticated;
drop trigger if exists olvidar_rechazo_v2 on public.personas_confianza;
create trigger olvidar_rechazo_v2 before update of estado,email on public.personas_confianza
  for each row execute function public.olvidar_rechazo_v2();

create or replace function public.rechazar_invitacion_v2(p_codigo text) returns void
language plpgsql security definer set search_path='' as $$
declare v public.personas_confianza;
begin
  select * into v from public.personas_confianza where codigo=p_codigo for update;
  if not found or v.estado<>'pendiente' then raise exception 'INVITACION_NO_VALIDA'; end if;
  if v.propietario_id=auth.uid() then raise exception 'INVITACION_PROPIA'; end if;
  if v.rechazada_en is not null then return; end if;   -- ya lo dijo: no se repite el aviso
  update public.personas_confianza set rechazada_en=now() where id=v.id;
  perform public.anotar_baja_contacto_v2(v.propietario_id,v.nombre,array(select cm.mascota_id from public.confianza_mascotas cm where cm.persona_id=v.id),null);
end $$;
revoke all on function public.rechazar_invitacion_v2(text) from public,anon,authenticated;
grant execute on function public.rechazar_invitacion_v2(text) to anon,authenticated;

-- La de siempre, y además si ya dijo que no.
drop function if exists public.ver_invitacion(text);
create function public.ver_invitacion(p_codigo text)
returns table(propietario_nombre text,persona_nombre text,estado text,mascotas text,email text,con_cuenta boolean,rechazada boolean)
language sql stable security definer set search_path='' as $$
  select p.nombre,pc.nombre,pc.estado,
    (select string_agg(m.nombre,', ' order by m.nombre) from public.confianza_mascotas cm join public.mascotas m on m.id=cm.mascota_id where cm.persona_id=pc.id),
    pc.email,pc.usuario_id is not null,pc.rechazada_en is not null
  from public.personas_confianza pc join public.propietarios p on p.id=pc.propietario_id where pc.codigo=p_codigo; $$;
revoke all on function public.ver_invitacion(text) from public;
grant execute on function public.ver_invitacion(text) to anon,authenticated;

-- ============ 2. Cómo recogerla ============
create table if not exists public.recogidas_v2(
  mascota_id uuid primary key references public.mascotas(id) on delete cascade,
  texto text not null check(char_length(texto) between 1 and 500),
  autor_id uuid not null references public.propietarios(id) on delete cascade,
  actualizada_en timestamptz not null default clock_timestamp()
);
create index if not exists recogidas_autor_idx on public.recogidas_v2(autor_id);
alter table public.recogidas_v2 enable row level security;
revoke all on public.recogidas_v2 from public,anon,authenticated;
grant select on public.recogidas_v2 to authenticated;
drop policy if exists "Leer cómo recoger a mis mascotas" on public.recogidas_v2;
create policy "Leer cómo recoger a mis mascotas" on public.recogidas_v2 for select to authenticated using (public.es_mi_mascota(mascota_id::text));

-- p_version: la fecha de lo que se estaba cambiando (vacía si no había). Un texto vacío lo elimina.
create or replace function public.guardar_recogida_v2(p_mascota uuid,p_texto text,p_version timestamptz default null) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare r public.recogidas_v2; limpio text:=btrim(coalesce(p_texto,''),E' \n\r\t'); fecha timestamptz;
begin
  if auth.uid() is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform 1 from public.mascotas where id=p_mascota for update;
  if not found or not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if char_length(limpio)>500 then raise exception 'RECOGIDA_LARGA'; end if;
  select * into r from public.recogidas_v2 where mascota_id=p_mascota;
  if coalesce(r.texto,'')=limpio then return r.actualizada_en; end if;   -- repetir la petición no cambia nada
  if r.actualizada_en is distinct from p_version then raise exception 'RECOGIDA_CAMBIADA'; end if;
  if limpio='' then delete from public.recogidas_v2 where mascota_id=p_mascota; return null; end if;
  insert into public.recogidas_v2 as k(mascota_id,texto,autor_id) values(p_mascota,limpio,auth.uid())
    on conflict(mascota_id) do update set texto=excluded.texto,autor_id=excluded.autor_id,actualizada_en=excluded.actualizada_en
    returning k.actualizada_en into fecha;
  return fecha;
end $$;

-- El enlace personal del contacto es la llave. Las mismas condiciones que la carta (SQL 82).
create or replace function public.leer_recogidas_v2(p_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'nombre',m.nombre,'texto',k.texto) order by m.nombre,m.id),'[]'::jsonb)
  from public.avisos_cadena c
    join public.avisos a on a.id=c.aviso_id and a.tipo='accidente' and not a.es_prueba and a.terminado_en is null
    join public.avisos_mascotas am on am.aviso_id=a.id
    join public.avisos_cadena x on x.id=am.cubierta_por and x.persona_id=c.persona_id   -- se encarga esta misma persona
    join public.recogidas_v2 k on k.mascota_id=am.mascota_id
    join public.mascotas m on m.id=k.mascota_id
  where c.token=p_token and public.cuidador_elegible_aviso(a.id,c.persona_id,am.mascota_id); $$;

revoke all on function public.guardar_recogida_v2(uuid,text,timestamptz),public.leer_recogidas_v2(text) from public,anon,authenticated;
grant execute on function public.guardar_recogida_v2(uuid,text,timestamptz) to authenticated;
grant execute on function public.leer_recogidas_v2(text) to anon,authenticated;
-- La carta, igual que en el SQL 82 y además de qué mascota es: si deja de cuidar de una, solo se quita la suya.
create or replace function public.leer_cartas_v2(p_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'nombre',m.nombre,'especie',m.especie,'texto',k.texto,'actualizada_en',k.actualizada_en,'de',p.nombre) order by m.nombre,m.id),'[]'::jsonb)
  from public.avisos_cadena c
    join public.avisos a on a.id=c.aviso_id and a.tipo='accidente' and not a.es_prueba and a.terminado_en is null
    join public.avisos_mascotas am on am.aviso_id=a.id
    join public.avisos_cadena x on x.id=am.cubierta_por and x.persona_id=c.persona_id   -- se encarga esta misma persona
    join public.cartas_v2 k on k.mascota_id=am.mascota_id
    join public.mascotas m on m.id=k.mascota_id
    join public.propietarios p on p.id=k.autor_id
  where c.token=p_token and public.cuidador_elegible_aviso(a.id,c.persona_id,am.mascota_id); $$;

-- ============ 3. La alerta, con el teléfono de quien ha tenido la emergencia ============
-- Igual que en el SQL 73, más «propietario_telefono». No lo lleva si ha terminado, si dijo que no puede o si no tiene mascotas que atender.
CREATE OR REPLACE FUNCTION public.ver_alerta(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare resultado jsonb; objetivo uuid; persona uuid;
begin
  resultado:=public.ver_alerta_sin_aportaciones_v2(p_token);
  if resultado is null then return null; end if;
  if resultado->>'terminado_en' is not null then
    return resultado||jsonb_build_object('mensaje',null,'lugar',null,'telefono',null,'latitud',null,'longitud',null,
      'mascotas','[]'::jsonb,'ofrecidas_atendidas','[]'::jsonb);
  end if;
  -- Solo después de haber respondido: mientras falta su respuesta, usa los botones de siempre.
  if resultado->>'respuesta' is not null then
    select aviso_id,persona_id into objetivo,persona from public.avisos_cadena where token=p_token;
    resultado:=resultado||jsonb_build_object('rectificables',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'nombre',m.nombre) order by m.nombre)
      from public.mascotas m where m.id=any(public.rectificables_v2(objetivo,persona))),'[]'::jsonb));
  end if;
  if resultado->>'respuesta'='no_puedo'
    or coalesce((resultado->>'solicitud_sustituida')::boolean,false) then
    return resultado;
  end if;
  -- Comprobar el tipo antes de calcular la longitud (también si falta el campo).
  if jsonb_typeof(resultado->'mascotas') is distinct from 'array' then return resultado; end if;
  if jsonb_array_length(resultado->'mascotas')=0 then return resultado; end if;
  select aviso_id into objetivo from public.avisos_cadena where token=p_token;
  return resultado||jsonb_build_object('propietario_telefono',(select nullif(btrim(p.telefono),'')
    from public.avisos a join public.propietarios p on p.id=a.propietario_id where a.id=objetivo),'aportaciones',coalesce((
    select jsonb_agg(jsonb_build_object('creado_en',x.creado_en,'mensaje',x.mensaje,
      'lugar',x.lugar,'telefono',x.telefono,'latitud',x.latitud,'longitud',x.longitud)
      order by x.creado_en,x.solicitud)
    from public.aportaciones_emergencia_v2 x where x.aviso_id=objetivo
  ),'[]'::jsonb));
end $function$;
revoke all on function public.ver_alerta(text) from public;
grant execute on function public.ver_alerta(text) to anon,authenticated;
commit;

-- Para volver atrás: pega otra vez «ver_alerta» del SQL 73, «leer_cartas_v2» del SQL 82 y «ver_invitacion» del SQL 20 (elimínala antes) y ejecuta
-- drop function public.rechazar_invitacion_v2(text), public.leer_recogidas_v2(text), public.guardar_recogida_v2(uuid,text,timestamptz); drop table public.recogidas_v2;
-- drop trigger olvidar_rechazo_v2 on public.personas_confianza; drop function public.olvidar_rechazo_v2(); alter table public.personas_confianza drop column rechazada_en;
