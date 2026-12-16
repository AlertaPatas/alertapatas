-- =====================================================================
-- 10. RED DE ALERTAS A VECINOS
-- Cuando una mascota está en modo búsqueda, avisamos (por email y/o
-- notificación en el móvil) a las personas apuntadas cuya zona esté cerca.
--
-- Qué añade:
--   · mascotas: dónde se perdió (punto exacto, solo lo ve su familia) y una
--     ZONA APROXIMADA (el punto movido al azar hasta 300 m) que es lo único
--     que se enseña en público, dentro de un círculo de 500 m.
--   · vecinos_alertas: quién quiere ayudar, su zona, su distancia (1-20 km)
--     y cómo quiere enterarse (email, móvil o las dos).
--   · suscripciones_push: los móviles/navegadores que aceptaron notificaciones.
--   · alertas_vecinos: a quién se ha avisado de cada búsqueda (para no repetir,
--     para el máximo de alertas al día que elige cada persona y para dar la buena noticia al final).
--   · La función alertar-vecinos se llama sola al activar/quitar el modo búsqueda.
-- Se puede ejecutar varias veces sin problema.
-- =====================================================================


-- ---------- 1. DÓNDE SE PERDIÓ ----------
alter table public.mascotas
  add column if not exists busqueda_latitud  double precision check (busqueda_latitud between -90 and 90),
  add column if not exists busqueda_longitud double precision check (busqueda_longitud between -180 and 180),
  add column if not exists zona_latitud      double precision,
  add column if not exists zona_longitud     double precision,
  add column if not exists avisar_vecinos    boolean not null default true;

-- Calcula la zona aproximada. Se mueve el punto al azar (hasta 300 m) UNA sola vez,
-- así nadie puede adivinar el sitio exacto mirando la zona muchas veces.
-- Al quitar el modo búsqueda, se borra todo (no guardamos por dónde paseas).
create or replace function public.calcular_zona_busqueda()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  distancia double precision;
  angulo double precision;
begin
  if not new.modo_perdida or new.busqueda_latitud is null or new.busqueda_longitud is null then
    if not new.modo_perdida then
      new.busqueda_latitud := null;
      new.busqueda_longitud := null;
    end if;
    new.zona_latitud := null;
    new.zona_longitud := null;
  elsif tg_op = 'INSERT' or old.zona_latitud is null
        or new.busqueda_latitud is distinct from old.busqueda_latitud
        or new.busqueda_longitud is distinct from old.busqueda_longitud then
    distancia := 300 * sqrt(random());          -- metros
    angulo := 2 * pi() * random();
    new.zona_latitud := new.busqueda_latitud + distancia * cos(angulo) / 111320;
    new.zona_longitud := new.busqueda_longitud
      + distancia * sin(angulo) / (111320 * cos(radians(new.busqueda_latitud)));
  else
    new.zona_latitud := old.zona_latitud;        -- nadie la cambia a mano
    new.zona_longitud := old.zona_longitud;
  end if;
  return new;
end;
$$;

drop trigger if exists al_cambiar_zona_busqueda on public.mascotas;
create trigger al_cambiar_zona_busqueda
  before insert or update on public.mascotas
  for each row execute function public.calcular_zona_busqueda();


-- ---------- 2. QUIÉN QUIERE AYUDAR ----------
create table if not exists public.vecinos_alertas (
  usuario_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  activo          boolean not null default true,
  latitud         double precision not null check (latitud between -90 and 90),
  longitud        double precision not null check (longitud between -180 and 180),
  radio_km        smallint not null default 5 check (radio_km between 1 and 20),
  por_email       boolean not null default true,
  por_movil       boolean not null default false,
  max_al_dia      smallint not null default 5 check (max_al_dia between 1 and 10),
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now()
);

alter table public.vecinos_alertas
  add column if not exists max_al_dia smallint not null default 5 check (max_al_dia between 1 and 10);

alter table public.vecinos_alertas enable row level security;
revoke all on public.vecinos_alertas from anon, authenticated;
grant select, insert, update, delete on public.vecinos_alertas to authenticated;

drop policy if exists "Mi zona de vecino" on public.vecinos_alertas;
create policy "Mi zona de vecino"
  on public.vecinos_alertas for all to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid()));

drop trigger if exists al_cambiar_vecino on public.vecinos_alertas;
create trigger al_cambiar_vecino
  before update on public.vecinos_alertas
  for each row execute function public.marcar_actualizado();


-- ---------- 3. NOTIFICACIONES EN EL MÓVIL ----------
create table if not exists public.suscripciones_push (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null unique check (char_length(endpoint) <= 1000),
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  creado_en   timestamptz not null default now()
);
create index if not exists suscripciones_push_usuario_idx on public.suscripciones_push (usuario_id);

