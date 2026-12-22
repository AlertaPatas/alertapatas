-- =====================================================================
-- 34. «SU PLACA»: CADA FICHA DICE SI LA MASCOTA LLEVA PLACA, Y SU MICROCHIP
--
-- No todas las mascotas pueden llevar una placa colgada. En cada ficha se elige:
--   · 'kit'       → lleva una placa de la Colección AlertaPatas (se activa escaneando su QR, SQL 22)
--   · 'impresa'   → lleva la placa que te imprimes tú (PDF)
--   · 'sin_placa' → no lleva placa: si se pierde, cuentan el cartel de búsqueda, la Comunidad y el microchip
-- Nada elegido (null) = todavía sin decidir.
-- La «ficha completa» (SQL 32) puede pedirlo con el ajuste ficha_pide_placa: se cumple con una
-- placa del kit ya activada, con la impresa o con «No lleva placa».
-- Nuevo dato «microchip» (con su visibilidad, como los demás; por defecto Privado).
--
-- Se puede ejecutar varias veces sin problema. Va después del 33. Vale antes de publicar la web.
-- =====================================================================

begin;

alter table public.mascotas add column if not exists placa text;
alter table public.mascotas drop constraint if exists mascotas_placa_check;
alter table public.mascotas add constraint mascotas_placa_check check (placa in ('kit', 'impresa', 'sin_placa'));

alter table public.mascotas add column if not exists microchip text;
alter table public.mascotas drop constraint if exists mascotas_microchip_check;
alter table public.mascotas add constraint mascotas_microchip_check check (char_length(microchip) <= 40);

-- Quien ya activó una placa del kit para su mascota la tiene elegida
update public.mascotas m set placa = 'kit'
where m.placa is null
  and exists (select 1 from public.codigos_fisicos f where f.mascota_id = m.id and f.tipo = 'placa');

-- Al activar una placa del kit para una mascota, queda elegida «kit»
create or replace function public.placa_activada_en_ficha()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.tipo = 'placa' and new.mascota_id is not null then
    update public.mascotas set placa = 'kit' where id = new.mascota_id;
  end if;
  return new;
end;
$$;
revoke execute on function public.placa_activada_en_ficha() from public, anon, authenticated;
drop trigger if exists al_activar_placa_en_ficha on public.codigos_fisicos;
create trigger al_activar_placa_en_ficha
  after insert or update of mascota_id on public.codigos_fisicos
  for each row execute function public.placa_activada_en_ficha();

-- El ajuste del panel (grupo «Ficha completa», SQL 32)
insert into public.ajustes (clave, valor, minimo, maximo, nombre, explicacion, grupo, orden)
values ('ficha_pide_placa', 1, 0, 1, 'Placa decidida',
        'Pedir que elija qué placa lleva: una del kit ya activada, la que se imprime o «No lleva placa».',
        'Ficha completa', 10)
on conflict (clave) do nothing;

-- Lo que se ve al escanear la placa: igual que en el SQL 31, más el microchip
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
      'veterinario_nombre', 'veterinario_telefono', 'dieta', 'cuidados', 'medicacion', 'microchip'] loop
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

commit;
