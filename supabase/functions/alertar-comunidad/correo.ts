// correo.ts: prepara los mensajes de la Comunidad AlertaPatas (email y notificación). No envía nada.
// Está aparte de index.ts para poder probarlo sin conexión.

export type Mascota = {
  nombre: string;
  especie: string | null;
  codigo_placa: string;
};
export type Datos = {
  tipo: "busqueda" | "en_casa";
  mascota: Mascota;
  distanciaKm: number | null;   // a qué distancia de la zona del miembro
  foto: string | null;          // enlace a la foto pública (si tiene)
};

const WEB = "https://alertapatas.es";

function limpio(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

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
      cuerpo: "Gracias por estar pendiente. Juntos lo hacemos posible 💛",
      url: "/mi-cuenta",
      etiqueta: "comunidad-" + mascota.codigo_placa,
    };
  }
  return {
    titulo: emoji + " Se busca a " + mascota.nombre,
    cuerpo: "Se ha perdido " + distanciaEnTexto(distanciaKm) + ". Si le ves, toca aquí para avisar a su familia.",
    url: "/p/" + mascota.codigo_placa + "?desde=alerta",
    etiqueta: "comunidad-" + mascota.codigo_placa,
  };
}

export function prepararCorreo(datos: Datos) {
  const { tipo, mascota, foto } = datos;
  const nombre = limpio(mascota.nombre);
  const enlace = WEB + "/p/" + mascota.codigo_placa + "?desde=alerta";   // así no cuenta como "han escaneado la placa"
  const n = prepararNotificacion(datos);

  const intro = tipo === "en_casa"
    ? "Hace poco te avisamos de que " + mascota.nombre + " se había perdido cerca de ti. ¡Ya ha vuelto a casa! " +
      "Gracias por formar parte de la Comunidad AlertaPatas: hoy por tus patas, mañana por las mías 💛"
    : mascota.nombre + " se ha perdido " + distanciaEnTexto(datos.distanciaKm) + " y su familia le está buscando. " +
      "Si le ves, entra en su página: verás su foto, la zona aproximada y un botón para avisar a su familia al momento."

  const imagen = foto && tipo === "busqueda"
    ? `<p style="text-align:center; margin:0 0 20px;"><img src="${limpio(foto)}" alt="Foto de ${nombre}" width="180" height="180" style="width:180px; height:180px; object-fit:cover; border-radius:50%; border:4px solid #ffc93c;"></p>`
    : "";
  const boton = tipo === "busqueda"
    ? `<p style="margin:0 0 28px; text-align:center;">
      <a href="${enlace}" style="display:inline-block; background:#ff6b4a; color:#ffffff; text-decoration:none; font-weight:bold; font-size:16px; padding:14px 26px; border-radius:999px;">Ver a ${nombre} y la zona</a>
    </p>`
    : "";

  const html = `<div style="font-family: Arial, Helvetica, sans-serif; background:#fff8ef; padding:32px 16px;">
  <div style="max-width:520px; margin:0 auto; background:#ffffff; border-radius:18px; padding:32px; color:#1d2440;">
    <p style="font-size:26px; font-weight:bold; margin:0 0 24px;">Alerta<span style="color:#ff6b4a;">Patas</span> 🐾</p>
    ${imagen}
    <h1 style="font-size:22px; margin:0 0 12px;">${limpio(n.titulo)}</h1>
    <p style="font-size:16px; line-height:1.5; color:#5b6178; margin:0 0 24px;">${limpio(intro)}</p>
    ${boton}
    <p style="font-size:13px; line-height:1.5; color:#5b6178; margin:0;">Recibes este email porque eres miembro de la Comunidad AlertaPatas.
      Puedes cambiar tus zonas o darte de baja cuando quieras en <a href="${WEB}/mi-cuenta#bloque-comunidad" style="color:#ff6b4a;">Mi cuenta</a>.</p>
  </div>
  <p style="text-align:center; font-size:12px; color:#5b6178; margin:16px 0 0;">AlertaPatas · Tu mascota, protegida pase lo que pase</p>
</div>`;

  const texto = [n.titulo, "", intro, "",
    ...(tipo === "busqueda" ? ["Ver a " + mascota.nombre + ": " + enlace, ""] : []),
    "Cambiar tus zonas o darte de baja: " + WEB + "/mi-cuenta#bloque-comunidad"].join("\n");

  return { asunto: n.titulo.slice(0, 200), html, texto };
}
