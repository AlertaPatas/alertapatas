-- 71: el QR del cartel, la tarjeta comprobada y repetir un simulacro que ha fallado.
--   · El QR del cartel solo enseña los cuidados de las mascotas elegidas para ese cartel.
--   · Descargar la tarjeta ya no cuenta como tenerla: la persona confirma que la lleva y que el QR funciona.
--   · El simulacro sigue siendo uno cada 7 días, pero si falla se puede repetir antes, dos veces como mucho.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 70 y ANTES de publicar la web. Se puede repetir.
begin;

-- ---------- 1. Mascotas del cartel ----------
-- Vacía (null) = todavía no ha elegido. La página guarda la selección al cambiarla o al descargar el cartel.
do $$ begin
  if not exists(select 1 from information_schema.columns
    where table_schema='public' and table_name='propietarios' and column_name='cartel_mascotas') then
    alter table public.propietarios add column cartel_mascotas uuid[]
      constraint cartel_mascotas_tope check (cardinality(cartel_mascotas) <= 200);
    -- Quien ya enseña cuidados sigue con las mascotas de hoy; las que añada después, solo si las marca.
    update public.propietarios p set cartel_mascotas=coalesce((
      select array_agg(m.id order by m.creado_en) from public.mascotas m
      where m.propietario_id=p.id or exists(select 1 from public.mascota_propietarios x
        where x.mascota_id=m.id and x.usuario_id=p.id)),'{}'::uuid[])
    where p.cartel_qr='cuidados';
  end if;
end $$;
grant update (cartel_mascotas) on public.propietarios to authenticated;

create or replace function public.ver_cartel(p_codigo text)
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'mostrar', p.cartel_qr,
    'mascotas', case when p.cartel_qr = 'cuidados' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'nombre', m.nombre, 'especie', m.especie,
        'datos', (select coalesce(jsonb_agg(jsonb_build_object('campo', c, 'valor', to_jsonb(m) ->> c)), '[]'::jsonb)
                  from unnest(array['alergias', 'medicacion', 'dieta', 'cuidados', 'veterinario_nombre', 'veterinario_telefono']) c
                  where m.visibilidad ->> c = 'todos' and coalesce(to_jsonb(m) ->> c, '') <> '')) order by m.creado_en)
      from public.mascotas m
      -- La lista solo quita: nunca enseña una mascota que no sea de esta cuenta.
      where (p.cartel_mascotas is null or m.id = any(p.cartel_mascotas))
        and (m.propietario_id = p.id
          or exists (select 1 from public.mascota_propietarios x where x.mascota_id = m.id and x.usuario_id = p.id))), '[]'::jsonb)
    else '[]'::jsonb end)
  from public.propietarios p
  where p.codigo_cartel = public.codigo_real(p_codigo, 'cartel') and p.cartel_qr <> 'ninguno';
$$;
grant execute on function public.ver_cartel(text) to anon, authenticated;

-- ---------- 2. Tarjeta comprobada ----------
-- Guarda el código comprobado: si se crea otro QR, vuelve a quedar pendiente.
alter table public.propietarios add column if not exists tarjeta_comprobada text
  constraint tarjeta_comprobada_formato check (tarjeta_comprobada is null or tarjeta_comprobada ~ '^[A-Za-z0-9]{1,16}$');
grant update (tarjeta_comprobada) on public.propietarios to authenticated;

