-- =====================================================================
-- 14 · Quitar el perfil de miembro de la Comunidad (17-dic, decidido por Jon)
--
-- La web ya no pide foto, «sobre mí», paseos ni mascotas al miembro (PR 49),
-- así que borramos esas columnas para dejar la base de datos limpia.
--
-- ⚠️ CUÁNDO PEGARLO: JUSTO DESPUÉS de publicar el PR 49, nunca antes.
--    La web publicada hoy todavía guarda esas columnas: si se borran antes,
--    a los miembros les daría error al pulsar «Guardar» en la Comunidad.
--
-- Las fotos de perfil (archivos «perfil-…jpg» en Storage → fotos-mascotas)
-- se borran a mano desde el panel de Supabase (no se pueden borrar con SQL).
-- =====================================================================

alter table public.comunidad_miembros
  drop column if exists foto,
  drop column if exists sobre_mi,
  drop column if exists paseo_cuando,
  drop column if exists paseo_donde,
  drop column if exists sus_mascotas;
