-- =====================================================================
-- 12 · PANEL DE ADMINISTRACIÓN: estadísticas con histórico y ajustes
-- =====================================================================
-- Qué hace este archivo (se pega entero en el SQL Editor de Supabase,
-- después del 11):
--
--   1. "administradores": quién puede abrir alertapatas.es/admin.
--   2. "ajustes": los números que antes estaban escritos en el código
--      (radio de la Comunidad, máximo de zonas, límites de avisos…).
--      Ahora se cambian desde el panel, sin programar ni publicar.
--   3. "estadisticas": un contador que apunta cada cosa que pasa en la web
--      (cuenta nueva, escaneo de placa, alerta…) SIN datos personales:
--      solo qué pasó y cuándo. No se borra aunque la persona borre sus
--      alertas o su cuenta, así hay histórico de verdad.
--   4. Recupera lo que se puede del pasado (cuentas, mascotas, alertas que
--      siguen guardadas…). Los escaneos antiguos no se pueden recuperar.
--   5. Las funciones que usa el panel. Solo responden a administradores.
--   6. Las funciones de siempre (placa, tarjeta, Comunidad) pasan a leer
--      sus límites de la tabla de ajustes. Si un ajuste falta, usan el
--      valor de antes, así que nada deja de funcionar.
--
-- Se puede pegar más de una vez sin problema.
-- AL FINAL hay una línea para darte permiso de administración: cambia
-- el email por el tuyo antes de pegar.
-- =====================================================================


-- ---------- 1. ADMINISTRADORES ----------
create table if not exists public.administradores (
  usuario_id  uuid primary key references auth.users (id) on delete cascade,
  creado_en   timestamptz not null default now()
);
alter table public.administradores enable row level security;
revoke all on public.administradores from anon, authenticated;   -- nadie la lee directamente

create or replace function public.es_admin()
returns boolean
language sql
stable
security definer set search_path = ''
as $$
  select exists (select 1 from public.administradores where usuario_id = auth.uid());
$$;
grant execute on function public.es_admin() to authenticated;


-- ---------- 2. AJUSTES ----------
create table if not exists public.ajustes (
  clave           text primary key,
  valor           numeric not null,
  minimo          numeric not null,
  maximo          numeric not null,
  nombre          text not null,
  explicacion     text not null default '',
  grupo           text not null default 'General',
  orden           smallint not null default 0,
  actualizado_en  timestamptz not null default now()
);
alter table public.ajustes enable row level security;
revoke all on public.ajustes from anon, authenticated;
grant select on public.ajustes to anon, authenticated;   -- la web los lee (no son secretos)
drop policy if exists "Todos leen los ajustes" on public.ajustes;
create policy "Todos leen los ajustes" on public.ajustes for select to anon, authenticated using (true);

-- Valores iniciales = los que había en el código. Si ya existen, no se tocan.
insert into public.ajustes (clave, valor, minimo, maximo, nombre, explicacion, grupo, orden) values
  ('comunidad_radio_max_km', 20, 1, 20, 'Radio máximo de una zona (km)',
   'Hasta qué distancia puede pedir alertas un miembro en cada zona.', 'Comunidad AlertaPatas', 1),
  ('comunidad_radio_defecto_km', 5, 1, 20, 'Radio al crear una zona (km)',
   'Distancia que sale marcada al crear una zona nueva.', 'Comunidad AlertaPatas', 2),
  ('comunidad_zonas_max', 5, 1, 10, 'Zonas por miembro',
   'Cuántas zonas puede tener cada miembro como mucho.', 'Comunidad AlertaPatas', 3),
  ('comunidad_alertas_dia_max', 10, 1, 10, 'Alertas al día por miembro (tope)',
   'Cada miembro elige cuántas quiere; esto es el tope para todo el mundo.', 'Comunidad AlertaPatas', 4),
  ('comunidad_personas_por_busqueda', 1000, 10, 5000, 'Personas avisadas por búsqueda',
   'Como mucho, a cuántos miembros (los más cercanos) se avisa de cada búsqueda.', 'Comunidad AlertaPatas', 5),
  ('placa_avisos_hora_max', 10, 1, 50, '«Avisar a su familia» por mascota y hora',
   'Frena abusos: cuántos avisos de «la he encontrado» se aceptan por mascota en una hora.', 'Placa y tarjeta', 1),
  ('placa_minutos_entre_escaneos', 10, 1, 120, 'Minutos entre avisos de escaneo',
   'En modo búsqueda, cada escaneo avisa a la familia como mucho una vez cada estos minutos.', 'Placa y tarjeta', 2),
  ('tarjeta_avisos_hora_max', 5, 1, 20, 'Avisos de accidente por tarjeta y hora',
   'Frena abusos: cuántos avisos de accidente se aceptan por tarjeta en una hora.', 'Placa y tarjeta', 3)
