-- 75: cada persona ve solo los datos que necesita. Añade consultas; todavía no quita ninguna.
--   · Nombre (y teléfono, a quien cuida) de las personas relacionadas, sin el resto de su perfil.
--   · Mensaje, lugar y teléfono de una alerta: su propietario siempre; los contactos, mientras hace falta.
--   · El enlace personal de cada paso de una emergencia, solo a quien va dirigido.
--   · Sin sesión ya no se pueden llamar comprobaciones que solo sirven con sesión.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 74 y ANTES de publicar la web. Se puede repetir.
-- La web anterior sigue funcionando. El 76 cierra las lecturas antiguas, con la web nueva ya publicada.
begin;
do $$ begin
  if to_regclass('public.correos_cuenta_v2') is null then raise exception 'Aplica primero el SQL 74'; end if;
end $$;

create or replace function public.personas_relacionadas_v2(p_ids uuid[]) returns table(id uuid,nombre text,telefono text)
language sql stable security definer set search_path='' as $$
  select p.id,p.nombre,case when p.id=(select auth.uid()) or public.es_de_confianza(p.id::text) then p.telefono end
  from public.propietarios p
  where p.id=any(p_ids[1:200]) and (select auth.uid()) is not null
    and (p.id=(select auth.uid()) or public.es_de_confianza(p.id::text) or public.comparto_mascota_con(p.id)); $$;

-- Los contactos dejan de ver lo que escribió quien avisó cuando la emergencia termina. En los avisos de la
-- placa y de la casa, que no se «cierran», pasados tres días (o mientras dure la búsqueda).
create or replace function public.detalles_avisos_v2(p_ids uuid[])
returns table(id uuid,mensaje text,lugar text,telefono text,email_contacto text,latitud double precision,longitud double precision)
language sql stable security definer set search_path='' as $$
  select a.id,a.mensaje,a.lugar,a.telefono,a.email_contacto,a.latitud,a.longitud
  from public.avisos a left join public.mascotas m on m.id=a.mascota_id
  where a.id=any(p_ids[1:400]) and a.eliminada_en is null and (select auth.uid()) is not null and (
    a.propietario_id=(select auth.uid())
    or (a.mascota_id is not null and a.tipo in ('encontrada','escaneo','perdida','en_casa','busqueda_quitada','traspaso_mascota') and public.es_mi_mascota(a.mascota_id::text))
    or (a.tipo='accidente' and a.terminado_en is null and public.me_han_avisado(a.id))
    or (a.tipo='casa' and a.creado_en>now()-interval '72 hours' and public.es_de_confianza(a.propietario_id::text))
    or (a.mascota_id is not null and a.tipo in ('encontrada','escaneo','perdida','en_casa','busqueda_quitada')
      and (a.creado_en>now()-interval '72 hours' or (m.modo_perdida and a.creado_en>=m.perdida_desde)) and public.cuido_de_mascota(a.mascota_id::text))); $$;

create or replace function public.mis_encargos_v2()
returns table(id uuid,token text,respuesta text,avisado_en timestamptz,aviso_id uuid,creado_en timestamptz,es_prueba boolean,persona text,telefono text)
language sql stable security definer set search_path='' as $$
  select c.id,c.token,c.respuesta,c.avisado_en,a.id,a.creado_en,a.es_prueba,p.nombre,p.telefono
  from public.avisos_cadena c join public.avisos a on a.id=c.aviso_id and a.terminado_en is null and a.eliminada_en is null
    join public.propietarios p on p.id=a.propietario_id
    join public.personas_confianza pc on pc.id=c.persona_id and pc.usuario_id=(select auth.uid())
  where a.propietario_id<>(select auth.uid()) and public.puedo_ver_paso_v2(c.id)
  order by c.avisado_en desc limit 20; $$;

revoke all on function public.personas_relacionadas_v2(uuid[]),public.detalles_avisos_v2(uuid[]),public.mis_encargos_v2() from public,anon,authenticated;
grant execute on function public.personas_relacionadas_v2(uuid[]),public.detalles_avisos_v2(uuid[]),public.mis_encargos_v2() to authenticated;

-- Ninguna página ni política las usa sin sesión.
revoke execute on function public.es_admin(),public.alerta_es_mia(uuid),public.comparto_mascota_con(uuid) from public,anon;
grant execute on function public.es_admin(),public.alerta_es_mia(uuid),public.comparto_mascota_con(uuid) to authenticated;
commit;

-- Para volver atrás: grant execute on function public.es_admin(),public.alerta_es_mia(uuid),public.comparto_mascota_con(uuid) to anon;
-- y, con la web anterior publicada, borrar las tres funciones nuevas.
