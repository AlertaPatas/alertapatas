// mensajes.ts: elige el email y la notificación de cada entrega. No envía nada.
// Los textos de siempre están en correo.ts, correo-cadena.ts, correo-confianza.ts y notificacion.ts.
import { prepararCorreo, type Aviso, type Busca } from "./correo.ts";
import { alertaContacto, cierre, informacionNueva, lista } from "./correo-cadena.ts";
import { prepararCorreoConfianza } from "./correo-confianza.ts";
import { prepararNotificacion } from "./notificacion.ts";
import { COLOR, WEB, emailHtml, enlace, limpio } from "./plantilla.ts";

export type Contexto = {
  entrega: string; canal: "email" | "push"; alcance: "propietario" | "copropietario" | "contacto";
  tipo_evento: "nuevo" | "paso" | "sin_respuesta" | "me_encargo" | "estoy_bien" | "cobertura_perdida" | "aportacion";
  email: string | null; movil: { endpoint: string; p256dh: string; auth: string } | null;
  token: string | null; se_encargaba: boolean; cierre_neutro?: boolean; propietario: string | null; espera: number;
  // SQL 68: mascotas sin ningún otro contacto disponible, si es la segunda pregunta y a quién se ha vuelto a preguntar
  sin_alternativa?: string[] | null; repregunta?: boolean; repreguntados?: string[] | null;
  mascota: string | null; codigo_placa: string | null; mascotas: string[] | null;
  aviso: Aviso & { id: string; es_prueba: boolean; resuelto_por: string | null };
  baja?: string | null;   // contacto sin cuenta: el código de su enlace para dejar de serlo (SQL 93)
  busca?: Busca | null;   // quién lleva la búsqueda, si la empezó un contacto (SQL 91)
  // SQL 85: las notificaciones del mismo grupo se reemplazan, y una versión anterior nunca tapa a otra posterior (sw.js)
  grupo: string; version: number; segundos: number;
};
export type Notificacion = { titulo: string; cuerpo: string; url: string; etiqueta: string; version?: number };
export type Mensaje = { asunto: string; html: string; texto: string; notificacion: Notificacion };

const CUENTA = "/mi-cuenta.html#bloque-avisos";

// Un aviso corto con botón a la cuenta
function sencillo(c: Contexto, titulo: string, intro: string, etiqueta: string, color: string, ruta = CUENTA): Mensaje {
  return {
    asunto: titulo.slice(0, 200),
    html: emailHtml({
      preencabezado: intro, pegatina: etiqueta, colorPegatina: color, titulo, intro,
      boton: { texto: "Abrir AlertaPatas", url: WEB + ruta },
      pie: "Recibes este email porque tienes una cuenta en AlertaPatas.",
    }),
    texto: [titulo, "", intro, "", "Abrir AlertaPatas: " + WEB + ruta].join("\n"),
    notificacion: { titulo, cuerpo: intro, url: ruta, etiqueta: "aviso-" + c.aviso.id },
  };
}

// Quien comparte una mascota con la persona afectada: qué pasa con la mascota, sin datos del accidente.
function paraFamilia(c: Contexto): Mensaje {
  const nombres = c.mascotas ?? [];
  const quien = nombres.length ? lista(nombres) : "una mascota que compartes";
  const varias = nombres.length > 1;
  const alguien = "la persona con quien " + (varias ? "las compartes" : "la compartes");
  if (c.tipo_evento === "estoy_bien") {
    return sencillo(c, "Ha terminado el plan de emergencia de " + quien,
      "No hace falta que hagas nada más. Si tienes dudas, habla con " + alguien + ".", "Todo en orden", COLOR.verde);
  }
  if (c.tipo_evento === "me_encargo") {
    return sencillo(c, "Ya hay ayuda aceptada para " + quien,
      "Un contacto de confianza ha dicho que puede encargarse. Habla con " + alguien + " para confirmarlo.", "Ayuda aceptada", COLOR.verde);
  }
  if (c.tipo_evento === "sin_respuesta" || c.tipo_evento === "cobertura_perdida") {
    return sencillo(c, "Nadie ha confirmado aún que pueda cuidar de " + quien,
      "Se está usando su plan de emergencia y todavía falta ayuda. Si puedes, comprueba cómo " + (varias ? "están" : "está") +
      " y habla con " + alguien + ".", "Hace falta ayuda", COLOR.alerta);
  }
  return sencillo(c, "Comprueba cómo " + (varias ? "están " : "está ") + quien,
    "Se ha activado un plan de emergencia que afecta a " + quien + ". Habla con " + alguien + " para saber si " +
    (varias ? "necesitan" : "necesita") + " ayuda.", "Plan de emergencia", COLOR.alerta);
}