on conflict (clave) do nothing;

-- Lee un ajuste; si no existe, devuelve el valor de siempre
create or replace function public.ajuste(p_clave text, p_defecto numeric)
returns numeric
language sql
stable
security definer set search_path = ''
as $$
  select coalesce((select valor from public.ajustes where clave = p_clave), p_defecto);
$$;


-- ---------- 3. ESTADÍSTICAS (el contador) ----------
create table if not exists public.estadisticas (
  id          bigint generated always as identity primary key,
  tipo        text not null,          -- qué pasó: cuenta_nueva, escaneo_placa…
  detalle     text,                   -- un matiz sin datos personales: especie, servicio…
  valor       real,                   -- un número si hace falta: horas, km…
  recuperado  boolean not null default false,   -- true = reconstruido del pasado
  creado_en   timestamptz not null default now()
);
create index if not exists estadisticas_tipo_fecha_idx on public.estadisticas (tipo, creado_en);
alter table public.estadisticas enable row level security;
revoke all on public.estadisticas from anon, authenticated;   -- solo se lee desde el panel

create or replace function public.apuntar(p_tipo text, p_detalle text default null, p_valor real default null)
returns void
language sql
security definer set search_path = ''
as $$
  insert into public.estadisticas (tipo, detalle, valor) values (p_tipo, p_detalle, p_valor);
$$;
revoke all on function public.apuntar(text, text, real) from public, anon, authenticated;

-- Un solo "vigilante" para todas las tablas: mira qué tabla y qué cambio es, y lo apunta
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
    if new.tipo in ('encontrada', 'accidente') then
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

drop trigger if exists contar_propietarios on public.propietarios;
create trigger contar_propietarios after insert or delete on public.propietarios
  for each row execute function public.contar_evento();
drop trigger if exists contar_mascotas on public.mascotas;
create trigger contar_mascotas after insert or delete or update of modo_perdida on public.mascotas
  for each row execute function public.contar_evento();
drop trigger if exists contar_avisos on public.avisos;
create trigger contar_avisos after insert on public.avisos
  for each row execute function public.contar_evento();
drop trigger if exists contar_confianza on public.personas_confianza;
create trigger contar_confianza after insert or update of aceptada_en on public.personas_confianza
  for each row execute function public.contar_evento();
drop trigger if exists contar_miembros on public.comunidad_miembros;
create trigger contar_miembros after insert or delete on public.comunidad_miembros
  for each row execute function public.contar_evento();
drop trigger if exists contar_zonas on public.comunidad_zonas;
create trigger contar_zonas after insert on public.comunidad_zonas
  for each row execute function public.contar_evento();
drop trigger if exists contar_alertas_comunidad on public.alertas_comunidad;
create trigger contar_alertas_comunidad after insert on public.alertas_comunidad
  for each row execute function public.contar_evento();
drop trigger if exists contar_lista_espera on public.lista_espera;
create trigger contar_lista_espera after insert on public.lista_espera
  for each row execute function public.contar_evento();
drop trigger if exists contar_push on public.suscripciones_push;
create trigger contar_push after insert on public.suscripciones_push
  for each row execute function public.contar_evento();

-- "¿Ha vuelto a casa?": lo responde la persona dueña al quitar el modo búsqueda
create or replace function public.registrar_fin_busqueda(p_mascota_id uuid, p_volvio boolean)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.mascotas where id = p_mascota_id and propietario_id = auth.uid()) then
    return;
  end if;
  perform public.apuntar('busqueda_resultado', case when p_volvio then 'volvio' else 'otro' end);
