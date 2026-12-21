// correo.ts: prepara el email de un aviso (asunto + HTML). No envía nada.
// Está aparte de index.ts para poder probarlo sin conexión.

export type Aviso = {
  tipo: "encontrada" | "accidente" | "escaneo" | "casa" | "perdida";
  mensaje: string | null;
  lugar: string | null;
  telefono: string | null;
  latitud: number | null;
  longitud: number | null;
  creado_en: string;
};
export type Datos = {
  aviso: Aviso;
  mascota: string | null;        // nombre de la mascota (avisos de placa)
  propietario: string | null;    // nombre del propietario
  paraPropietario: boolean;      // true = el email es para el dueño; false = contacto de confianza
  codigoPlaca?: string | null;   // para el enlace a su ficha de búsqueda (alerta «perdida»)
};

import { COLOR, WEB, caja, emailHtml, enlace, fila, limpio } from "./plantilla.ts";

function hora(fecha: string): string {
  return new Date(fecha).toLocaleString("es-ES", {
    timeZone: "Europe/Madrid", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

export function prepararCorreo({ aviso, mascota, propietario, paraPropietario, codigoPlaca }: Datos) {
  const nombre = mascota || "tu mascota";
  const dueno = propietario || "la persona que te eligió";
  let asunto: string, titulo: string, intro: string;

  if (aviso.tipo === "accidente") {
    asunto = paraPropietario
      ? "🚨 Se ha usado tu tarjeta de AlertaPatas"
      : "🚨 Alerta urgente: " + dueno + " necesita tu ayuda";
    titulo = paraPropietario ? "Alguien ha usado tu tarjeta" : dueno + " necesita tu ayuda";
    intro = paraPropietario
      ? "Alguien ha escaneado tu tarjeta de AlertaPatas y ha avisado a tus contactos de confianza."
      : "Alguien ha escaneado la tarjeta de AlertaPatas de " + dueno +
        " para avisar de que le ha pasado algo. Sus mascotas pueden necesitar que alguien las cuide.";
  } else if (aviso.tipo === "perdida") {
    asunto = "🔎 " + nombre + " se ha perdido";
    titulo = nombre + " se ha perdido";
    intro = paraPropietario
      ? "Se ha activado el modo búsqueda de " + nombre + ". Sus contactos de confianza ya lo saben."
      : dueno + " está buscando a " + nombre + ". Te avisamos porque eres su contacto de confianza: si ves a " + nombre + " o sabes algo, avisa a su familia.";
  } else if (aviso.tipo === "casa") {
    asunto = paraPropietario
      ? "🚨 Alguien ha escaneado la placa de tu puerta"
      : "🚨 Alerta urgente: puede haber una emergencia en casa de " + dueno;
    titulo = paraPropietario ? "Alguien ha escaneado la placa de tu puerta" : "Puede haber una emergencia en casa de " + dueno;
    intro = paraPropietario
      ? "Alguien ha escaneado la placa para puerta de tu casa y ha avisado a tu familia. Tus contactos de confianza también tienen la alerta."
      : "Alguien ha escaneado la placa para puerta de " + dueno + " para avisar de que puede haber una emergencia en su casa. Sus mascotas pueden necesitar ayuda.";
  } else {
    asunto = paraPropietario
      ? "🐾 ¡Alguien ha encontrado a " + nombre + "!"
      : "🐾 Han encontrado a " + nombre + ", la mascota de " + dueno;
    titulo = "¡Alguien ha encontrado a " + nombre + "!";
    intro = paraPropietario
      ? "Una persona ha escaneado la placa de " + nombre + " y te ha dejado este mensaje."
      : "Una persona ha escaneado la placa de " + nombre + " y ha dejado este mensaje para su familia.";
  }

  const filas: string[] = [];
  if (aviso.mensaje) filas.push(fila("💬", "Mensaje", limpio(aviso.mensaje).replace(/\n/g, "<br>")));
  if (aviso.lugar) filas.push(fila("📍", "Dónde", limpio(aviso.lugar)));
  if (aviso.telefono) {
    const tel = aviso.telefono.replace(/[^\d+]/g, "");
    filas.push(fila("📞", "Teléfono de contacto", enlace("tel:" + tel, limpio(aviso.telefono))));
    const wa = numeroWhatsApp(aviso.telefono);
    if (wa) filas.push(fila("💬", "WhatsApp", enlace("https://wa.me/" + wa, "Escribir por WhatsApp ↗")));
  }
  if (aviso.latitud != null && aviso.longitud != null) {
    const mapa = "https://www.google.com/maps/search/?api=1&query=" + aviso.latitud + "," + aviso.longitud;
    filas.push(fila("🗺️", "Ubicación", enlace(mapa, "Ver en el mapa ↗")));
  }
  filas.push(fila("🕒", "Cuándo", hora(aviso.creado_en)));

  const urgente = aviso.tipo === "accidente" || aviso.tipo === "casa";
  const perdida = aviso.tipo === "perdida";
  const urlBoton = perdida && codigoPlaca ? WEB + "/p/" + codigoPlaca + "?desde=correo" : WEB + "/mi-cuenta.html#bloque-avisos";
  const html = emailHtml({
    preencabezado: intro,
    pegatina: urgente ? "🚨 Alerta urgente" : perdida ? "🔎 Modo búsqueda" : "🐾 ¡Buenas noticias!",
    colorPegatina: urgente || perdida ? COLOR.alerta : COLOR.verde,
    titulo,
    intro,
    cuerpo: caja(filas),
    boton: perdida ? { texto: "Ver su ficha de búsqueda", url: urlBoton } : { texto: "Ver la alerta en AlertaPatas", url: urlBoton },
    nota: urgente ? "Si alguien está en peligro, llama al <strong class=\"fuerte\" style=\"color:#161616;\">112</strong>." : undefined,
    pie: "Recibes este email porque " + (paraPropietario
      ? "tienes una cuenta en AlertaPatas"
      : "eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas") + ".",
  });

  const texto = [titulo, "", intro, "",
    ...(aviso.mensaje ? ["Mensaje: " + aviso.mensaje] : []),
    ...(aviso.lugar ? ["Dónde: " + aviso.lugar] : []),
    ...(aviso.telefono ? ["Teléfono: " + aviso.telefono] : []),
    "Cuándo: " + hora(aviso.creado_en), "", (perdida ? "Su ficha de búsqueda: " : "Ver la alerta: ") + urlBoton].join("\n");

  return { asunto: asunto.slice(0, 200), html, texto };
}

// Igual que telefonoParaWhatsApp de la web (js/conexion.js): números españoles sin prefijo → 34
function numeroWhatsApp(telefono: string): string {
  let n = telefono.trim().replace(/^00/, "+");
  const internacional = n.startsWith("+");
  n = n.replace(/\D/g, "");
  if (!internacional && n.length === 9) n = "34" + n;
  return n.length >= 10 && n.length <= 15 ? n : "";
}