-- ---------- 3. ¿Ha fallado una prueba? ----------
-- Devuelve por qué ha fallado (vacío si no ha fallado):
--   sin_ayuda      se preguntó a todos los contactos y alguna mascota se quedó sin «Me encargo yo»
--   sin_respuesta  un contacto avisado no respondió dentro de su tiempo, aunque después lo hiciera otro
--   sin_envio      un email no pudo salir
-- No es un fallo un «No puedo» si otra persona se encarga, ni parar la prueba antes de tiempo.
create or replace function public.fallos_prueba_v2(p_aviso uuid)
returns text[] language sql stable security definer set search_path = '' as $$
  with a as (
    select v.id, v.cadena_agotada_en, make_interval(mins => coalesce(p.espera_cadena_min,15)::int) espera,
      v.creado_en + interval '72 hours' <= coalesce(v.terminado_en,now()) caducada,
      -- Desde aquí ya no hacía falta que respondiera nadie más
      least(v.resuelto_en, v.terminado_en, v.creado_en + interval '72 hours', now()) fin
    from public.avisos v join public.propietarios p on p.id=v.propietario_id
    where v.id=p_aviso and v.tipo='accidente' and v.es_prueba
  )
  select array_remove(array[
    case when exists(select 1 from a join public.avisos_mascotas am on am.aviso_id=a.id
      where am.cubierta_por is null and (a.caducada or (a.cadena_agotada_en is not null
        -- La segunda pregunta también tiene su tiempo de respuesta
        and not exists(select 1 from public.avisos_cadena c where c.aviso_id=a.id and c.repregunta
          and c.respuesta is null and c.sin_entrega_en is null and c.avisado_en+a.espera>a.fin))))
      then 'sin_ayuda' end,
    case when exists(select 1 from a join public.avisos_cadena c on c.aviso_id=a.id
      where not c.repregunta and c.sin_entrega_en is null and c.avisado_en+a.espera<=a.fin
        and (c.respuesta is null or c.respondido_en>c.avisado_en+a.espera))
      then 'sin_respuesta' end,
    case when exists(select 1 from a join public.avisos_cadena c on c.aviso_id=a.id where c.sin_entrega_en is not null)
      or exists(select 1 from a join public.eventos_aviso_v2 e on e.aviso_id=a.id
        join public.entregas_aviso_v2 t on t.evento_id=e.id where t.canal='email' and t.estado='fallida')
      then 'sin_envio' end
  ],null);
$$;
revoke all on function public.fallos_prueba_v2(uuid) from public, anon, authenticated;

-- ¿Puede empezar otra prueba? Una cada 7 días; si la última ha fallado, hasta 3 en 7 días.
create or replace function public.turno_prueba_v2(p_usuario uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  fechas timestamptz[]; ultima uuid; fallos text[] := '{}';
  repetir boolean := false; desde timestamptz;
begin
  select array_agg(creado_en order by creado_en desc), (array_agg(id order by creado_en desc))[1] into fechas, ultima
    from public.avisos where propietario_id=p_usuario and tipo='accidente' and es_prueba
      and solicitud_publica is null and creado_en>now()-interval '7 days';
  if ultima is null then return jsonb_build_object('puede',true,'aviso',null,'fallos','[]'::jsonb,'quedan',0,'desde',null); end if;
  fallos := public.fallos_prueba_v2(ultima);
  repetir := cardinality(fallos)>0;
  desde := (case when repetir then fechas[3] else fechas[1] end) + interval '7 days';   -- null: ya puede
  return jsonb_build_object('puede',desde is null,'aviso',ultima,'fallos',to_jsonb(fallos),
    'quedan',case when repetir then greatest(0,3-cardinality(fechas)) else 0 end,'desde',desde);
end $$;
revoke all on function public.turno_prueba_v2(uuid) from public, anon, authenticated;

create or replace function public.estado_prueba_v2()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when (select auth.uid()) is null then null else public.turno_prueba_v2((select auth.uid())) end;
$$;
revoke all on function public.estado_prueba_v2() from public, anon;
grant execute on function public.estado_prueba_v2() to authenticated;

create or replace function public.probar_plan()
returns uuid
language plpgsql
security definer set search_path = ''
as $$
declare
  v_yo uuid := (select auth.uid());
  v_id uuid;
  turno jsonb;
begin
  if v_yo is null then raise exception 'NO_HAS_ENTRADO'; end if;
  if (select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)) then raise exception 'CUENTA_PROVISIONAL'; end if;

  perform 1 from public.propietarios where id=v_yo for update;
  -- Una sola a la vez: ni con una emergencia de verdad abierta ni con otra prueba en marcha
  if exists (select 1 from public.avisos
             where propietario_id = v_yo and tipo = 'accidente' and terminado_en is null
               and creado_en > now() - interval '72 hours') then
    raise exception 'PRUEBA_YA_ABIERTA';
  end if;
  -- Una a la semana, para no cansar a los contactos. Si la última falló, dos repeticiones más.
  turno := public.turno_prueba_v2(v_yo);
  if not (turno->>'puede')::boolean then
    if jsonb_array_length(turno->'fallos')>0 then raise exception 'PRUEBA_SIN_REPETICIONES'; end if;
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

commit;
