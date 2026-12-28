// correo-confianza.ts: email para el dueño cuando un contacto de confianza
// deja de cuidar de una de sus mascotas, o dice que no a la invitación (alerta "confianza_baja", SQL 11 y 84).
// Está aparte de correo.ts para no mezclarlo con los avisos de placa y tarjeta.

import { COLOR, WEB, emailHtml } from "./plantilla.ts";

// persona: nombre del contacto de confianza (va en aviso.mensaje) · mascota: nombre de la mascota
export function prepararCorreoConfianza(persona: string | null, mascota: string | null) {
  const quien = persona || "Uno de tus contactos de confianza";
  const nombre = mascota || "una de tus mascotas";
  const asunto = quien + " no puede cuidar de " + nombre;
  const titulo = nombre + " necesita otro contacto de confianza";
  const intro = quien + " nos ha dicho que no puede ser contacto de confianza de " + nombre +
    ". Para que " + nombre +
    " siga en buenas manos si algún día te pasa algo, elige a otra persona en su ficha.";

  const html = emailHtml({
    preencabezado: "Elige a otra persona para que " + nombre + " siga en buenas manos.",
    pegatina: "Contactos de confianza",
    colorPegatina: COLOR.lila,
    titulo,
    intro,
    boton: { texto: "Elegir a otra persona", url: WEB + "/mi-cuenta.html#bloque-avisos" },
    pie: "Recibes este email porque tienes una cuenta en AlertaPatas.",
  });

  const texto = [titulo, "", intro, "", "Elegir a otra persona: " + WEB + "/mi-cuenta.html#bloque-avisos"].join("\n");
  return { asunto: asunto.slice(0, 200), html, texto };
}
