-- 31 · Tres niveles de visibilidad para cada dato e imagen de la ficha
--
--   «Público»       (visibilidad = 'todos')     → lo ve cualquiera que escanee la placa, siempre
--   «Modo búsqueda» (visibilidad = 'busqueda')  → lo ve cualquiera, pero SOLO con el modo búsqueda activado
--   «Privado»       (visibilidad = 'confianza') → solo propietarios y contactos de confianza
--
-- Los valores que ya hay no cambian («todos» sigue siendo Público y «confianza» pasa a llamarse
-- Privado en la web). El teléfono sigue con su propia regla (telefono_en_placa, SQL 28).
-- Se puede ejecutar varias veces sin problema. Vale antes de publicar la web: la web antigua
-- no usa 'busqueda' todavía.

begin;

-- ---------- 1. Lo que se ve al escanear la placa (o abrir el enlace compartido) ----------
create or replace function public.ver_placa(p_codigo text)
returns jsonb
language plpgsql
stable security definer set search_path = ''
as $$
declare
  m public.mascotas;
  tel text;
  datos jsonb := '[]'::jsonb;
  campo text;
  valor text;
  con_marca boolean;
  compartido boolean := exists (select 1 from public.mascotas where codigo_compartir = upper(p_codigo));
  niveles text[];
begin
  select * into m from public.mascotas where codigo_placa = public.codigo_real(p_codigo, 'placa');
  if not found then
    return null;
  end if;
  -- Qué niveles se enseñan ahora: Público siempre; Modo búsqueda solo si está en búsqueda
  niveles := case when m.modo_perdida then array['todos', 'busqueda'] else array['todos'] end;

  foreach campo in array array['sexo', 'raza', 'fecha_nacimiento', 'senas', 'alergias',
      'veterinario_nombre', 'veterinario_telefono', 'dieta', 'cuidados', 'medicacion'] loop
    if m.visibilidad ->> campo = any (niveles) then
      valor := to_jsonb(m) ->> campo;
      if valor is not null and valor <> '' then
        datos := datos || jsonb_build_object('campo', campo, 'valor', valor);
      end if;
    end if;
  end loop;

  -- El teléfono solo se ve al escanear la placa, nunca desde un enlace compartido o el mapa
  if not compartido and (m.telefono_en_placa = 'siempre' or (m.telefono_en_placa = 'perdida' and m.modo_perdida)) then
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
    'compartido', compartido,
    'datos', datos,
    'extras', coalesce((select jsonb_agg(jsonb_build_object('nombre', e ->> 'nombre', 'valor', e ->> 'valor'))
                        from jsonb_array_elements(m.campos_extra) e
                        where e ->> 'visibilidad' = any (niveles)), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object('ruta', f ->> 'ruta', 'descripcion', f ->> 'descripcion',
                                                           'tipo', f ->> 'tipo',
                                                           'principal', case when con_marca
                                                                             then coalesce((f ->> 'perfil')::boolean, false)
                                                                             else n = 1 end) order by n)
                       from jsonb_array_elements(m.fotos) with ordinality as x(f, n)
                       where f ->> 'visibilidad' = any (niveles)), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.ver_placa(text) to anon, authenticated;

-- ---------- 2. Qué fotos se pueden abrir sin cuenta ----------
-- Las de «Modo búsqueda», solo mientras la mascota está en búsqueda
create or replace function public.es_foto_publica(ruta text)
returns boolean
language sql
stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.mascotas
    where fotos @> jsonb_build_array(jsonb_build_object('ruta', ruta, 'visibilidad', 'todos'))
  ) or exists (
    select 1 from public.mascotas
    where modo_perdida and fotos @> jsonb_build_array(jsonb_build_object('ruta', ruta, 'visibilidad', 'busqueda'))
  );
$$;

commit;