end;
$$;
revoke all on function public.registrar_fin_busqueda(uuid, boolean) from public, anon;
grant execute on function public.registrar_fin_busqueda(uuid, boolean) to authenticated;


-- ---------- 4. RECUPERAR EL PASADO (solo la primera vez) ----------
do $$
begin
  if exists (select 1 from public.estadisticas where recuperado) then
    return;   -- ya se hizo
  end if;
  insert into public.estadisticas (tipo, detalle, valor, recuperado, creado_en)
            select 'cuenta_nueva', null, null::real, true, creado_en from public.propietarios
  union all select 'mascota_nueva', especie, null, true, creado_en from public.mascotas
  union all select 'busqueda_activada', null, null, true, perdida_desde from public.mascotas
            where modo_perdida and perdida_desde is not null
  union all select 'aviso_' || tipo, null, null, true, creado_en from public.avisos
            where tipo in ('encontrada', 'accidente')
  union all select 'invitacion_enviada', null, null, true, creado_en from public.personas_confianza
  union all select 'invitacion_aceptada', null, null, true, aceptada_en from public.personas_confianza
            where aceptada_en is not null
  union all select 'miembro_nuevo', null, null, true, creado_en from public.comunidad_miembros
  union all select 'zona_nueva', null, radio_km::real, true, creado_en from public.comunidad_zonas
  union all select 'alerta_comunidad', null, distancia_km, true, enviada_en from public.alertas_comunidad
  union all select 'lista_espera', servicio, null, true, creado from public.lista_espera
  union all select 'movil_activado', null, null, true, creado_en from public.suscripciones_push;
end;
$$;


-- ---------- 5. FUNCIONES DEL PANEL (solo administradores) ----------

-- Las cifras de "ahora mismo"
create or replace function public.admin_resumen()
returns jsonb
language plpgsql
stable
security definer set search_path = ''
as $$
begin
  if not public.es_admin() then
    raise exception 'NO_ADMIN';
  end if;
  return jsonb_build_object(
    'cuentas',            (select count(*) from public.propietarios),
    'cuentas_activas_30', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'mascotas',           (select count(*) from public.mascotas),
    'por_especie',        coalesce((select jsonb_object_agg(especie, n) from
                            (select especie, count(*) n from public.mascotas group by especie) e), '{}'::jsonb),
    'en_busqueda',        (select count(*) from public.mascotas where modo_perdida),
    'con_tarjeta',        (select count(*) from public.propietarios where codigo_tarjeta is not null),
    'confianza_aceptadas',(select count(*) from public.personas_confianza where aceptada_en is not null),
    'confianza_pendientes',(select count(*) from public.personas_confianza where aceptada_en is null),
    'miembros',           (select count(*) from public.comunidad_miembros where activo),
    'miembros_sin_mascota',(select count(*) from public.comunidad_miembros c where c.activo
                            and not exists (select 1 from public.mascotas m where m.propietario_id = c.usuario_id)),
    'miembros_email',     (select count(*) from public.comunidad_miembros where activo and por_email),
    'miembros_movil',     (select count(*) from public.comunidad_miembros where activo and por_movil),
    'alertas_dia_media',  (select round(avg(max_al_dia), 1) from public.comunidad_miembros where activo),
    'zonas',              (select count(*) from public.comunidad_zonas),
    'radio_medio',        (select round(avg(radio_km), 1) from public.comunidad_zonas),
    'movil_activado',     (select count(distinct usuario_id) from public.suscripciones_push),
    'lista_espera',       coalesce((select jsonb_object_agg(coalesce(servicio, 'sin indicar'), n) from
                            (select servicio, count(*) n from public.lista_espera group by servicio) l), '{}'::jsonb),
    'volvieron',          (select count(*) from public.estadisticas where tipo = 'busqueda_resultado' and detalle = 'volvio'),
    'terminadas_otro',    (select count(*) from public.estadisticas where tipo = 'busqueda_resultado' and detalle = 'otro'),
    'horas_mediana',      (select round(percentile_cont(0.5) within group (order by valor)::numeric, 1)
                            from public.estadisticas where tipo = 'busqueda_terminada' and valor is not null),
    'contando_desde',     (select min(creado_en) from public.estadisticas where not recuperado)
  );
