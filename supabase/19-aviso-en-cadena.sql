-- =====================================================================
-- 19. AVISO EN CADENA, RESPONDER SIN CUENTA Y «ESTOY BIEN»
--
-- Cuando alguien usa la tarjeta de emergencia («Le ha pasado algo»):
--   1. Se avisa al dueño y al PRIMER contacto de confianza (por orden de prioridad).
--   2. Si no responde en X minutos (15 por defecto, cada dueño lo cambia en Ajustes)
--      o dice «No puedo», se avisa al siguiente. Y así hasta el último.
--   3. Si nadie responde, se avisa a todos a la vez («Nadie ha respondido todavía»).
--   4. Cuando alguien pulsa «Me encargo yo», la cadena se para y se avisa al dueño y a los demás.
--   5. El dueño puede pulsar «Estoy bien» en cualquier momento: la cadena se para y
--      se avisa a quien ya había recibido la alerta.
-- Cada contacto responde desde un enlace personal (alerta.html?c=…) que NO necesita cuenta,
-- y ese enlace le enseña la ficha de cuidados de las mascotas que cuida durante 72 horas.
--
-- Se puede ejecutar varias veces sin problema. Después hay que redesplegar enviar-aviso.
-- =====================================================================

-- pg_cron revisa las cadenas cada minuto
create extension if not exists pg_cron;

-- ---------- 1. Orden de prioridad y tiempo de espera ----------
alter table public.propietarios
  add column if not exists espera_cadena_min smallint not null default 15;
alter table public.propietarios drop constraint if exists propietarios_espera_cadena_min_check;
alter table public.propietarios
  add constraint propietarios_espera_cadena_min_check check (espera_cadena_min between 5 and 120);

alter table public.personas_confianza
  add column if not exists orden smallint not null default 0;
-- Los contactos que ya existen se ordenan por la fecha en que se añadieron
update public.personas_confianza pc set orden = s.n
from (select id, row_number() over (partition by propietario_id order by creado_en) as n
      from public.personas_confianza) s
where s.id = pc.id and pc.orden = 0;

-- Los contactos nuevos van al final de la lista
create or replace function public.orden_al_final()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.orden = 0 then
    select coalesce(max(orden), 0) + 1 into new.orden
    from public.personas_confianza where propietario_id = new.propietario_id;
  end if;
  return new;
end;
$$;
revoke execute on function public.orden_al_final() from public, anon, authenticated;
drop trigger if exists al_crear_persona_orden on public.personas_confianza;
create trigger al_crear_persona_orden
  before insert on public.personas_confianza
  for each row execute function public.orden_al_final();

-- ---------- 2. Estado de cada alerta ----------
alter table public.avisos add column if not exists resuelto_en timestamptz;        -- «Me encargo yo» o «Estoy bien»
alter table public.avisos add column if not exists resuelto_por text;              -- 'propietario' o el nombre del contacto
alter table public.avisos add column if not exists cierre_enviado_en timestamptz;  -- ya se avisó de que está resuelta
alter table public.avisos add column if not exists cadena_agotada_en timestamptz;  -- nadie respondió: aviso a todos
alter table public.avisos add column if not exists agotada_enviado_en timestamptz; -- ya se avisó a todos
grant select, update (enviado_en, cierre_enviado_en, agotada_enviado_en) on public.avisos to service_role;

-- ---------- 3. Los pasos de la cadena ----------
create table if not exists public.avisos_cadena (
  id             uuid primary key default gen_random_uuid(),
  aviso_id       uuid not null references public.avisos (id) on delete cascade,
  persona_id     uuid references public.personas_confianza (id) on delete set null,
  nombre         text not null,                 -- copia del nombre, por si luego se borra el contacto
  paso           smallint not null,             -- 1, 2, 3… en el orden en que se avisó
  token          text not null unique default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
  avisado_en     timestamptz not null default now(),
  enviado_en     timestamptz,                   -- lo pone enviar-aviso al mandar el email/notificación
  respuesta      text check (respuesta in ('me_encargo', 'no_puedo')),
  respondido_en  timestamptz,
  unique (aviso_id, persona_id)
);
create index if not exists avisos_cadena_aviso_idx on public.avisos_cadena (aviso_id);

