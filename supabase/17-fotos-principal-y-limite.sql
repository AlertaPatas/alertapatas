-- =====================================================================
-- 17 · FOTOS DE LA MASCOTA: FOTO PRINCIPAL Y LÍMITE CONFIGURABLE
-- =====================================================================
-- Qué hace este archivo (se pega entero en el SQL Editor de Supabase):
--
--   · Nuevo ajuste en el panel de administración: «Fotos por mascota»
--     (5 al empezar, se puede poner entre 1 y 10).
--   · La base de datos admite hasta 10 fotos, pero no deja AÑADIR más de
--     las que diga el ajuste. Si bajas el número, las mascotas que ya
--     tienen más fotos las conservan (solo no pueden subir otra).
--   · La primera foto es siempre la «foto principal» y siempre la puede
--     ver todo el mundo (sirve para reconocer al animal).
--   · La página de la placa ya devuelve también «qué muestra» cada foto
--     (medicina, comida, accesorio…).
--
-- Se puede pegar más de una vez sin problema.
-- =====================================================================

-- ---------- 1. EL AJUSTE ----------
insert into public.ajustes (clave, valor, minimo, maximo, nombre, explicacion, grupo, orden) values
  ('mascota_fotos_max', 5, 1, 10, 'Fotos por mascota',
   'Cuántas fotos puede tener cada mascota (la principal y las extra). Si lo bajas, quien ya tenga más las conserva.',
   'Fichas de mascotas', 1)
on conflict (clave) do nothing;

-- ---------- 2. TOPE DURO EN LA TABLA: 10 ----------
alter table public.mascotas drop constraint if exists mascotas_fotos_ok;
alter table public.mascotas add constraint mascotas_fotos_ok
  check (jsonb_typeof(fotos) = 'array' and jsonb_array_length(fotos) <= 10);

-- ---------- 3. AL GUARDAR UNA FICHA ----------
create or replace function public.revisar_fotos_mascota()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
declare
  v_max int := public.ajuste('mascota_fotos_max', 5)::int;
  v_antes int := 0;
begin
  if tg_op = 'UPDATE' then
    v_antes := jsonb_array_length(coalesce(old.fotos, '[]'::jsonb));
  end if;
  -- No se pueden añadir fotos por encima del ajuste (quitar siempre se puede)
  if jsonb_array_length(new.fotos) > v_max and jsonb_array_length(new.fotos) > v_antes then
    raise exception 'DEMASIADAS_FOTOS';
  end if;
  -- La foto principal (la primera) siempre la ve todo el mundo
  if jsonb_array_length(new.fotos) > 0 then
    new.fotos := jsonb_set(new.fotos, '{0,visibilidad}', '"todos"');
  end if;
  return new;
end;
$$;

drop trigger if exists al_guardar_fotos on public.mascotas;
create trigger al_guardar_fotos
  before insert or update of fotos on public.mascotas
  for each row execute function public.revisar_fotos_mascota();

-- ---------- 4. LA PÁGINA DE LA PLACA DEVUELVE «QUÉ MUESTRA» CADA FOTO ----------
-- (igual que en el archivo 10; solo se añade 'tipo' a cada foto)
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
    'fotos', coalesce((select jsonb_agg(jsonb_build_object('ruta', f ->> 'ruta', 'descripcion', f ->> 'descripcion',
                                                           'tipo', f ->> 'tipo', 'principal', n = 1) order by n)
                       from jsonb_array_elements(m.fotos) with ordinality as x(f, n)
                       where f ->> 'visibilidad' = 'todos'), '[]'::jsonb)
  );
end;
$$;
