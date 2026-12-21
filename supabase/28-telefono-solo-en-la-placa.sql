-- =====================================================================
-- 28. EL TELÉFONO SOLO SE VE AL ESCANEAR LA PLACA (decidido por Jon, 21-dic)
--
-- Cada mascota tiene un segundo código, «codigo_compartir», para los enlaces que se
-- comparten (redes, WhatsApp, mapa «Se buscan ahora», alertas de la Comunidad, cartel de búsqueda).
-- Con ese código la página /p/... es la misma ficha, con «Avisar a su familia», pero
-- SIN el teléfono. El teléfono solo aparece con el código de la placa (el QR/NFC físico),
-- y solo si la familia lo ha decidido así.
-- Abrir un enlace compartido tampoco cuenta como «han escaneado la placa».
--
-- Se puede ejecutar varias veces sin problema. Va después del 27.
-- Después: redesplegar alertar-comunidad (sus emails enlazan con el código nuevo).
-- =====================================================================

alter table public.mascotas
  add column if not exists codigo_compartir text unique default public.generar_codigo();
update public.mascotas set codigo_compartir = public.generar_codigo() where codigo_compartir is null;
alter table public.mascotas alter column codigo_compartir set not null;

-- Nadie puede cambiar sus códigos a mano (se generan solos)
create or replace function public.proteger_codigo_compartir()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.codigo_compartir := old.codigo_compartir;
  return new;
end;
$$;
drop trigger if exists al_cambiar_codigo_compartir on public.mascotas;
create trigger al_cambiar_codigo_compartir
  before update of codigo_compartir on public.mascotas
  for each row execute function public.proteger_codigo_compartir();

-- El código compartido lleva a la misma mascota que su placa
create or replace function public.codigo_real(p_codigo text, p_tipo text)
returns text
language sql
stable security definer set search_path = ''
as $$
  select coalesce(
    (select case p_tipo
              when 'placa' then (select m.codigo_placa from public.mascotas m where m.id = f.mascota_id)
              when 'tarjeta' then (select p.codigo_tarjeta from public.propietarios p where p.id = f.usuario_id)
              when 'cartel' then (select p.codigo_cartel from public.propietarios p where p.id = f.usuario_id)
            end
     from public.codigos_fisicos f
     where f.codigo = upper(p_codigo) and f.tipo = p_tipo and f.activado_en is not null),
    case when p_tipo = 'placa'
         then (select m.codigo_placa from public.mascotas m where m.codigo_compartir = upper(p_codigo)) end,
    upper(p_codigo));
$$;
revoke execute on function public.codigo_real(text, text) from public, anon, authenticated;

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
begin
  select * into m from public.mascotas where codigo_placa = public.codigo_real(p_codigo, 'placa');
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

create or replace function public.registrar_escaneo(p_codigo text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  m public.mascotas;
begin
  select * into m from public.mascotas where codigo_placa = public.codigo_real(p_codigo, 'placa');
  if not found then
    return;
  end if;
  -- Abrir un enlace compartido no es escanear la placa
  if exists (select 1 from public.mascotas where codigo_compartir = upper(p_codigo)) then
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

-- El mapa de la portada enlaza con el código compartido (sin teléfono)
create or replace function public.mascotas_en_busqueda()
returns jsonb
language sql
stable
security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'nombre', m.nombre,
           'especie', m.especie,
           'codigo', m.codigo_compartir,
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
