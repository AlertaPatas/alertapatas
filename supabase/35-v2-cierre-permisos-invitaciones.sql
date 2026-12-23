-- 35 · V2: protección del historial, cierre idempotente y revocación del acceso a avisos
-- PENDIENTE DE VALIDAR CON POSTGRES/SUPABASE V2. NO EJECUTAR EN PRODUCCIÓN.
-- Requiere desplegar junto con la bandeja personal de V2.2.
begin;
do $$
begin
  if to_regclass('public.ap_v2_guard') is null then
    raise exception 'Solo proyecto V2 aislado';
  end if;
  if not exists (select 1 from public.ap_v2_guard where project_ref = 'cvuveafeczdcgclzkqoy') then
    raise exception 'Proyecto V2 incorrecto';
  end if;
end $$;

-- La bandeja ya no borra avisos: las bajas de cuenta siguen por su RPC con cascadas.
revoke delete on public.avisos from public, authenticated, anon;
drop policy if exists "Borrar mis avisos" on public.avisos;
-- La marca independiente del cierre se introdujo en SQL 29 sin un GRANT explícito.
grant update (fin_enviado_en) on public.avisos to service_role;

-- Cerrar dos veces el mismo aviso propio es una operación segura y no reenvía.
create or replace function public.estoy_bien(p_aviso uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare v public.avisos;
begin
  select * into v from public.avisos
    where id = p_aviso and propietario_id = (select auth.uid()) and tipo = 'accidente'
    for update;
  if not found then raise exception 'ALERTA_NO_VALIDA'; end if;
  if v.terminado_en is not null then return; end if;
  update public.avisos
    set terminado_en = now(),
        resuelto_en = coalesce(resuelto_en, now()),
        resuelto_por = coalesce(resuelto_por, 'propietario')
    where id = v.id;
  perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id', v.id, 'evento', 'estoy_bien'));
end;
$$;
revoke execute on function public.estoy_bien(uuid) from public, anon;
grant execute on function public.estoy_bien(uuid) to authenticated;

-- Un contacto retirado no debe seguir viendo el aviso ni responder con su enlace antiguo.
create or replace function public.me_han_avisado(p_aviso uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.avisos_cadena c
    join public.personas_confianza pc on pc.id = c.persona_id
    join public.avisos a on a.id = c.aviso_id and a.propietario_id = pc.propietario_id
    where c.aviso_id = p_aviso and pc.usuario_id = (select auth.uid()) and pc.estado = 'aceptada'
      and exists (select 1 from public.confianza_mascotas cm where cm.persona_id = pc.id)
  );
$$;
revoke execute on function public.me_han_avisado(uuid) from public, anon;
grant execute on function public.me_han_avisado(uuid) to authenticated;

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
  join public.personas_confianza pc on pc.id = c.persona_id and pc.propietario_id = a.propietario_id and pc.estado = 'aceptada'
  where c.token = p_token and a.creado_en > now() - interval '72 hours'
    and exists (select 1 from public.confianza_mascotas cm where cm.persona_id = pc.id);
$$;
grant execute on function public.ver_alerta(text) to anon, authenticated;


create or replace function public.responder_alerta(p_token text, p_respuesta text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_paso public.avisos_cadena;
  v_aviso public.avisos;
begin
  if p_respuesta is null or p_respuesta not in ('me_encargo', 'no_puedo') then raise exception 'RESPUESTA_NO_VALIDA'; end if;
  select * into v_paso from public.avisos_cadena where token = p_token;
  if v_paso.id is null then raise exception 'ALERTA_NO_VALIDA'; end if;
  select * into v_aviso from public.avisos where id = v_paso.aviso_id for update;
  select * into v_paso from public.avisos_cadena where token = p_token for update;
  if v_aviso.id is null or v_paso.id is null or not exists (
    select 1 from public.personas_confianza pc
    where pc.id = v_paso.persona_id and pc.propietario_id = v_aviso.propietario_id
      and pc.estado = 'aceptada'
      and exists (select 1 from public.confianza_mascotas cm where cm.persona_id = pc.id)
  ) then raise exception 'ALERTA_NO_VALIDA'; end if;
  if v_aviso.creado_en < now() - interval '72 hours' then raise exception 'ALERTA_CADUCADA'; end if;
  if v_aviso.resuelto_en is not null then raise exception 'ALERTA_RESUELTA'; end if;
  if v_paso.respuesta is not null then raise exception 'YA_HAS_RESPONDIDO'; end if;

  update public.avisos_cadena set respuesta = p_respuesta, respondido_en = now() where id = v_paso.id;

  if p_respuesta = 'me_encargo' then
    update public.avisos set resuelto_en = now(), resuelto_por = v_paso.nombre where id = v_aviso.id;
    perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id', v_aviso.id, 'evento', 'me_encargo'));
  elsif not exists (select 1 from public.avisos_cadena c where c.aviso_id = v_aviso.id and c.paso > v_paso.paso) then
    -- Solo se pasa al siguiente si quien dice «No puedo» es el último avisado
    perform public.avanzar_cadena(v_aviso.id);
  end if;
end;
$$;
revoke execute on function public.responder_alerta(text, text) from public;
grant execute on function public.responder_alerta(text, text) to anon, authenticated;


-- Vincular una invitación aceptada sin cuenta exige una cuenta confirmada
-- con el mismo correo; una invitación aún pendiente puede no traer correo.
create or replace function public.aceptar_invitacion(p_codigo text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v public.personas_confianza;
  v_email text;
begin
  select lower(trim(email)) into v_email from auth.users
    where id = auth.uid() and email_confirmed_at is not null;
  if v_email is null then raise exception 'EMAIL_NO_CONFIRMADO'; end if;

  select * into v from public.personas_confianza
    where codigo = p_codigo for update;
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
  if v.propietario_id = auth.uid() then raise exception 'INVITACION_PROPIA'; end if;
  if v.usuario_id = auth.uid() and v.estado = 'aceptada' then return; end if;
  if v.usuario_id is not null then raise exception 'INVITACION_NO_VALIDA'; end if;
  if v.email is not null and lower(trim(v.email)) <> v_email then
    raise exception 'INVITACION_EMAIL_DISTINTO';
  end if;
  if exists (select 1 from public.personas_confianza where propietario_id = v.propietario_id and usuario_id = auth.uid()) then
    raise exception 'YA_ERES_DE_CONFIANZA';
  end if;

  update public.personas_confianza
    set usuario_id = auth.uid(), estado = 'aceptada', email = v_email, aceptada_en = coalesce(aceptada_en, now())
    where id = v.id;
end;
$$;
revoke execute on function public.aceptar_invitacion(text) from public, anon;
grant execute on function public.aceptar_invitacion(text) to authenticated;

-- El correo acordado no se puede sustituir desde un enlace reenviado.
-- Si no se designó uno, el destinatario puede indicarlo (sin cuenta, todavía sin verificar).
create or replace function public.aceptar_invitacion_sin_cuenta(p_codigo text, p_email text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare v_email text := lower(trim(p_email)); v public.personas_confianza;
begin
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 120 then
    raise exception 'EMAIL_NO_VALIDO';
  end if;
  select * into v from public.personas_confianza where codigo = p_codigo for update;
  if not found or v.estado <> 'pendiente' then raise exception 'INVITACION_NO_VALIDA'; end if;
  if v.email is not null and lower(trim(v.email)) <> v_email then raise exception 'INVITACION_EMAIL_DISTINTO'; end if;
  update public.personas_confianza set estado = 'aceptada', aceptada_en = now(), email = v_email where id = v.id;
end;
$$;
revoke execute on function public.aceptar_invitacion_sin_cuenta(text, text) from public;
grant execute on function public.aceptar_invitacion_sin_cuenta(text, text) to anon, authenticated;

commit;
