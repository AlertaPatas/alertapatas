// correo.ts: prepara los mensajes de la Comunidad AlertaPatas (email y notificación). No envía nada.
// Está aparte de index.ts para poder probarlo sin conexión.

export type Mascota = {
  nombre: string;
  especie: string | null;
  codigo_placa: string;
  foto?: string | null;   // dirección que enseña la foto mientras dure la búsqueda (foto.ts)
};
export type Datos = {
  tipo: "busqueda" | "en_casa";
  mascota: Mascota;
  distanciaKm: number | null;   // a qué distancia de la zona del miembro
};

import { COLOR, WEB, emailHtml, enlace as enlaceWeb, foto as fotoRedonda, limpio } from "./plantilla.ts";

// "a menos de 1 km" · "a unos 3 km"
export function distanciaEnTexto(km: number | null): string {
  if (km == null) return "cerca de ti";
  if (km < 1) return "a menos de 1 km de una de tus zonas";
  return "a unos " + Math.round(km) + " km de una de tus zonas";
}

const ESPECIES: Record<string, string> = { perro: "🐶", gato: "🐱" };

export function prepararNotificacion({ tipo, mascota, distanciaKm }: Datos) {
  const emoji = ESPECIES[mascota.especie ?? ""] ?? "🐾";
  if (tipo === "en_casa") {
    return {
      titulo: "🏠 ¡" + mascota.nombre + " ya está en casa!",
      cuerpo: "Gracias por estar pendiente. Juntos lo hacemos posible.",
      url: "/mi-cuenta",
      etiqueta: "comunidad-" + mascota.codigo_placa,
    };
  }
  return {
    titulo: emoji + " Se busca a " + mascota.nombre,
    cuerpo: "Se ha perdido " + distanciaEnTexto(distanciaKm) + ". Si ves a " + mascota.nombre + ", toca aquí para avisar a su familia.",
    url: "/p/" + mascota.codigo_placa + "?desde=alerta",
    etiqueta: "comunidad-" + mascota.codigo_placa,
  };
}

// Para la administración: una cuenta ha llegado a su límite y la alerta espera en el panel (SQL 70).
const PANEL = "/admin.html#seccion-solicitudes";
export function prepararRevision(nombre: string) {
  const titulo = "Alerta por aprobar: " + nombre;
  const intro = "La cuenta de " + nombre + " ya ha llegado a su límite de alertas a la Comunidad en 30 días. " +
    "La búsqueda está activa, pero no avisaremos a la Comunidad hasta que lo apruebes.";
  const html = emailHtml({
    preencabezado: "La alerta a la Comunidad espera tu aprobación.",
    pegatina: "Por aprobar",
    colorPegatina: COLOR.amarillo,
    titulo,
    intro,
    boton: { texto: "Revisar en el panel", url: WEB + PANEL },
    pie: "Recibes este email porque administras AlertaPatas.",
  });
  return {
    notificacion: { titulo, cuerpo: "Ha llegado al límite de 30 días. Toca aquí para revisarla.", url: PANEL, etiqueta: "revision-comunidad" },
    correo: { asunto: titulo.slice(0, 200), html, texto: [titulo, "", intro, "", "Revisar en el panel: " + WEB + PANEL].join("\n") },
  };
}

export function prepararCorreo(datos: Datos) {
  const { tipo, mascota } = datos;
  const enlace = WEB + "/p/" + mascota.codigo_placa + "?desde=alerta";   // así no cuenta como "han escaneado la placa"
  const n = prepararNotificacion(datos);

  const intro = tipo === "en_casa"
    ? "Hace poco te avisamos de que " + mascota.nombre + " se había perdido cerca de ti. ¡Ya ha vuelto a casa! " +
      "Gracias por formar parte de la Comunidad AlertaPatas: hoy por ti, mañana por mí."
    : mascota.nombre + " se ha perdido " + distanciaEnTexto(datos.distanciaKm) + " y su familia está buscando por la zona. " +
      "Si ves a " + mascota.nombre + ", entra en su página: verás su foto, la zona aproximada y un botón para avisar a su familia al momento."

  const enBusqueda = tipo === "busqueda";
  const html = emailHtml({
    preencabezado: enBusqueda ? "Si ves a " + mascota.nombre + ", avisa a su familia con un toque." : "Gracias por estar pendiente.",
    pegatina: enBusqueda ? "Se busca cerca de ti" : "¡Ya está en casa!",
    colorPegatina: enBusqueda ? COLOR.amarillo : COLOR.verde,
    // La foto se pide cada vez que se abre el email: al terminar la búsqueda, enseña «Ya está en casa».
    fotoArriba: enBusqueda && mascota.foto ? fotoRedonda(mascota.foto, "Foto de " + limpio(mascota.nombre)) : undefined,
    titulo: enBusqueda ? "Se busca a " + mascota.nombre : "¡" + mascota.nombre + " ya está en casa!",   // sin emoji: el del asunto es solo para la bandeja
    intro,
    boton: enBusqueda ? { texto: "Ver a " + mascota.nombre + " y la zona", url: enlace } : undefined,
    pie: "Recibes este email porque eres miembro de la Comunidad AlertaPatas. " +
      "Puedes cambiar tus zonas o darte de baja cuando quieras en " +
      enlaceWeb(WEB + "/mi-cuenta#bloque-comunidad", "tu cuenta") + ".",
  });

  const texto = [n.titulo, "", intro, "",
    ...(tipo === "busqueda" ? ["Ver a " + mascota.nombre + ": " + enlace, ""] : []),
    "Cambiar tus zonas o darte de baja: " + WEB + "/mi-cuenta#bloque-comunidad"].join("\n");

  return { asunto: n.titulo.slice(0, 200), html, texto };
}
