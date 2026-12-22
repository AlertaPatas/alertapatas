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
  es_prueba?: boolean;   // «Probar tu plan» (SQL 30)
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
  if (aviso.es_prueba) return pruebaContacto(aviso, dueno, token, espera, sinRespuesta);
  const url = WEB + "/alerta.html?c=" + token;
  const asunto = sinRespuesta
    ? "🚨 Quedan mascotas pendientes de ayuda: " + dueno + " necesita ayuda con sus mascotas"
    : "🚨 Alerta urgente: " + dueno + " necesita tu ayuda";
  const titulo = sinRespuesta ? "Quedan mascotas pendientes de ayuda" : dueno + " necesita tu ayuda";
  const intro = sinRespuesta
    ? "Todavía quedan mascotas de " + dueno + " sin una respuesta afirmativa. Abre tu enlace para comprobar si puedes ayudar."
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
    titulo: (sinRespuesta ? "🚨 Quedan mascotas pendientes: " : "🚨 ") + dueno + " necesita tu ayuda",
    cuerpo: "Toca para decir si puedes encargarte de sus mascotas.",
    url: "/alerta.html?c=" + token,
    etiqueta: "aviso-" + aviso.id,
  };
  return { asunto: asunto.slice(0, 200), html, texto, notificacion };
}

// «Probar tu plan»: el mismo aviso, pero que se vea a la primera que es una prueba
function pruebaContacto(aviso: AvisoCadena, dueno: string, token: string, espera: number, sinRespuesta: boolean) {
  const url = WEB + "/alerta.html?c=" + token;
  const asunto = (sinRespuesta ? "PRUEBA · Quedan mascotas pendientes en la prueba de " : "PRUEBA · ") +
    (sinRespuesta ? dueno : dueno + " está probando su plan de emergencia");
  const titulo = sinRespuesta ? "Quedan mascotas pendientes en la prueba" : dueno + " está probando su plan de emergencia";
  const intro = "Esto es una prueba: no ha pasado nada. " + dueno +
    " quiere comprobar que, si algún día le pasa algo, te llega el aviso y sabes qué hacer. " +
    "Responde como lo harías de verdad: así sabrá si puede contar contigo.";
  const html = emailHtml({
    preencabezado: intro,
    pegatina: "Prueba · No ha pasado nada",
    colorPegatina: COLOR.amarillo,
    titulo,
    intro,
    boton: { texto: "Responder a la prueba", url },
    nota: sinRespuesta ? undefined
      : "En una emergencia de verdad, si no respondes en " + espera + " minutos avisamos a otra persona. En la prueba también, para comprobar que funciona.",
    pie: "Recibes este email porque eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas.",
  });
  const texto = [titulo, "", intro, "", "Responder a la prueba: " + url].join("\n");
  const notificacion = {
    titulo: "Prueba: " + dueno + " está probando su plan",
    cuerpo: "No ha pasado nada. Toca para responder como lo harías de verdad.",
    url: "/alerta.html?c=" + token,
    etiqueta: "aviso-" + aviso.id,
  };
  return { asunto: asunto.slice(0, 200), html, texto, notificacion };
}

// evento: 'me_encargo' (quien = nombre del contacto) o 'estoy_bien' (lo ha pulsado el dueño)
// seEncargaba = true para el contacto que dijo «Me encargo yo» (recibe el «Estoy bien» con su propio texto)
export function cierre(evento: "me_encargo" | "estoy_bien", avisoId: string, dueno: string, quien: string | null,
  paraPropietario: boolean, seEncargaba = false, esPrueba = false) {
  let asunto: string, titulo: string, intro: string;
  if (esPrueba) {
    asunto = evento === "estoy_bien" ? "PRUEBA · " + dueno + " ha terminado la prueba de su plan" : "PRUEBA · " + "Todas las mascotas tienen ayuda aceptada en la prueba";
    titulo = evento === "estoy_bien" ? "Prueba terminada" : "Todas las mascotas tienen ayuda aceptada";
    intro = evento === "estoy_bien"
      ? dueno + " ha terminado la prueba de su plan de emergencia. No hace falta que hagas nada. ¡Gracias por estar ahí!"
      : "Se han registrado respuestas afirmativas para todas las mascotas de " + dueno + ". Era una prueba: no hace falta que hagas nada.";
    const html = emailHtml({
      preencabezado: intro, pegatina: "Prueba · No ha pasado nada", colorPegatina: COLOR.amarillo, titulo, intro,
      pie: "Recibes este email porque eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas.",
    });
    const notificacion = { titulo: "Prueba: " + titulo, cuerpo: intro, url: "/", etiqueta: "aviso-" + avisoId };
    return { asunto: asunto.slice(0, 200), html, texto: [titulo, "", intro].join("\n"), notificacion };
  }
  if (evento === "estoy_bien") {
    asunto = "💚 " + dueno + " está bien";
    titulo = dueno + " está bien";
    intro = seEncargaba
      ? dueno + " nos ha confirmado que está bien y la emergencia ha terminado. Poneos de acuerdo para que sus mascotas vuelvan a casa. ¡Gracias por encargarte!"
      : dueno + " nos ha confirmado que está bien. Ya no hace falta que hagas nada. ¡Gracias por estar ahí!";
  } else if (paraPropietario) {
    asunto = "Respuestas registradas para todas tus mascotas";
    titulo = "Todas tus mascotas tienen ayuda aceptada";
    intro = "Se han registrado respuestas afirmativas de " + quien + ". Comprueba las asignaciones en tu cuenta. La alerta sigue abierta hasta que la cierres.";
  } else {
    asunto = "Respuestas registradas para las mascotas de " + dueno;
    titulo = "Hay ayuda aceptada para todas las mascotas";
    intro = "Se han registrado respuestas afirmativas para las mascotas de " + dueno + ". No hace falta que aceptes nuevas asignaciones. ¡Gracias por estar ahí!";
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
