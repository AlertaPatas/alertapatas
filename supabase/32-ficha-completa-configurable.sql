-- 32 · Qué datos hacen falta para dar por completa la ficha de una mascota (panel de administración)
--
-- Antes estaba fijo en la web (js/plan.js): foto de perfil, al menos un cuidado y el veterinario.
-- Ahora cada dato es un interruptor en el panel (grupo «Ficha completa»): 1 = hace falta, 0 = no.
-- Ningún dato es obligatorio para GUARDAR la ficha: esto solo decide cuándo el paso
-- «Completa su ficha» de «Tu plan» cuenta como hecho, y qué se marca como «Necesario».
-- Los ajustes de 0 a 1 se ven en el panel como interruptores (Sí / No).
--
-- Se puede ejecutar varias veces sin problema. No cambia nada de lo que ya se ve en la web
-- hasta publicar (los valores iniciales son los de ahora).

begin;

insert into public.ajustes (clave, valor, minimo, maximo, nombre, explicacion, grupo, orden) values
  ('ficha_pide_foto', 1, 0, 1, 'Foto de perfil', 'Para reconocerla en la placa, el cartel de búsqueda y las alertas.', 'Ficha completa', 1),
  ('ficha_pide_cuidados', 1, 0, 1, 'Al menos un cuidado', 'Comida, medicación o cuidados: con uno basta.', 'Ficha completa', 2),
  ('ficha_pide_veterinario', 1, 0, 1, 'Veterinario', 'El nombre del veterinario o la clínica.', 'Ficha completa', 3),
  ('ficha_pide_telefono_veterinario', 0, 0, 1, 'Teléfono del veterinario', '', 'Ficha completa', 4),
  ('ficha_pide_alergias', 0, 0, 1, 'Alergias', 'Si se pide, quien no tenga ninguna tendrá que escribir «Ninguna».', 'Ficha completa', 5),
  ('ficha_pide_senas', 0, 0, 1, 'Señas', 'Rasgos para reconocerla: manchas, cicatrices, collar…', 'Ficha completa', 6),
  ('ficha_pide_raza', 0, 0, 1, 'Raza', '', 'Ficha completa', 7),
  ('ficha_pide_sexo', 0, 0, 1, 'Sexo', '', 'Ficha completa', 8),
  ('ficha_pide_nacimiento', 0, 0, 1, 'Fecha de nacimiento', '', 'Ficha completa', 9)
on conflict (clave) do nothing;

-- Textos al día (vocabulario actual y sin «1 = sí, 0 = no», que ahora es un interruptor)
update public.ajustes set explicacion = 'Cuántas fotos puede tener cada mascota (la foto de perfil y las imágenes adicionales). Si lo bajas, quien ya tenga más las conserva.'
where clave = 'mascota_fotos_max';
update public.ajustes set explicacion = 'Si no, solo les llegan al móvil (que no cuesta nada).'
where clave = 'plan_alertas_por_email';

commit;