function paraPropietario(c: Contexto): Mensaje | null {
  if (c.tipo_evento === "sin_respuesta") {
    return sencillo(c, "Todavía falta ayuda para tus mascotas",
      "Hemos avisado a tus contactos de confianza y no hay ayuda confirmada para todas tus mascotas. " +
      (c.repreguntados?.length ? "Hemos vuelto a preguntar a " + lista(c.repreguntados) + (c.repreguntados.length > 1 ? " por si ahora pueden ayudar. " : " por si ahora puede ayudar. ") : "") +
      "Si puedes, llama a alguien directamente.", "Hace falta ayuda", COLOR.alerta, "/mi-cuenta.html#alerta-activa");
  }
  if (c.tipo_evento === "cobertura_perdida") {
    return sencillo(c, "Alguien que iba a ayudar ya no puede",
      "Estamos buscando otra persona entre tus contactos de confianza. Puedes ver en tu cuenta qué mascotas siguen sin ayuda.",
      "Hace falta ayuda", COLOR.alerta, "/mi-cuenta.html#alerta-activa");
  }
  if (c.tipo_evento === "me_encargo") return cierre("me_encargo", c.aviso.id, c.propietario || "Alguien", c.aviso.resuelto_por, true);
  if (c.tipo_evento === "aportacion") return informacionNueva(c.aviso, c.propietario || "Alguien", null);
  return null;
}

// Recibió el aviso y después dejó de ser contacto: sabe que ha terminado, sin nombres ni enlaces (SQL 73).
function yaNoHaceFalta(c: Contexto): Mensaje {
  const prueba = c.aviso.es_prueba;
  const titulo = prueba ? "El simulacro ha terminado" : "La alerta que recibiste ha terminado";
  const intro = "No hace falta que hagas nada. ¡Gracias por estar ahí!";
  return {
    asunto: prueba ? "SIMULACRO · Ya ha terminado: no tienes que hacer nada" : titulo,
    html: emailHtml({
      preencabezado: intro, pegatina: prueba ? "Simulacro · No ha pasado nada" : "Todo en orden", colorPegatina: prueba ? COLOR.amarillo : COLOR.verde,
      titulo, intro, pie: "Recibes este email porque te avisamos de esta alerta en AlertaPatas.",
    }),
    texto: [titulo, "", intro].join("\n"),
    notificacion: { titulo, cuerpo: intro, url: "/", etiqueta: "aviso-" + c.aviso.id },
  };
}

function paraContacto(c: Contexto): Mensaje | null {
  const dueno = c.propietario || "Alguien";
  if (c.tipo_evento === "nuevo") return null;
  if (c.cierre_neutro) return yaNoHaceFalta(c);
  if (!c.token || !/^[a-f0-9]{64}$/i.test(c.token)) throw Error("SIN_ENLACE");
  if (c.tipo_evento === "paso" || c.tipo_evento === "sin_respuesta") {
    return alertaContacto(c.aviso, dueno, c.token, c.espera, c.tipo_evento === "sin_respuesta",
      { solas: c.sin_alternativa ?? [], repregunta: !!c.repregunta });
  }
  if (c.tipo_evento === "aportacion") return informacionNueva(c.aviso, dueno, c.token);
  if (c.tipo_evento === "me_encargo" || c.tipo_evento === "estoy_bien") {
    return cierre(c.tipo_evento, c.aviso.id, dueno, c.aviso.resuelto_por, false, c.se_encargaba, c.aviso.es_prueba);
  }
  return null;
}

