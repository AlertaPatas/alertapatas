// correo.ts: prepara el email de un aviso (asunto + HTML). No envía nada.
// Está aparte de index.ts para poder probarlo sin conexión.

export type Aviso = {
  tipo: "encontrada" | "accidente" | "escaneo" | "casa" | "perdida" | "en_casa" | "busqueda_quitada" | "objeto_encontrado" | "traspaso_mascota";
  mensaje: string | null;
  lugar: string | null;
  telefono: string | null;
  latitud: number | null;
  longitud: number | null;
  creado_en: string;
  pieza?: string | null; pieza_nombre?: string | null;   // tarjeta o llavero comprado que se ha escaneado (SQL 96)
  casa?: string | null;          // nombre de la casa del cartel, solo si tiene más de una (SQL 81)
};
// Quién lleva la búsqueda. soy_yo = este mensaje es para esa persona; cerrada = la ha finalizado ella.
export type Busca = { nombre: string | null; telefono: string | null; soy_yo: boolean; cerrada: boolean };
export type Datos = {
  aviso: Aviso;
  mascota: string | null;        // nombre de la mascota (avisos de placa)
  propietario: string | null;    // nombre del propietario
  paraPropietario: boolean;      // true = el email es para el dueño; false = contacto de confianza
  codigoPlaca?: string | null;   // para el enlace a su ficha de búsqueda (alerta «perdida»)
  busca?: Busca | null;          // solo si la búsqueda la empezó un contacto que la cuidaba (SQL 91)
};

import { COLOR, WEB, caja, emailHtml, enlace, fila, limpio } from "./plantilla.ts";