end;
$$;

-- El histórico: cuántas veces pasó cada cosa cada día (hora de España)
drop function if exists public.admin_serie(int);
create or replace function public.admin_serie(p_dias int default 30)
returns table (dia date, tipo text, detalle text, total bigint)
language plpgsql
stable
security definer set search_path = ''
as $$
begin
  if not public.es_admin() then
    raise exception 'NO_ADMIN';
  end if;
  return query
    select (e.creado_en at time zone 'Europe/Madrid')::date, e.tipo, e.detalle, count(*)
    from public.estadisticas e
    where e.creado_en >= (now() at time zone 'Europe/Madrid')::date - least(greatest(p_dias, 1), 3650) + 1
    group by 1, 2, 3
    order by 1, 2, 3;
end;
$$;

-- Cambiar un ajuste (comprueba que el número está dentro de lo permitido)
create or replace function public.admin_guardar_ajuste(p_clave text, p_valor numeric)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  a public.ajustes;
begin
  if not public.es_admin() then
    raise exception 'NO_ADMIN';
  end if;
  select * into a from public.ajustes where clave = p_clave;
  if not found then
    raise exception 'AJUSTE_NO_EXISTE';
  end if;
  if p_valor is null or p_valor < a.minimo or p_valor > a.maximo then
    raise exception 'AJUSTE_FUERA_DE_RANGO';
  end if;
  update public.ajustes set valor = round(p_valor), actualizado_en = now() where clave = p_clave;
end;
$$;

revoke all on function public.admin_resumen() from public, anon;
revoke all on function public.admin_serie(int) from public, anon;
revoke all on function public.admin_guardar_ajuste(text, numeric) from public, anon;
grant execute on function public.admin_resumen() to authenticated;
grant execute on function public.admin_serie(int) to authenticated;
grant execute on function public.admin_guardar_ajuste(text, numeric) to authenticated;


-- ---------- 6. LAS FUNCIONES DE SIEMPRE LEEN LOS AJUSTES ----------