alter table public.suscripciones_push enable row level security;
revoke all on public.suscripciones_push from anon, authenticated;
grant select, delete on public.suscripciones_push to authenticated;

drop policy if exists "Mis móviles" on public.suscripciones_push;
create policy "Mis móviles"
  on public.suscripciones_push for all to authenticated
  using (usuario_id = (select auth.uid()));

-- Guarda este móvil para la persona que ha entrado (si el móvil era de otra
-- cuenta, pasa a ser de esta: así no le llegan notificaciones de otra persona)
create or replace function public.guardar_suscripcion_push(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Hay que entrar en la cuenta';
  end if;
  if (select count(*) from public.suscripciones_push where usuario_id = auth.uid()) >= 10 then
    delete from public.suscripciones_push where id = (
      select id from public.suscripciones_push where usuario_id = auth.uid() order by creado_en limit 1);
  end if;
  insert into public.suscripciones_push (usuario_id, endpoint, p256dh, auth)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth, creado_en = now();
end;
$$;
revoke execute on function public.guardar_suscripcion_push(text, text, text) from public, anon;
grant execute on function public.guardar_suscripcion_push(text, text, text) to authenticated;


-- ---------- 4. A QUIÉN SE HA AVISADO ----------
create table if not exists public.alertas_vecinos (
  id             uuid primary key default gen_random_uuid(),
  mascota_id     uuid not null references public.mascotas (id) on delete cascade,
  usuario_id     uuid not null references auth.users (id) on delete cascade,
  perdida_desde  timestamptz not null,
  distancia_km   real,
  enviada_en     timestamptz not null default now(),
  en_casa_en     timestamptz,
  unique (mascota_id, usuario_id, perdida_desde)
);
create index if not exists alertas_vecinos_usuario_idx on public.alertas_vecinos (usuario_id, enviada_en desc);

-- Solo la usa la función alertar-vecinos (nadie más la ve)
alter table public.alertas_vecinos enable row level security;
revoke all on public.alertas_vecinos from anon, authenticated;

-- Distancia en km entre dos puntos (fórmula del haversine)
create or replace function public.distancia_km(lat1 double precision, lon1 double precision,
                                                lat2 double precision, lon2 double precision)
returns double precision
language sql immutable
set search_path = ''
as $$
  select 2 * 6371 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2)));
$$;

-- Apunta (y devuelve) a qué vecinos hay que avisar de una búsqueda.
-- Reglas: está activo, la mascota cae dentro de su distancia, no es su familia,
-- no se le ha avisado ya de esta búsqueda y hoy no ha llegado a su máximo de alertas (elige 1-10, 5 por defecto).
create or replace function public.preparar_alerta_vecinos(p_mascota_id uuid)
returns table (usuario_id uuid, por_email boolean, por_movil boolean, distancia_km real)
language plpgsql
security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  m public.mascotas;
begin
  select * into m from public.mascotas where id = p_mascota_id;
  if not found or not m.modo_perdida or not m.avisar_vecinos
     or m.busqueda_latitud is null or m.perdida_desde is null then
    return;
  end if;

  return query
  with cerca as (
    select v.usuario_id, v.por_email, v.por_movil,
           public.distancia_km(v.latitud, v.longitud, m.busqueda_latitud, m.busqueda_longitud) as km
    from public.vecinos_alertas v
    where v.activo and (v.por_email or v.por_movil)
      and v.usuario_id <> m.propietario_id
      and (select count(*) from public.alertas_vecinos a
           where a.usuario_id = v.usuario_id and a.enviada_en > now() - interval '24 hours') < v.max_al_dia
  ), nuevos as (
    insert into public.alertas_vecinos (mascota_id, usuario_id, perdida_desde, distancia_km)
    select m.id, c.usuario_id, m.perdida_desde, c.km::real
    from cerca c
    join public.vecinos_alertas v on v.usuario_id = c.usuario_id
    where c.km <= v.radio_km
    order by c.km
    limit 1000
    on conflict (mascota_id, usuario_id, perdida_desde) do nothing
    returning alertas_vecinos.usuario_id, alertas_vecinos.distancia_km
  )
  select n.usuario_id, c.por_email, c.por_movil, n.distancia_km
  from nuevos n join cerca c on c.usuario_id = n.usuario_id;
end;
$$;

