-- =====================================================================
-- 18 · FOTO DE PERFIL E IMÁGENES ADICIONALES
-- =====================================================================
-- Qué hace este archivo (se pega entero en el SQL Editor de Supabase):
--
--   · Hasta ahora la «foto principal» era simplemente la primera foto.
--     Desde ahora cada foto dice si es la de perfil (perfil: true/false),
--     así una mascota puede tener imágenes adicionales sin foto de perfil.
--   · Las fichas antiguas (sin esa marca) siguen igual: su primera foto
--     es la de perfil.
--   · La foto de perfil siempre la ve todo el mundo.
--   · La página de la placa marca como «principal» la foto de perfil.
--
-- Es compatible con la web de antes: se puede pegar antes de publicar.
-- Se puede pegar más de una vez sin problema.
-- =====================================================================

-- ---------- 1. AL GUARDAR UNA FICHA ----------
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
  if jsonb_array_length(new.fotos) > 0 then
    if exists (select 1 from jsonb_array_elements(new.fotos) f where f ? 'perfil') then
      -- Fichas nuevas: la foto marcada como perfil la ve todo el mundo
      new.fotos := (select jsonb_agg(case when coalesce((f ->> 'perfil')::boolean, false)
                                          then jsonb_set(f, '{visibilidad}', '"todos"') else f end order by n)
                    from jsonb_array_elements(new.fotos) with ordinality as x(f, n));
    else
      -- Fichas antiguas: la primera
      new.fotos := jsonb_set(new.fotos, '{0,visibilidad}', '"todos"');
    end if;
  end if;
  return new;
end;
$$;

-- ---------- 2. LA PÁGINA DE LA PLACA ----------
-- (igual que en el archivo 17; solo cambia cómo se sabe cuál es la «principal»)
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
  con_marca boolean;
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

  con_marca := exists (select 1 from jsonb_array_elements(m.fotos) f where f ? 'perfil');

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
                                                           'tipo', f ->> 'tipo',
                                                           'principal', case when con_marca
                                                                             then coalesce((f ->> 'perfil')::boolean, false)
                                                                             else n = 1 end) order by n)
                       from jsonb_array_elements(m.fotos) with ordinality as x(f, n)
                       where f ->> 'visibilidad' = 'todos'), '[]'::jsonb)
  );
end;
$$;