-- Escaneo de la placa: ahora se cuentan TODOS (para estadísticas) y,
-- en modo búsqueda, se avisa a la familia como antes.
create or replace function public.registrar_escaneo(p_codigo text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  m public.mascotas;
begin
  select * into m from public.mascotas where codigo_placa = upper(p_codigo);
  if not found then
    return;
  end if;
  perform public.apuntar('escaneo_placa', case when m.modo_perdida then 'en_busqueda' else 'en_casa' end);
  if not m.modo_perdida then
    return;
  end if;
  if exists (select 1 from public.avisos
             where mascota_id = m.id and tipo = 'escaneo'
               and creado_en > now() - make_interval(mins => public.ajuste('placa_minutos_entre_escaneos', 10)::int)) then
    return;
  end if;
  insert into public.avisos (propietario_id, mascota_id, tipo)
  values (m.propietario_id, m.id, 'escaneo');
end;
$$;

create or replace function public.avisar_encontrada(
  p_codigo text, p_mensaje text default null, p_telefono text default null,
  p_latitud double precision default null, p_longitud double precision default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  m public.mascotas;
begin
  select * into m from public.mascotas where codigo_placa = upper(p_codigo);
  if not found then
    raise exception 'PLACA_NO_VALIDA';
  end if;
  if (select count(*) from public.avisos
      where mascota_id = m.id and tipo = 'encontrada'
        and creado_en > now() - interval '1 hour') >= public.ajuste('placa_avisos_hora_max', 10) then
    raise exception 'DEMASIADOS_AVISOS';
  end if;
  insert into public.avisos (propietario_id, mascota_id, tipo, mensaje, telefono, latitud, longitud)
  values (m.propietario_id, m.id, 'encontrada',
          left(p_mensaje, 1000), left(p_telefono, 30), p_latitud, p_longitud);
end;
$$;

create or replace function public.avisar_accidente(
  p_codigo text, p_mensaje text default null, p_lugar text default null, p_telefono text default null,
  p_latitud double precision default null, p_longitud double precision default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_propietario uuid;
begin
  select id into v_propietario from public.propietarios where codigo_tarjeta = upper(p_codigo);
  if v_propietario is null then
    raise exception 'TARJETA_NO_VALIDA';
  end if;
  if (select count(*) from public.avisos
      where propietario_id = v_propietario and tipo = 'accidente'
        and creado_en > now() - interval '1 hour') >= public.ajuste('tarjeta_avisos_hora_max', 5) then
    raise exception 'DEMASIADOS_AVISOS';
  end if;
  insert into public.avisos (propietario_id, tipo, mensaje, lugar, telefono, latitud, longitud)
  values (v_propietario, 'accidente', left(p_mensaje, 1000), left(p_lugar, 200),
          left(p_telefono, 30), p_latitud, p_longitud);
end;
$$;

create or replace function public.limitar_zonas()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if (select count(*) from public.comunidad_zonas where usuario_id = new.usuario_id)
       >= public.ajuste('comunidad_zonas_max', 5) then
    raise exception 'MAXIMO_ZONAS';
  end if;
  return new;
end;
$$;

-- El radio de una zona no puede pasar del máximo del panel (si pasa, se ajusta solo)
create or replace function public.limitar_radio_zona()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  new.radio_km := least(new.radio_km, public.ajuste('comunidad_radio_max_km', 20)::smallint);
  return new;
end;
$$;
drop trigger if exists al_guardar_radio_zona on public.comunidad_zonas;
create trigger al_guardar_radio_zona
  before insert or update of radio_km on public.comunidad_zonas
  for each row execute function public.limitar_radio_zona();

create or replace function public.preparar_alerta_comunidad(p_mascota_id uuid)
returns table (usuario_id uuid, por_email boolean, por_movil boolean, distancia_km real)
language plpgsql
security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  m public.mascotas;
  v_tope_dia int := public.ajuste('comunidad_alertas_dia_max', 10)::int;
  v_max_personas int := public.ajuste('comunidad_personas_por_busqueda', 1000)::int;
begin
  select * into m from public.mascotas where id = p_mascota_id;
  if not found or not m.modo_perdida or not m.avisar_comunidad
     or m.busqueda_latitud is null or m.perdida_desde is null then
    return;
  end if;

  return query
  with dentro as (   -- la zona más cercana de cada miembro que tiene la mascota dentro
    select z.usuario_id,
           min(public.distancia_km(z.latitud, z.longitud, m.busqueda_latitud, m.busqueda_longitud)) as km
    from public.comunidad_zonas z
    where public.distancia_km(z.latitud, z.longitud, m.busqueda_latitud, m.busqueda_longitud) <= z.radio_km
    group by z.usuario_id
  ), cerca as (
    select d.usuario_id, c.por_email, c.por_movil, d.km
    from dentro d
    join public.comunidad_miembros c on c.usuario_id = d.usuario_id
    where c.activo and (c.por_email or c.por_movil)
      and d.usuario_id <> m.propietario_id
      and (select count(*) from public.alertas_comunidad a
           where a.usuario_id = d.usuario_id and a.enviada_en > now() - interval '24 hours')
          < least(c.max_al_dia, v_tope_dia)
  ), nuevos as (
    insert into public.alertas_comunidad (mascota_id, usuario_id, perdida_desde, distancia_km)
    select m.id, c.usuario_id, m.perdida_desde, c.km::real
    from cerca c
    order by c.km
    limit v_max_personas
    on conflict (mascota_id, usuario_id, perdida_desde) do nothing
    returning alertas_comunidad.usuario_id, alertas_comunidad.distancia_km
  )
  select n.usuario_id, c.por_email, c.por_movil, n.distancia_km
  from nuevos n join cerca c on c.usuario_id = n.usuario_id;
end;
$$;


-- ---------- 7. TU PERMISO DE ADMINISTRACIÓN ----------
-- Cambia el email por el de TU cuenta de AlertaPatas (el que usas para entrar).
insert into public.administradores (usuario_id)
select id from auth.users where email = 'PON-AQUI-TU-EMAIL@ejemplo.com'
on conflict do nothing;
