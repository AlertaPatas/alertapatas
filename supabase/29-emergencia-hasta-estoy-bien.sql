-- 29 · La emergencia sigue abierta hasta que la persona dueña pulsa «Estoy bien»
--
-- Antes: cuando un contacto pulsaba «Me encargo yo», la alerta quedaba «resuelta» y desaparecía
-- de «Tu plan». Pero la emergencia no ha terminado: solo se ha encontrado quien cuide de las
-- mascotas. Ahora hay dos momentos distintos:
--   · resuelto_en  → alguien se encarga (o la dueña está bien): se deja de avisar a más contactos
--   · terminado_en → la dueña ha pulsado «Estoy bien»: la emergencia se cierra del todo
-- El recuadro rojo de «Tu plan» se ve hasta terminado_en, con quién se encarga, y «Estoy bien»
-- avisa también a quien se encargó.
--
-- Se puede ejecutar varias veces sin problema. Después hay que redesplegar enviar-aviso.

begin;

alter table public.avisos add column if not exists terminado_en timestamptz;
alter table public.avisos add column if not exists fin_enviado_en timestamptz;   -- email de «Estoy bien» ya enviado

-- Las alertas que ya cerró la dueña con «Estoy bien» quedan terminadas
update public.avisos set terminado_en = resuelto_en
where tipo = 'accidente' and resuelto_por = 'propietario' and terminado_en is null;

-- «Estoy bien»: vale aunque un contacto ya se encargue
create or replace function public.estoy_bien(p_aviso uuid)
returns void
language plpgsql
security definer set search_path = ''
as $$
begin
  update public.avisos
  set terminado_en = now(),
      resuelto_en = coalesce(resuelto_en, now()),
      resuelto_por = coalesce(resuelto_por, 'propietario')
  where id = p_aviso and propietario_id = (select auth.uid()) and tipo = 'accidente' and terminado_en is null;
  if not found then raise exception 'ALERTA_NO_VALIDA'; end if;
  perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id', p_aviso, 'evento', 'estoy_bien'));
end;
$$;
revoke execute on function public.estoy_bien(uuid) from public, anon;
grant execute on function public.estoy_bien(uuid) to authenticated;

-- La página del contacto (alerta.html) sabe también si la dueña ya está bien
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
    'terminado_en', a.terminado_en,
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

commit;
