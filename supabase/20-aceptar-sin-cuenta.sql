-- =====================================================================
-- 20. CONTACTOS DE CONFIANZA QUE ACEPTAN SIN CREAR CUENTA
-- «Primero ayuda, luego cuenta»: quien recibe la invitación puede aceptarla solo con su email.
--   · Recibirá las alertas por email, con su enlace personal para responder y ver los
--     cuidados (alerta.html, SQL 19).
--   · Si más adelante crea una cuenta con ESE email (o abre otra vez la invitación con su
--     cuenta), se une sola a su cuenta y ya ve la ficha completa en «Mi cuenta».
-- Se puede ejecutar varias veces sin problema. Va después del 19.
-- =====================================================================

-- ---------- 1. Ver la invitación (ahora también dice a qué email irían las alertas) ----------
drop function if exists public.ver_invitacion(text);
create function public.ver_invitacion(p_codigo text)
returns table (propietario_nombre text, persona_nombre text, estado text, mascotas text, email text, con_cuenta boolean)
language sql
stable security definer set search_path = ''
as $$
  select p.nombre, pc.nombre, pc.estado,
         (select string_agg(m.nombre, ', ' order by m.nombre)
          from public.confianza_mascotas cm join public.mascotas m on m.id = cm.mascota_id
          where cm.persona_id = pc.id),
         pc.email, pc.usuario_id is not null
  from public.personas_confianza pc
  join public.propietarios p on p.id = pc.propietario_id
  where pc.codigo = p_codigo;
$$;
grant execute on function public.ver_invitacion(text) to anon, authenticated;

-- ---------- 2. Aceptar sin cuenta (solo con el email) ----------
create or replace function public.aceptar_invitacion_sin_cuenta(p_codigo text, p_email text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_email text := lower(trim(p_email));
begin
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 120 then
    raise exception 'EMAIL_NO_VALIDO';
  end if;
  update public.personas_confianza
  set estado = 'aceptada', aceptada_en = now(), email = v_email
  where codigo = p_codigo and estado = 'pendiente';
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
end;
$$;
grant execute on function public.aceptar_invitacion_sin_cuenta(text, text) to anon, authenticated;

-- ---------- 3. Aceptar con cuenta: también sirve para unir a tu cuenta una invitación que
--               ya aceptaste sin cuenta ----------
create or replace function public.aceptar_invitacion(p_codigo text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_propietario uuid;
begin
  select propietario_id into v_propietario
  from public.personas_confianza
  where codigo = p_codigo and (estado = 'pendiente' or usuario_id is null);

  if v_propietario is null then
    raise exception 'INVITACION_NO_VALIDA';
  end if;
  if v_propietario = auth.uid() then
    raise exception 'INVITACION_PROPIA';
  end if;
  if exists (select 1 from public.personas_confianza
             where propietario_id = v_propietario and usuario_id = auth.uid()) then
    raise exception 'YA_ERES_DE_CONFIANZA';
  end if;

  update public.personas_confianza
  set usuario_id = auth.uid(), estado = 'aceptada', aceptada_en = coalesce(aceptada_en, now())
  where codigo = p_codigo;
end;
$$;

-- ---------- 4. Al confirmar una cuenta nueva, se une sola a las invitaciones aceptadas con ese email ----------
-- Solo con el email YA CONFIRMADO (así nadie puede quedarse con una invitación ajena).
create or replace function public.unir_invitaciones_aceptadas()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null and new.email is not null then
    update public.personas_confianza pc
    set usuario_id = new.id
    where pc.usuario_id is null and pc.estado = 'aceptada'
      and lower(pc.email) = lower(new.email)
      and pc.propietario_id <> new.id
      and not exists (select 1 from public.personas_confianza x
                      where x.propietario_id = pc.propietario_id and x.usuario_id = new.id);
  end if;
  return new;
exception when others then
  raise warning 'unir_invitaciones_aceptadas: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.unir_invitaciones_aceptadas() from public, anon, authenticated;

drop trigger if exists al_confirmar_cuenta_unir_invitaciones on auth.users;
create trigger al_confirmar_cuenta_unir_invitaciones
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.unir_invitaciones_aceptadas();