// Quien aceptó solo con su email deja de ser contacto desde cualquiera de sus emails. El enlace pide confirmarlo (SQL 93).
function conBaja<T extends { html: string; texto: string }>(m: T, codigo: string | null | undefined): T {
  if (!codigo || !/^[a-z0-9-]{16,64}$/i.test(codigo)) return m;
  const url = WEB + "/invitacion.html?codigo=" + codigo + "&dejar=1";
  return { ...m, html: m.html.replace("<!--baja-->", () => "<br>" + enlace(url.replace("&", "&amp;"), "Dejar de ser su contacto")),
    texto: m.texto + "\n\nDejar de ser su contacto: " + url };
}

export function prepararMensaje(c: Contexto): Mensaje {
  return conBaja(mensajeDe(c), c.alcance === "contacto" ? c.baja : null);
}
function mensajeDe(c: Contexto): Mensaje {
  const deMascota = ["encontrada", "escaneo", "perdida", "en_casa", "busqueda_quitada", "traspaso_mascota"].includes(c.aviso.tipo);
  if (c.alcance === "copropietario" && !deMascota) return paraFamilia(c);
  const propio = c.alcance === "contacto" ? paraContacto(c) : paraPropietario(c);
  if (propio) return propio;
  const datos = { aviso: c.aviso, mascota: c.mascota, propietario: c.propietario, paraPropietario: c.alcance !== "contacto", codigoPlaca: c.codigo_placa, busca: c.busca };
  // Si una persona deja varias mascotas a la vez, sus nombres llegan juntos (SQL 67)
  const mascota = c.mascota ?? (c.aviso.tipo === "confianza_baja" && c.aviso.lugar ? lista(c.aviso.lugar.split(", ")) : null);
  const correo = c.aviso.tipo === "confianza_baja" ? prepararCorreoConfianza(c.aviso.mensaje, mascota) : prepararCorreo(datos);
  return { ...correo, notificacion: prepararNotificacion({ ...datos, mascota }) };
}

// Confirmar la dirección de un contacto que ha aceptado sin cuenta
export type Confirmacion = { id: string; email: string; token: string; contacto: string; propietario: string | null };
export function prepararConfirmacion(c: Confirmacion) {
  const url = WEB + "/invitacion.html?confirmar=" + c.token;
  const dueno = c.propietario || "Alguien";
  const titulo = "Confirma tu email";
  const intro = dueno + " quiere contar contigo como contacto de confianza para sus mascotas. Pulsa el botón para confirmar que te podemos avisar en esta dirección.";
  return {
    asunto: ("Confirma que eres contacto de confianza de " + dueno).slice(0, 200),
    html: emailHtml({
      preencabezado: intro, pegatina: "Contactos de confianza", colorPegatina: COLOR.lila, titulo, intro,
      boton: { texto: "Confirmar mi email", url },
      nota: "Si no esperabas este email, no hagas nada: no te volveremos a escribir. El enlace vale 7 días.",
      pie: "Recibes este email porque alguien ha escrito tu dirección al aceptar una invitación de AlertaPatas.",
    }),
    texto: [titulo, "", intro, "", "Confirmar mi email: " + url, "", "Si no esperabas este email, no hagas nada."].join("\n"),
  };
}

