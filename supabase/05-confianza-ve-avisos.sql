-- =====================================================================
--  AlertaPatas · Las personas de confianza ven los avisos de las mascotas
--  Cópialo entero en Supabase → SQL Editor → Run. Se puede ejecutar
--  varias veces sin problema.
--
--  Antes: tus personas de confianza solo veían los avisos de "accidente".
--  Ahora: también ven los de "la han encontrado" y "han escaneado su placa",
--  para poder ayudarte a buscarla si se pierde (con el mapa del sitio).
--  Siguen SIN poder marcarlos como leídos ni borrarlos: eso solo lo hace el dueño.
-- =====================================================================

drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos"
  on public.avisos for select to authenticated
  using (propietario_id = (select auth.uid())
         or public.es_de_confianza(propietario_id::text));
