-- =====================================================================
-- 27. MAPA DE MASCOTAS QUE SE BUSCAN AHORA (portada)
--
-- La portada enseña un mapa con las mascotas en modo búsqueda. Reglas de privacidad:
--  · Solo las que tienen marcado «Avisar a la Comunidad» (su familia ya aceptó difundirlo).
--  · Solo la ZONA APROXIMADA (zona_latitud/longitud, movida hasta 300 m al azar, SQL 10),
--    nunca el sitio exacto. Se redondea además a 3 decimales (~100 m).
--  · Nombre, especie, foto de perfil pública y desde cuándo. Nada de teléfonos ni nombres de personas.
--  · Solo las perdidas en los últimos 30 días. Al volver a casa desaparecen al momento.
--
-- Se puede ejecutar varias veces sin problema. Va después del 26.
-- =====================================================================

create or replace function public.mascotas_en_busqueda()
returns jsonb
language sql
stable
security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'nombre', m.nombre,
           'especie', m.especie,
           'codigo', m.codigo_placa,
           'desde', m.perdida_desde,
           'latitud', round(m.zona_latitud::numeric, 3),
           'longitud', round(m.zona_longitud::numeric, 3),
           'foto', (select f ->> 'ruta' from jsonb_array_elements(m.fotos) f
                    where (f ->> 'perfil')::boolean and f ->> 'visibilidad' = 'todos' limit 1)
         ) order by m.perdida_desde desc), '[]'::jsonb)
  from (
    select * from public.mascotas
    where modo_perdida and avisar_comunidad
      and zona_latitud is not null and zona_longitud is not null
      and perdida_desde > now() - interval '30 days'
    order by perdida_desde desc
    limit 300
  ) m;
$$;
revoke execute on function public.mascotas_en_busqueda() from public;
grant execute on function public.mascotas_en_busqueda() to anon, authenticated;