-- Cuando vuelve a casa: devuelve a quién avisamos, para darle las gracias
create or replace function public.preparar_alerta_en_casa(p_mascota_id uuid, p_perdida_desde timestamptz)
returns table (usuario_id uuid, por_email boolean, por_movil boolean)
language plpgsql
security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  if exists (select 1 from public.mascotas where id = p_mascota_id and modo_perdida) then
    return;   -- sigue en búsqueda: no hay buena noticia todavía
  end if;
  return query
  with avisados as (
    update public.alertas_vecinos a set en_casa_en = now()
    where a.mascota_id = p_mascota_id and a.perdida_desde = p_perdida_desde and a.en_casa_en is null
    returning a.usuario_id
  )
  select v.usuario_id, v.por_email, v.por_movil
  from avisados x join public.vecinos_alertas v on v.usuario_id = x.usuario_id
  where v.activo;
end;
$$;

revoke execute on function public.preparar_alerta_vecinos(uuid) from public, anon, authenticated;
revoke execute on function public.preparar_alerta_en_casa(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.preparar_alerta_vecinos(uuid) to service_role;
grant execute on function public.preparar_alerta_en_casa(uuid, timestamptz) to service_role;
grant select, delete on public.suscripciones_push to service_role;
grant select on public.vecinos_alertas, public.mascotas to service_role;


-- ---------- 5. LA PÁGINA DE LA PLACA ENSEÑA LA ZONA APROXIMADA ----------
-- (igual que en el archivo 04, más 'zona' cuando está en modo búsqueda)
create or replace function public.ver_placa(p_codigo text)
returns jsonb
language plpgsql stable
security definer set search_path = ''
as $$
declare
  m public.mascotas;
  tel text;
  datos jsonb := '[]'::jsonb;
  campo text;
  valor text;
begin
  select * into m from public.mascotas where codigo_placa = upper(p_codigo);
  if not found then
    return null;
  end if;

  foreach campo in array array['sexo', 'raza', 'fecha_nacimiento', 'senas', 'alergias',
      'veterinario_nombre', 'veterinario_telefono', 'dieta', 'cuidados', 'medicacion'] loop
    if m.visibilidad ->> campo = 'todos' then
      valor := to_jsonb(m) ->> campo;
      if valor is not null and valor <> '' then
        datos := datos || jsonb_build_object('campo', campo, 'valor', valor);
      end if;
    end if;
  end loop;

  if m.telefono_en_placa = 'siempre' or (m.telefono_en_placa = 'perdida' and m.modo_perdida) then
    select telefono into tel from public.propietarios where id = m.propietario_id;
  end if;

  return jsonb_build_object(
    'nombre', m.nombre,
    'especie', m.especie,
    'modo_perdida', m.modo_perdida,
    'perdida_desde', case when m.modo_perdida then m.perdida_desde end,
    'mensaje_perdida', case when m.modo_perdida then m.mensaje_perdida end,
    'zona', case when m.modo_perdida and m.zona_latitud is not null
                 then jsonb_build_object('latitud', round(m.zona_latitud::numeric, 4),
                                         'longitud', round(m.zona_longitud::numeric, 4), 'radio_m', 500) end,
    'telefono', tel,
    'datos', datos,
    'extras', coalesce((select jsonb_agg(jsonb_build_object('nombre', e ->> 'nombre', 'valor', e ->> 'valor'))
                        from jsonb_array_elements(m.campos_extra) e
                        where e ->> 'visibilidad' = 'todos'), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object('ruta', f ->> 'ruta', 'descripcion', f ->> 'descripcion'))
                       from jsonb_array_elements(m.fotos) f
                       where f ->> 'visibilidad' = 'todos'), '[]'::jsonb)
  );
end;
$$;


-- ---------- 6. LLAMAR A alertar-vecinos SOLO ----------
create extension if not exists pg_net with schema extensions;

create or replace function public.avisar_a_vecinos()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  cuerpo jsonb;
begin
  if new.modo_perdida and new.avisar_vecinos and new.busqueda_latitud is not null
     and (not old.modo_perdida or not old.avisar_vecinos
          or new.busqueda_latitud is distinct from old.busqueda_latitud
          or new.busqueda_longitud is distinct from old.busqueda_longitud) then
    cuerpo := jsonb_build_object('mascota_id', new.id, 'tipo', 'busqueda');
  elsif old.modo_perdida and not new.modo_perdida and old.perdida_desde is not null then
    cuerpo := jsonb_build_object('mascota_id', new.id, 'tipo', 'en_casa', 'perdida_desde', old.perdida_desde);
  else
    return new;
  end if;

  perform net.http_post(
    url := 'https://upioadobazfwtvhiyegp.supabase.co/functions/v1/alertar-vecinos',
    body := cuerpo,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 20000
  );
  return new;
exception when others then
  raise warning 'avisar_a_vecinos: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.avisar_a_vecinos() from public, anon, authenticated;

drop trigger if exists al_cambiar_busqueda_avisar_vecinos on public.mascotas;
create trigger al_cambiar_busqueda_avisar_vecinos
  after update on public.mascotas
  for each row execute function public.avisar_a_vecinos();