function hora(fecha: string): string {
  return new Date(fecha).toLocaleString("es-ES", {
    timeZone: "Europe/Madrid", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

// «tu llavero «Mochila»», o la tarjeta de emergencia si es una copia impresa
export const piezaEscaneada = (a: { pieza?: string | null; pieza_nombre?: string | null }) =>
  (a.pieza === "llavero" ? "tu llavero" : a.pieza ? "tu tarjeta" : "tu tarjeta de emergencia") + (a.pieza_nombre ? " «" + a.pieza_nombre + "»" : "");

export function prepararCorreo({ aviso, mascota, propietario, paraPropietario, codigoPlaca, busca }: Datos) {
  if (aviso.tipo === "objeto_encontrado") {
    if (!paraPropietario) throw new Error("Un objeto encontrado es privado del propietario");
    const titulo = "Han encontrado un objeto tuyo";
    const intro = "Alguien ha escaneado tu tarjeta o llavero y ha dejado sus datos para devolvértelo. No se ha activado tu plan de emergencia.";
    const url = WEB + "/mi-cuenta.html#bloque-avisos";
    return {
      asunto: titulo,
      html: emailHtml({
        preencabezado: intro, pegatina: "Objeto encontrado", colorPegatina: COLOR.naranja,
        titulo, intro, cuerpo: "", boton: { texto: "Consultar el aviso", url },
        pie: "Recibes este email porque tienes una cuenta en AlertaPatas.",
      }),
      texto: titulo + "\n\n" + intro + "\n\nConsulta los datos en tu cuenta: " + url,
    };
  }

  const nombre = mascota || "tu mascota";
  const dueno = propietario || "la persona que te eligió";
  const quienBusca = busca ? busca.nombre || "Su contacto de confianza" : null;
  let asunto: string, titulo: string, intro: string;

  if (aviso.tipo === "traspaso_mascota") {
    const titulo = "Ha cambiado la titularidad de " + nombre;
    const intro = "La ficha se conserva. Revisa sus contactos de confianza y decide qué teléfono quieres mostrar en su placa.";
    const url = WEB + "/mi-cuenta.html#bloque-avisos";
    return {
      asunto: titulo.slice(0,200),
      html: emailHtml({
        preencabezado: intro, pegatina: "Tu plan de emergencia", colorPegatina: COLOR.naranja,
        titulo, intro, cuerpo: "", boton: { texto: "Revisar tu plan", url },
        pie: "Recibes este email porque compartes una ficha en AlertaPatas.",
      }),
      texto: titulo + "\n\n" + intro + "\n\n" + url,
    };
  }

  if (aviso.tipo === "accidente") {
    const pieza = piezaEscaneada(aviso);
    asunto = paraPropietario
      ? "🚨 Se ha usado " + pieza
      : "🚨 Alerta urgente: " + dueno + " necesita tu ayuda";
    titulo = paraPropietario ? "Alguien ha usado " + pieza : dueno + " necesita tu ayuda";
    intro = paraPropietario
      ? "Alguien ha escaneado " + pieza + " y estamos avisando a tus contactos de confianza. Si ha sido un error o ya estás bien, entra y pulsa «Estoy bien, yo me ocupo»: les avisaremos de que no hace falta que hagan nada."
      : "Alguien ha escaneado la tarjeta de emergencia de " + dueno +
        " para avisar de que le ha pasado algo. Sus mascotas pueden necesitar que alguien las cuide.";
  } else if (aviso.tipo === "perdida") {
    asunto = "🚨 " + nombre + " se ha perdido";
    titulo = nombre + " se ha perdido";
    intro = quienBusca ? quienBusca + ", que cuida de " + nombre + ", ha empezado su búsqueda y la lleva directamente. " + (paraPropietario
        ? "Te avisaremos de cualquier novedad. No hace falta que hagas nada, pero puedes entrar cuando quieras para ver cómo va o finalizarla."
        : "Te avisamos porque también eres su contacto de confianza: si ves a " + nombre + " o sabes algo, díselo.")
      : paraPropietario
      ? "Ha empezado la búsqueda de " + nombre + ". Sus contactos de confianza ya lo saben."
      : dueno + " está buscando a " + nombre + ". Te avisamos porque eres su contacto de confianza: si ves a " + nombre + " o sabes algo, avisa a su familia.";
  } else if (aviso.tipo === "en_casa") {
    asunto = nombre + " ya está en casa";
    titulo = "¡" + nombre + " ya está en casa!";
    intro = busca?.cerrada ? quienBusca + " ha finalizado la búsqueda: " + nombre + " ya está a salvo." + (paraPropietario ? "" : " Ya no hace falta que sigas buscando. Gracias por estar ahí.")
      : paraPropietario
      ? "Ha finalizado la búsqueda de " + nombre + " porque ya ha vuelto a casa. Sus contactos de confianza ya lo saben."
      : nombre + " ha vuelto a casa con " + dueno + ". Ya no hace falta que sigas buscando. Gracias por estar ahí.";
  } else if (aviso.tipo === "busqueda_quitada") {
    asunto = "Ya no se busca a " + nombre;
    titulo = "Ya no se busca a " + nombre;
    intro = busca?.cerrada ? quienBusca + " ha finalizado la búsqueda de " + nombre + "." + (paraPropietario ? "" : " Ya no hace falta que sigas buscando. Gracias por estar ahí.")
      : paraPropietario
      ? "Ha finalizado la búsqueda de " + nombre + ". Sus contactos de confianza ya lo saben."
      : dueno + " ha finalizado la búsqueda de " + nombre + ". Ya no hace falta que sigas buscando. Gracias por estar ahí.";
  } else if (aviso.tipo === "casa") {
    const cual = aviso.casa ? " («" + aviso.casa + "»)" : "";
    titulo = paraPropietario
      ? "Alguien ha escaneado el cartel de " + (aviso.casa ? "«" + aviso.casa + "»" : "tu casa")
      : "Puede haber una emergencia en casa de " + dueno + cual;
    asunto = "🚨 " + (paraPropietario ? titulo : "Alerta urgente: puede haber una emergencia en casa de " + dueno + cual);
    intro = paraPropietario
      ? "Alguien ha escaneado el cartel de emergencia de tu casa y ha dejado un aviso. Tus contactos de confianza también tienen la alerta."
      : "Alguien ha escaneado el cartel de emergencia de la casa de " + dueno + " para avisar de que puede haber una emergencia en su casa. Sus mascotas pueden necesitar ayuda.";
  } else {
    asunto = paraPropietario
      ? "¡Alguien ha encontrado a " + nombre + "!"
      : "Han encontrado a " + nombre + ", la mascota de " + dueno;
    titulo = "¡Alguien ha encontrado a " + nombre + "!";
    if (busca?.soy_yo) asunto = titulo;
    intro = busca?.soy_yo
      ? "Llevas su búsqueda: contacta cuanto antes con quien ha dejado este aviso. " + dueno + " tiene una copia, pero no contamos con que pueda responder."
      : paraPropietario && busca
      ? "Una persona ha encontrado a " + nombre + ". " + quienBusca + " lleva la búsqueda y ha recibido este mismo aviso, así que no hace falta que hagas nada si no puedes."
      : paraPropietario
      ? "Una persona ha encontrado a " + nombre + " y te ha dejado este aviso."
      : "Una persona ha encontrado a " + nombre + " y ha dejado este aviso para su familia.";
  }

  const filas: string[] = [];
  if (aviso.casa) filas.push(fila("ubicacion", "Qué casa", limpio(aviso.casa)));
  if (aviso.mensaje) filas.push(fila("mensaje", "Mensaje", limpio(aviso.mensaje).replace(/\n/g, "<br>")));
  if (aviso.lugar) filas.push(fila("ubicacion", "Dónde", limpio(aviso.lugar)));
  if (aviso.telefono) {
    const tel = aviso.telefono.replace(/[^\d+]/g, "");
    filas.push(fila("telefono", "Teléfono de contacto", enlace("tel:" + tel, limpio(aviso.telefono))));
    const wa = numeroWhatsApp(aviso.telefono);
    if (wa) filas.push(fila("whatsapp", "WhatsApp", enlace("https://wa.me/" + wa, "Escribir por WhatsApp ↗")));
  }
  if (aviso.tipo === "perdida" && busca?.telefono)
    filas.push(fila("telefono", "Teléfono de " + limpio(quienBusca!), enlace("tel:" + busca.telefono.replace(/[^\d+]/g, ""), limpio(busca.telefono))));
  if (aviso.latitud != null && aviso.longitud != null) {
    const mapa = "https://www.google.com/maps/search/?api=1&query=" + aviso.latitud + "," + aviso.longitud;
    filas.push(fila("mapa", "Ubicación", enlace(mapa, "Ver en el mapa ↗")));
  }
  filas.push(fila("reloj", "Cuándo", hora(aviso.creado_en)));

  const urgente = aviso.tipo === "accidente" || aviso.tipo === "casa";
  const perdida = aviso.tipo === "perdida";
  const emergenciaPropia = aviso.tipo === "accidente" && paraPropietario;
  const finBusqueda = aviso.tipo === "en_casa" || aviso.tipo === "busqueda_quitada";
  const urlBoton = perdida && codigoPlaca ? WEB + "/p/" + codigoPlaca + "?desde=correo"
    : emergenciaPropia ? WEB + "/mi-cuenta.html#alerta-activa" : WEB + "/mi-cuenta.html#bloque-avisos";
  const html = emailHtml({
    preencabezado: intro,
    pegatina: urgente ? "Alerta urgente" : perdida ? "Se ha perdido"
      : aviso.tipo === "busqueda_quitada" ? "Búsqueda finalizada" : "Buenas noticias",
    colorPegatina: urgente || perdida ? COLOR.alerta : finBusqueda && aviso.tipo !== "en_casa" ? COLOR.gris : COLOR.verde,
    titulo,
    intro,
    cuerpo: caja(filas),
    boton: perdida ? { texto: "Ver su ficha de búsqueda", url: urlBoton }
      : emergenciaPropia ? { texto: "Ver la alerta o decir que estoy bien", url: urlBoton }
      : { texto: "Ver la alerta en AlertaPatas", url: urlBoton },
    nota: urgente ? "Si alguien está en peligro, llama al <strong class=\"fuerte\" style=\"color:#14213d;\">112</strong>." : undefined,
    pie: "Recibes este email porque " + (paraPropietario
      ? "tienes una cuenta en AlertaPatas"
      : "eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas") + ".",
  });

  const texto = [titulo, "", intro, "",
    ...(aviso.casa ? ["Qué casa: " + aviso.casa] : []),
    ...(aviso.mensaje ? ["Mensaje: " + aviso.mensaje] : []),
    ...(aviso.lugar ? ["Dónde: " + aviso.lugar] : []),
    ...(aviso.telefono ? ["Teléfono: " + aviso.telefono] : []),
    ...(aviso.tipo === "perdida" && busca?.telefono ? ["Teléfono de " + quienBusca + ": " + busca.telefono] : []),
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