alter table public.avisos_cadena enable row level security;
grant select on public.avisos_cadena to authenticated;
grant select, update (enviado_en) on public.avisos_cadena to service_role;

-- Ayudas para las reglas de acceso (security definer: así una regla no se llama a sí misma sin fin)
create or replace function public.alerta_es_mia(p_aviso uuid)
returns boolean
language sql
stable security definer set search_path = ''
as $$
  select exists (select 1 from public.avisos where id = p_aviso and propietario_id = (select auth.uid()));
$$;

-- ¿Puede un contacto de confianza ver esta alerta de la tarjeta? Solo si ya le ha tocado en la
-- cadena, si nadie respondió (se avisó a todos) o si es una alerta antigua, de antes de la cadena.
create or replace function public.me_han_avisado(p_aviso uuid)
returns boolean
language sql
stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.avisos_cadena c
    join public.personas_confianza pc on pc.id = c.persona_id
    where c.aviso_id = p_aviso and pc.usuario_id = (select auth.uid()))
  or exists (
    select 1 from public.avisos a
    where a.id = p_aviso and public.es_de_confianza(a.propietario_id::text)
      and (a.cadena_agotada_en is not null
           or not exists (select 1 from public.avisos_cadena c where c.aviso_id = a.id)));
$$;
grant execute on function public.alerta_es_mia(uuid), public.me_han_avisado(uuid) to authenticated;

-- El dueño ve cómo va la cadena de sus alertas; cada contacto con cuenta ve su propio paso
-- (así la web puede enseñarle «Me encargo yo» sin el enlace del email)
drop policy if exists "Ver la cadena de mis alertas" on public.avisos_cadena;
create policy "Ver la cadena de mis alertas"
  on public.avisos_cadena for select to authenticated
  using (public.alerta_es_mia(aviso_id) or (persona_id is not null and public.persona_soy_yo(persona_id)));

-- Las alertas de la tarjeta ya no las ven todos los contactos a la vez: solo a quien le ha tocado
drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos"
  on public.avisos for select to authenticated
  using (
    propietario_id = (select auth.uid())
    or (tipo = 'accidente' and public.me_han_avisado(id))
    or (tipo in ('encontrada', 'escaneo') and mascota_id is not null and public.cuido_de_mascota(mascota_id::text))
  );

-- ---------- 4. Llamar a enviar-aviso ----------
create or replace function public.llamar_enviar_aviso(p_cuerpo jsonb)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://cvuveafeczdcgclzkqoy.supabase.co/functions/v1/enviar-aviso',
    body := p_cuerpo,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  );
exception when others then
  raise warning 'llamar_enviar_aviso: %', sqlerrm;
end;
$$;
revoke execute on function public.llamar_enviar_aviso(jsonb) from public, anon, authenticated;

