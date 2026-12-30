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
  es_prueba?: boolean;   // «Hacer un simulacro» (SQL 30)
};

function hora(fecha: string): string {
  return new Date(fecha).toLocaleString("es-ES", {
    timeZone: "Europe/Madrid", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

function filasDelAviso(aviso: AvisoCadena): string[] {
  const filas: string[] = [];
  if (aviso.mensaje) filas.push(fila("mensaje", "Qué ha pasado", limpio(aviso.mensaje).replace(/\n/g, "<br>")));
  if (aviso.lugar) filas.push(fila("ubicacion", "Dónde está", limpio(aviso.lugar)));
  if (aviso.telefono) {
    const tel = aviso.telefono.replace(/[^\d+]/g, "");
    filas.push(fila("telefono", "Teléfono de quien avisa", enlace("tel:" + tel, limpio(aviso.telefono))));
  }
  if (aviso.latitud != null && aviso.longitud != null) {
    const mapa = "https://www.google.com/maps/search/?api=1&query=" + aviso.latitud + "," + aviso.longitud;
    filas.push(fila("mapa", "Ubicación", enlace(mapa, "Ver en el mapa ↗")));
  }
  filas.push(fila("reloj", "Cuándo", hora(aviso.creado_en)));
  return filas;
}

export const lista = (nombres: string[]) =>
  nombres.length > 1 ? nombres.slice(0, -1).join(", ") + " y " + nombres.at(-1) : nombres[0];

// solas = mascotas para las que no hay ningún otro contacto disponible; repregunta = ya respondió,
// pero la situación ha cambiado y nadie cuida ahora de ellas (SQL 68)
type Situacion = { solas: string[]; repregunta: boolean };
const NINGUNA: Situacion = { solas: [], repregunta: false };
const sinNadieMas = (s: Situacion) => s.solas.length
  ? " Ahora mismo no hay ningún otro contacto disponible para " + lista(s.solas) + "." : "";

// sinRespuesta = true cuando ya se avisó a todos uno a uno y nadie ha respondido
export function alertaContacto(aviso: AvisoCadena, dueno: string, token: string, espera: number, sinRespuesta: boolean, situacion = NINGUNA) {
  if (aviso.es_prueba) return pruebaContacto(aviso, dueno, token, espera, sinRespuesta, situacion);
  const otraVez = situacion.repregunta;
  const url = WEB + "/alerta.html?c=" + token;
  const asunto = sinRespuesta || otraVez
    ? "🚨 " + dueno + " sigue necesitando ayuda con sus mascotas"
    : "🚨 Alerta urgente: " + dueno + " necesita tu ayuda";
  const titulo = sinRespuesta || otraVez ? "Todavía falta ayuda para sus mascotas" : dueno + " necesita tu ayuda";
  const intro = (otraVez
    ? "Volvemos a preguntarte porque la situación ha cambiado y hay mascotas de " + dueno + " que ahora no tienen quien las cuide. Dinos si puedes encargarte."
    : sinRespuesta
    ? "Nadie ha confirmado aún que pueda cuidar de todas las mascotas de " + dueno + ". Si puedes ayudar, dínoslo."
    : "Alguien ha usado la tarjeta de emergencia de " + dueno + " para avisar de que le ha pasado algo. " +
      "Te ha elegido para cuidar de sus mascotas. Dinos si puedes encargarte.") + sinNadieMas(situacion);
  const html = emailHtml({
    preencabezado: intro,
    pegatina: "Alerta urgente",
    colorPegatina: COLOR.alerta,
    titulo,
    intro,
    cuerpo: caja(filasDelAviso(aviso)),
    boton: { texto: "Responder y ver sus cuidados", url },
    nota: (sinRespuesta ? "" : otraVez || situacion.solas.length ? "Si no puedes, pulsa «No puedo»: así se verá que hace falta buscar otra ayuda. "
      : "Si no puedes, pulsa «No puedo» y avisaremos enseguida a otra persona. Si no respondes en " + espera + " minutos, también. ") +
      "Si alguien está en peligro, llama al <strong class=\"fuerte\" style=\"color:#14213d;\">112</strong>.",
    pie: "Recibes este email porque eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas.",
  });
  const texto = [titulo, "", intro, "",
    ...(aviso.mensaje ? ["Qué ha pasado: " + aviso.mensaje] : []),
    ...(aviso.lugar ? ["Dónde está: " + aviso.lugar] : []),
    ...(aviso.telefono ? ["Teléfono de quien avisa: " + aviso.telefono] : []),
    "Cuándo: " + hora(aviso.creado_en), "", "Responder y ver sus cuidados: " + url].join("\n");
  const notificacion = {
    titulo: "🚨 " + dueno + (sinRespuesta || otraVez ? " sigue necesitando ayuda" : " necesita tu ayuda"),
    cuerpo: (sinNadieMas(situacion).trim() + " Toca para decir si puedes encargarte de sus mascotas.").trim(),
    url: "/alerta.html?c=" + token,
    etiqueta: "aviso-" + aviso.id,
  };
  return { asunto: asunto.slice(0, 200), html, texto, notificacion };
}

// «Hacer un simulacro»: el mismo aviso, pero que se vea a la primera que es un simulacro
function pruebaContacto(aviso: AvisoCadena, dueno: string, token: string, espera: number, sinRespuesta: boolean, situacion: Situacion) {
  const url = WEB + "/alerta.html?c=" + token;
  const asunto = "SIMULACRO · No ha pasado nada: " + (sinRespuesta ? "falta tu respuesta a " + dueno : dueno + " comprueba su plan de emergencia");
  const titulo = sinRespuesta ? "Falta tu respuesta al simulacro" : dueno + " está haciendo un simulacro de emergencia";
  const intro = "Esto es un simulacro: no ha pasado nada. " + dueno +
    " quiere comprobar que, si algún día le pasa algo, te llega el aviso y sabes qué hacer. " +
    "Responde como lo harías de verdad: así sabrá si puede contar contigo." +
    (situacion.repregunta ? " Volvemos a preguntarte porque en el simulacro hay mascotas que se han quedado sin quien las cuide." : "") + sinNadieMas(situacion);
  const html = emailHtml({
    preencabezado: intro,
    pegatina: "Simulacro · No ha pasado nada",
    colorPegatina: COLOR.amarillo,
    titulo,
    intro,
    boton: { texto: "Responder al simulacro", url },
    nota: sinRespuesta || situacion.repregunta || situacion.solas.length ? undefined
      : "En una emergencia de verdad, si no respondes en " + espera + " minutos avisamos a otra persona. En el simulacro también, para comprobar que funciona.",
    pie: "Recibes este email porque eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas.",
  });
  const texto = [titulo, "", intro, "", "Responder al simulacro: " + url].join("\n");
  const notificacion = {
    titulo: "SIMULACRO · No ha pasado nada",
    cuerpo: (sinRespuesta ? "Falta tu respuesta al simulacro de " + dueno + "." : dueno + " está haciendo un simulacro de emergencia.") + sinNadieMas(situacion) + " Toca para responder como lo harías de verdad.",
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
    asunto = evento === "estoy_bien" ? "SIMULACRO · " + dueno + " ya ha terminado: no tienes que hacer nada" : "SIMULACRO · Las mascotas de " + dueno + " ya tienen ayuda";
    titulo = evento === "estoy_bien" ? "Simulacro terminado" : "Todas las mascotas tienen ayuda";
    intro = evento === "estoy_bien"
      ? dueno + " ha terminado su simulacro de emergencia. No hace falta que hagas nada. ¡Gracias por estar ahí!"
      : "Sus contactos han dicho que podrían cuidar de todas las mascotas de " + dueno + ". Era un simulacro: no hace falta que hagas nada.";
    const html = emailHtml({
      preencabezado: intro, pegatina: "Simulacro · No ha pasado nada", colorPegatina: COLOR.amarillo, titulo, intro,
      pie: "Recibes este email porque eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas.",
    });
    const notificacion = { titulo: evento === "estoy_bien" ? titulo : "SIMULACRO · " + titulo, cuerpo: intro, url: "/", etiqueta: "aviso-" + avisoId };
    return { asunto: asunto.slice(0, 200), html, texto: [titulo, "", intro].join("\n"), notificacion };
  }
  if (evento === "estoy_bien") {
    asunto = dueno + " está bien";
    titulo = dueno + " está bien";
    intro = seEncargaba
      ? dueno + " nos ha confirmado que está bien y la emergencia ha terminado. Poneos de acuerdo para que sus mascotas vuelvan a casa. ¡Gracias por encargarte!"
      : dueno + " nos ha confirmado que está bien. Ya no hace falta que hagas nada. ¡Gracias por estar ahí!";
  } else if (paraPropietario) {
    asunto = "Ya hay quien cuide de tus mascotas";
    titulo = "Ya hay quien cuide de tus mascotas";
    intro = (quien || "Tus contactos") + (quien && !quien.includes(", ") ? " ha dicho que se encarga" : " han dicho que se encargan") + ". En tu cuenta puedes ver quién cuida de cada mascota. La alerta sigue abierta hasta que pulses «Estoy bien, yo me ocupo».";
  } else {
    asunto = "Las mascotas de " + dueno + " ya tienen ayuda";
    titulo = "Las mascotas de " + dueno + " ya tienen ayuda";
    intro = "Otra persona se encarga de ellas. No hace falta que hagas nada. ¡Gracias por estar ahí!";
  }
  const url = WEB + "/mi-cuenta.html#bloque-avisos";
  const html = emailHtml({
    preencabezado: intro,
    pegatina: "Todo en orden",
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

// Alguien ha vuelto a usar la tarjeta mientras la emergencia sigue abierta (SQL 67).
// token = null para la persona de la tarjeta; con token, para un contacto de confianza.
export function informacionNueva(aviso: AvisoCadena, dueno: string, token: string | null) {
  const ruta = token ? "/alerta.html?c=" + token : "/mi-cuenta.html#alerta-activa";
  const titulo = token ? "Hay información nueva sobre " + dueno : "Han vuelto a usar tu tarjeta de emergencia";
  const intro = token
    ? "Alguien ha vuelto a usar la tarjeta de emergencia de " + dueno + ". Puede ser algo nuevo: lee lo que cuenta y comprueba si hace falta ayuda."
    : "La alerta anterior seguía abierta y hemos añadido estos datos. Si estás bien, entra y pulsa «Estoy bien, yo me ocupo».";
  const url = WEB + ruta;
  const boton = token ? "Ver la alerta" : "Ver la alerta o decir que estoy bien";
  return {
    asunto: ("🚨 " + titulo).slice(0, 200),
    html: emailHtml({
      preencabezado: intro, pegatina: "Alerta urgente", colorPegatina: COLOR.alerta, titulo, intro,
      cuerpo: caja(filasDelAviso(aviso)), boton: { texto: boton, url },
      nota: "Si alguien está en peligro, llama al <strong class=\"fuerte\" style=\"color:#14213d;\">112</strong>.",
      pie: token ? "Recibes este email porque eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas."
        : "Recibes este email porque tienes una cuenta en AlertaPatas.",
    }),
    texto: [titulo, "", intro, "",
      ...(aviso.mensaje ? ["Qué ha pasado: " + aviso.mensaje] : []),
      ...(aviso.lugar ? ["Dónde está: " + aviso.lugar] : []),
      ...(aviso.telefono ? ["Teléfono de quien avisa: " + aviso.telefono] : []),
      "Cuándo: " + hora(aviso.creado_en), "", boton + ": " + url].join("\n"),
    notificacion: { titulo: "🚨 " + titulo, cuerpo: "Toca para ver los datos nuevos.", url: ruta, etiqueta: "aviso-" + aviso.id },
  };
}