// Un contacto que ya había aceptado tiene que decir si también puede cuidar de una mascota nueva (SQL 89)
function solicitudConfianza(c: CorreoCuenta) {
  const quien = c.invita || "Alguien", nombres = c.mascotas ?? [], cuales = nombres.length ? lista(nombres) : "otra mascota";
  const titulo = quien + " te pide que cuides de " + cuales;
  const intro = "Ya eres contacto de confianza de " + quien + " y ahora quiere contar contigo también para " + cuales +
    ". Dinos si podrías cuidar de " + cuales + " si algún día le pasa algo a " + quien + ".";
  const nota = "Hasta que aceptes, no contaremos contigo para " + cuales + ". Lo que ya cuidas no cambia.";
  const url = WEB + "/invitacion.html?solicitud=" + c.codigo;
  return {
    asunto: titulo.slice(0, 200),
    html: emailHtml({ preencabezado: intro, pegatina: "Contactos de confianza", colorPegatina: COLOR.lila, titulo, intro, boton: { texto: "Responder", url },
      nota: limpio(nota) + " El enlace vale 30 días.", pie: "Recibes este email porque aceptaste ser contacto de confianza en AlertaPatas." }),
    texto: [titulo, "", intro, "", "Responder: " + url, "", nota + " El enlace vale 30 días."].join("\n"),
  };
}
export function notificacionSolicitud(c: CorreoCuenta): Notificacion {
  const quien = c.invita || "Alguien", nombres = c.mascotas ?? [];
  return { titulo: quien + " te pide que cuides de " + (nombres.length ? lista(nombres) : "otra mascota"), cuerpo: "Dile si puede contar contigo.",
    url: "/mi-cuenta.html", etiqueta: "solicitud-" + c.id };
}

// Compartir una mascota (SQL 74): la invitación a un correo y el aviso a quien pierde el acceso.
export type CorreoCuenta = { id: string; clase: "invitacion_propietario" | "acceso_retirado" | "contacto_retirado" | "solicitud_confianza"; email: string | null;
  codigo: string | null; mascota: string | null; invita: string | null;
  baja?: string | null; mascotas?: string[] | null; moviles?: NonNullable<Contexto["movil"]>[] | null };   // solo en una solicitud
export function prepararCorreoCuenta(c: CorreoCuenta) {
  if (c.clase === "solicitud_confianza") return conBaja(solicitudConfianza(c), c.baja);
  const mascota = c.mascota || "una mascota";
  const cuenta = { texto: "Ir a mi cuenta", url: WEB + "/mi-cuenta.html" };
  const [asunto, intro, boton, nota] = c.clase === "invitacion_propietario"
    ? [(c.invita || "Alguien") + " te invita a compartir a " + mascota,
      "Podrás ver y cambiar su ficha, recibir sus alertas y elegir tus propios contactos de confianza. Para aceptar, entra o crea tu cuenta con este mismo correo.",
      { texto: "Ver la invitación", url: WEB + "/propietario.html?c=" + c.codigo },
      "La invitación vale 7 días. Si no esperabas este email, no hagas nada."]
    : c.clase === "acceso_retirado"
    ? ["Ya no compartes a " + mascota, "Su titular ha retirado tu acceso a la ficha. No verás sus cambios ni recibirás sus alertas.", cuenta, "Lo demás de tu cuenta no cambia."]
    : ["Ya no cuidas de " + mascota, "Quien te eligió como contacto de confianza ya no comparte su ficha. No recibirás avisos por esa persona sobre " + mascota + ".", null,
      "Gracias por el tiempo que has estado ahí."];
  return {
    asunto: asunto.slice(0, 200),
    html: emailHtml({ preencabezado: intro, pegatina: "Compartir mascota", colorPegatina: COLOR.lila, titulo: asunto, intro, boton: boton ?? undefined, nota,
      pie: c.clase === "invitacion_propietario" ? "Recibes este email porque alguien ha escrito tu dirección en AlertaPatas para compartir una mascota." : "Recibes este email porque compartías o cuidabas una mascota en AlertaPatas." }),
    texto: [asunto, "", intro, "", ...(boton ? [boton.texto + ": " + boton.url, ""] : []), nota].join("\n"),
  };
}