-- ---------- 5. Avisar al siguiente de la cadena ----------
-- Solo cuentan los contactos que ya aceptaron y cuidan de al menos una mascota.
create or replace function public.avanzar_cadena(p_aviso uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_aviso public.avisos;
  v_persona record;
  v_paso smallint;
  v_id uuid;
begin
  select * into v_aviso from public.avisos where id = p_aviso for update;
  if v_aviso.id is null or v_aviso.tipo <> 'accidente' or v_aviso.resuelto_en is not null
     or v_aviso.cadena_agotada_en is not null then
    return;
  end if;

  select pc.id, pc.nombre into v_persona
  from public.personas_confianza pc
  where pc.propietario_id = v_aviso.propietario_id
    and pc.estado = 'aceptada'
    and exists (select 1 from public.confianza_mascotas cm where cm.persona_id = pc.id)
    and not exists (select 1 from public.avisos_cadena c where c.aviso_id = p_aviso and c.persona_id = pc.id)
  order by pc.orden, pc.creado_en
  limit 1;

  if v_persona.id is null then
    -- No queda nadie más: si alguien ya fue avisado, se avisa a todos a la vez
    if exists (select 1 from public.avisos_cadena where aviso_id = p_aviso) then
      update public.avisos set cadena_agotada_en = now() where id = p_aviso;
      perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id', p_aviso, 'evento', 'sin_respuesta'));
    end if;
    return;
  end if;

  select coalesce(max(paso), 0) + 1 into v_paso from public.avisos_cadena where aviso_id = p_aviso;
  insert into public.avisos_cadena (aviso_id, persona_id, nombre, paso)
  values (p_aviso, v_persona.id, v_persona.nombre, v_paso)
  returning id into v_id;
  perform public.llamar_enviar_aviso(jsonb_build_object('cadena_id', v_id));
end;
$$;
revoke execute on function public.avanzar_cadena(uuid) from public, anon, authenticated;

-- Al crear una alerta de la tarjeta, se avisa al primero (el email al dueño lo sigue mandando SQL 09)
create or replace function public.empezar_cadena()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  perform public.avanzar_cadena(new.id);
  return new;
exception when others then
  raise warning 'empezar_cadena: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.empezar_cadena() from public, anon, authenticated;
drop trigger if exists al_crear_accidente_cadena on public.avisos;
create trigger al_crear_accidente_cadena
  after insert on public.avisos
  for each row when (new.tipo = 'accidente')
  execute function public.empezar_cadena();

-- Cada minuto: si el último avisado no ha respondido a tiempo, se avisa al siguiente.
-- Solo alertas de las últimas 24 horas.
create or replace function public.revisar_cadenas()
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v record;
begin
  for v in
    select a.id
    from public.avisos a
    join public.propietarios p on p.id = a.propietario_id
    join lateral (select c.avisado_en, c.respuesta from public.avisos_cadena c
                  where c.aviso_id = a.id order by c.paso desc limit 1) ultimo on true
    where a.tipo = 'accidente' and a.resuelto_en is null and a.cadena_agotada_en is null
      and a.creado_en > now() - interval '24 hours'
      and ultimo.respuesta is null
      and ultimo.avisado_en < now() - make_interval(mins => p.espera_cadena_min)
  loop
    perform public.avanzar_cadena(v.id);
  end loop;
end;
$$;
revoke execute on function public.revisar_cadenas() from public, anon, authenticated;

select cron.unschedule('revisar-cadenas') where exists (select 1 from cron.job where jobname = 'revisar-cadenas');
select cron.schedule('revisar-cadenas', '* * * * *', 'select public.revisar_cadenas()');

-- ---------- 6. Ver la alerta con el enlace personal (sin cuenta) ----------
-- Devuelve lo que necesita quien va a ayudar: qué ha pasado y la ficha de cuidados de las
-- mascotas que cuida. Solo funciona 72 horas desde la alerta.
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

-- ---------- 7. Responder: «Me encargo yo» o «No puedo» ----------
create or replace function public.responder_alerta(p_token text, p_respuesta text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_paso public.avisos_cadena;
  v_aviso public.avisos;
begin
  if p_respuesta not in ('me_encargo', 'no_puedo') then raise exception 'RESPUESTA_NO_VALIDA'; end if;
  select * into v_paso from public.avisos_cadena where token = p_token for update;
  if v_paso.id is null then raise exception 'ALERTA_NO_VALIDA'; end if;
  select * into v_aviso from public.avisos where id = v_paso.aviso_id for update;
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
grant execute on function public.responder_alerta(text, text) to anon, authenticated;

-- ---------- 8. «Estoy bien» (solo el dueño) ----------
create or replace function public.estoy_bien(p_aviso uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  update public.avisos set resuelto_en = now(), resuelto_por = 'propietario'
  where id = p_aviso and propietario_id = (select auth.uid()) and tipo = 'accidente' and resuelto_en is null;
  if not found then raise exception 'ALERTA_NO_VALIDA'; end if;
  perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id', p_aviso, 'evento', 'estoy_bien'));
end;
$$;
revoke execute on function public.estoy_bien(uuid) from public, anon;
grant execute on function public.estoy_bien(uuid) to authenticated;
