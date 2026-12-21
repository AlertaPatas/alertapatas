// correo-cadena.ts: emails y notificaciones del AVISO EN CADENA (SQL 19).
//   · alertaContacto: a cada contacto de confianza cuando le toca (o a todos si nadie ha respondido).
//     Lleva su enlace personal alerta.html?c=TOKEN para responder «Me encargo yo» o «No puedo»,
//     sin necesidad de tener cuenta.
//   · cierre: cuando alguien se encarga o el dueño pulsa «Estoy bien».
// No envía nada: solo prepara textos. Está aparte de correo.ts para no mezclar.

import { COLOR, WEB, caja, emailHtml, enlace, fila, limpio } from "./plantilla.ts";

export type AvisoCadena = {
  id: string; mensaje: string | null; lugar: string | null; telefono: string | null;
  latitud: number | null; longitud: number | null; creado_en: string;
};

function hora(fecha: string): string {
  return new Date(fecha).toLocaleString("es-ES", {
    timeZone: "Europe/Madrid", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

function filasDelAviso(aviso: AvisoCadena): string[] {
  const filas: string[] = [];
  if (aviso.mensaje) filas.push(fila("💬", "Qué ha pasado", limpio(aviso.mensaje).replace(/\n/g, "<br>")));
  if (aviso.lugar) filas.push(fila("📍", "Dónde está", limpio(aviso.lugar)));
  if (aviso.telefono) {
    const tel = aviso.telefono.replace(/[^\d+]/g, "");
    filas.push(fila("📞", "Teléfono de quien avisa", enlace("tel:" + tel, limpio(aviso.telefono))));
  }
  if (aviso.latitud != null && aviso.longitud != null) {
    const mapa = "https://www.google.com/maps/search/?api=1&query=" + aviso.latitud + "," + aviso.longitud;
    filas.push(fila("🗺️", "Ubicación", enlace(mapa, "Ver en el mapa ↗")));
  }
  filas.push(fila("🕒", "Cuándo", hora(aviso.creado_en)));
  return filas;
}

// sinRespuesta = true cuando ya se avisó a todos uno a uno y nadie ha respondido
export function alertaContacto(aviso: AvisoCadena, dueno: string, token: string, espera: number, sinRespuesta: boolean) {
  const url = WEB + "/alerta.html?c=" + token;
  const asunto = sinRespuesta
    ? "🚨 Nadie ha respondido todavía: " + dueno + " necesita ayuda con sus mascotas"
    : "🚨 Alerta urgente: " + dueno + " necesita tu ayuda";
  const titulo = sinRespuesta ? "Nadie ha respondido todavía" : dueno + " necesita tu ayuda";
  const intro = sinRespuesta
    ? "Hemos avisado a todos los contactos de confianza de " + dueno + " y nadie ha dicho todavía que se encarga de sus mascotas. Si puedes, pulsa el botón."
    : "Alguien ha usado la tarjeta de emergencia de " + dueno + " para avisar de que le ha pasado algo. " +
      "Te ha elegido para cuidar de sus mascotas. Dinos si puedes encargarte.";
  const html = emailHtml({
    preencabezado: intro,
    pegatina: "🚨 Alerta urgente",
    colorPegatina: COLOR.alerta,
    titulo,
    intro,
    cuerpo: caja(filasDelAviso(aviso)),
    boton: { texto: "Responder y ver sus cuidados", url },
    nota: (sinRespuesta ? "" : "Si no puedes, pulsa «No puedo» y avisaremos enseguida a otra persona. Si no respondes en " +
      espera + " minutos, también. ") +
      "Si alguien está en peligro, llama al <strong class=\"fuerte\" style=\"color:#14213d;\">112</strong>.",
    pie: "Recibes este email porque eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas.",
  });
  const texto = [titulo, "", intro, "",
    ...(aviso.mensaje ? ["Qué ha pasado: " + aviso.mensaje] : []),
    ...(aviso.lugar ? ["Dónde está: " + aviso.lugar] : []),
    ...(aviso.telefono ? ["Teléfono de quien avisa: " + aviso.telefono] : []),
    "Cuándo: " + hora(aviso.creado_en), "", "Responder y ver sus cuidados: " + url].join("\n");
  const notificacion = {
    titulo: (sinRespuesta ? "🚨 Nadie ha respondido: " : "🚨 ") + dueno + " necesita tu ayuda",
    cuerpo: "Toca para decir si puedes encargarte de sus mascotas.",
    url: "/alerta.html?c=" + token,
    etiqueta: "aviso-" + aviso.id,
  };
  return { asunto: asunto.slice(0, 200), html, texto, notificacion };
}

// evento: 'me_encargo' (quien = nombre del contacto) o 'estoy_bien' (lo ha pulsado el dueño)
export function cierre(evento: "me_encargo" | "estoy_bien", avisoId: string, dueno: string, quien: string | null, paraPropietario: boolean) {
  let asunto: string, titulo: string, intro: string;
  if (evento === "estoy_bien") {
    asunto = "💚 " + dueno + " está bien";
    titulo = dueno + " está bien";
    intro = dueno + " nos ha confirmado que está bien. Ya no hace falta que hagas nada. ¡Gracias por estar ahí!";
  } else if (paraPropietario) {
    asunto = "💚 " + quien + " se encarga de tus mascotas";
    titulo = quien + " se encarga de tus mascotas";
    intro = quien + " ha respondido a la alerta de tu tarjeta de emergencia y se encarga de tus mascotas. Cuando puedas, pulsa «Estoy bien» en tu cuenta.";
  } else {
    asunto = "💚 " + quien + " se encarga de las mascotas de " + dueno;
    titulo = quien + " se encarga";
    intro = quien + " se encarga de las mascotas de " + dueno + ". Ya no hace falta que hagas nada. ¡Gracias por estar ahí!";
  }
  const url = WEB + "/mi-cuenta.html#bloque-avisos";
  const html = emailHtml({
    preencabezado: intro,
    pegatina: "💚 Todo en orden",
    colorPegatina: COLOR.verde,
    titulo,
    intro,
    boton: paraPropietario ? { texto: "Ver la alerta", url } : undefined,
    pie: paraPropietario
      ? "Recibes este email porque tienes una cuenta en AlertaPatas."
      : "Recibes este email porque eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas.",
  });
  const texto = [titulo, "", intro].join("\n");
  const notificacion = { titulo: asunto, cuerpo: intro, url: "/mi-cuenta.html#bloque-avisos", etiqueta: "aviso-" + avisoId };
  return { asunto: asunto.slice(0, 200), html, texto, notificacion };
}
