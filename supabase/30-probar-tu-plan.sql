-- 30 · «Probar tu plan»: un simulacro de la tarjeta de emergencia
--
-- La persona dueña pulsa «Probar tu plan» y pasa lo mismo que en una emergencia de verdad
-- (aviso en cadena, «Me encargo yo» / «No puedo», escalado con su tiempo de espera, «Estoy bien»
-- para cerrar), pero todo va marcado como PRUEBA: emails, notificaciones y la página del contacto.
-- Así comprueba que sus contactos reciben los avisos, saben responder, que el escalado funciona y
-- que la emergencia se puede dar por terminada.
--   · avisos.es_prueba = true
--   · como mucho una prueba cada 7 días, y nunca con una emergencia abierta
--   · hace falta al menos un contacto que haya aceptado y cuide de alguna mascota
--   · no avisa a la dueña ni a los demás propietarios (la ha empezado ella) y no cuenta como
--     emergencia en las estadísticas (cuenta como «prueba_plan»)
--
-- Necesita el SQL 29. Se puede ejecutar varias veces sin problema.
-- Después hay que redesplegar enviar-aviso.

begin;

alter table public.avisos add column if not exists es_prueba boolean not null default false;

-- ---------- 1. Empezar la prueba ----------
create or replace function public.probar_plan()
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  v_yo uuid := (select auth.uid());
  v_id uuid;
begin
  if v_yo is null then raise exception 'NO_HAS_ENTRADO'; end if;
  if (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) then raise exception 'CUENTA_PROVISIONAL'; end if;

  -- Una sola a la vez: ni con una emergencia de verdad abierta ni con otra prueba en marcha
  if exists (select 1 from public.avisos
             where propietario_id = v_yo and tipo = 'accidente' and terminado_en is null
               and creado_en > now() - interval '72 hours') then
    raise exception 'PRUEBA_YA_ABIERTA';
  end if;
  -- Como mucho una a la semana, para no cansar a los contactos
  if exists (select 1 from public.avisos
             where propietario_id = v_yo and tipo = 'accidente' and es_prueba
               and creado_en > now() - interval '7 days') then
    raise exception 'PRUEBA_RECIENTE';
  end if;
  if not exists (select 1 from public.personas_confianza pc
                 where pc.propietario_id = v_yo and pc.estado = 'aceptada'
                   and exists (select 1 from public.confianza_mascotas cm where cm.persona_id = pc.id)) then
    raise exception 'PRUEBA_SIN_CONTACTOS';
  end if;

  insert into public.avisos (propietario_id, tipo, es_prueba, mensaje)
  values (v_yo, 'accidente', true, 'Esto es una prueba del plan de emergencia. No ha pasado nada.')
  returning id into v_id;
  return v_id;   -- el aviso en cadena empieza solo (trigger al_crear_accidente_cadena, SQL 19)
end;
$$;
revoke execute on function public.probar_plan() from public, anon;
grant execute on function public.probar_plan() to authenticated;

-- ---------- 2. La página del contacto sabe que es una prueba ----------
create or replace function public.ver_alerta(p_token text)
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'propietario', p.nombre,
    'contacto', c.nombre,
    'respuesta', c.respuesta,
    'mensaje', a.mensaje, 'lugar', a.lugar, 'telefono', a.telefono,
    'latitud', a.latitud, 'longitud', a.longitud, 'creado_en', a.creado_en,
    'resuelto_en', a.resuelto_en, 'resuelto_por', a.resuelto_por,
    'terminado_en', a.terminado_en,
    'es_prueba', a.es_prueba,
    'mascotas', coalesce((
      select jsonb_agg(jsonb_build_object(
        'nombre', m.nombre, 'especie', m.especie, 'dieta', m.dieta, 'medicacion', m.medicacion,
        'alergias', m.alergias, 'cuidados', m.cuidados,
        'veterinario_nombre', m.veterinario_nombre, 'veterinario_telefono', m.veterinario_telefono,
        'campos_extra', m.campos_extra) order by m.nombre)
      from public.confianza_mascotas cm join public.mascotas m on m.id = cm.mascota_id
      where cm.persona_id = c.persona_id), '[]'::jsonb)
  )
  from public.avisos_cadena c
  join public.avisos a on a.id = c.aviso_id
  join public.propietarios p on p.id = a.propietario_id
  where c.token = p_token and a.creado_en > now() - interval '72 hours';
$$;
grant execute on function public.ver_alerta(text) to anon, authenticated;

-- ---------- 3. Estadísticas: una prueba no es una emergencia ----------
create or replace function public.contar_evento()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if tg_table_name = 'propietarios' then
    perform public.apuntar(case when tg_op = 'INSERT' then 'cuenta_nueva' else 'cuenta_borrada' end);

  elsif tg_table_name = 'mascotas' then
    if tg_op = 'INSERT' then
      perform public.apuntar('mascota_nueva', new.especie);
      if new.modo_perdida then
        perform public.apuntar('busqueda_activada', case when new.avisar_comunidad then 'con_comunidad' else 'sin_comunidad' end);
      end if;
    elsif tg_op = 'DELETE' then
      perform public.apuntar('mascota_borrada', old.especie);
    elsif new.modo_perdida and not old.modo_perdida then
      perform public.apuntar('busqueda_activada', case when new.avisar_comunidad then 'con_comunidad' else 'sin_comunidad' end);
    elsif old.modo_perdida and not new.modo_perdida then
      perform public.apuntar('busqueda_terminada', null,
        case when old.perdida_desde is not null
             then (extract(epoch from now() - old.perdida_desde) / 3600)::real end);   -- horas buscando
    end if;

  elsif tg_table_name = 'avisos' then
    if new.tipo = 'accidente' and new.es_prueba then
      perform public.apuntar('prueba_plan');
    elsif new.tipo in ('encontrada', 'accidente') then
      perform public.apuntar('aviso_' || new.tipo);
    end if;

  elsif tg_table_name = 'personas_confianza' then
    if tg_op = 'INSERT' then
      perform public.apuntar('invitacion_enviada');
    elsif new.aceptada_en is not null and old.aceptada_en is null then
      perform public.apuntar('invitacion_aceptada');
    end if;

  elsif tg_table_name = 'comunidad_miembros' then
    perform public.apuntar(case when tg_op = 'INSERT' then 'miembro_nuevo' else 'miembro_baja' end);

  elsif tg_table_name = 'comunidad_zonas' then
    perform public.apuntar('zona_nueva', null, new.radio_km);

  elsif tg_table_name = 'alertas_comunidad' then
    perform public.apuntar('alerta_comunidad', null, new.distancia_km);

  elsif tg_table_name = 'lista_espera' then
    perform public.apuntar('lista_espera', new.servicio);

  elsif tg_table_name = 'suscripciones_push' then
    perform public.apuntar('movil_activado');
  end if;

  return null;
end;
$$;

commit;
