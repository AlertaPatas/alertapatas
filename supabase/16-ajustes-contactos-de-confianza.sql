-- =====================================================================
-- 16-ajustes-contactos-de-confianza.sql
-- Cambia el texto de un ajuste del panel: «Personas de confianza» pasa a
-- «Contactos de confianza», como en el resto de la web. Solo cambia
-- textos; no toca ningún número. Se puede pegar más de una vez.
-- =====================================================================
update public.ajustes
   set nombre = 'Contactos de confianza',
       explicacion = 'Cuántos contactos de confianza puede tener cada cuenta.'
 where clave = 'plan_confianza_max';

-- Y «Personas avisadas» → «Miembros avisados», como se llama en la Comunidad
update public.ajustes
   set nombre = 'Miembros avisados por búsqueda'
 where clave = 'comunidad_personas_por_busqueda';
