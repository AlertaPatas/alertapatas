// correo.ts: prepara el email de un aviso (asunto + HTML). No envía nada.
// Está aparte de index.ts para poder probarlo sin conexión.

export type Aviso = {
  tipo: "encontrada" | "accidente" | "escaneo";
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
};

const WEB = "https://alertapatas.es";

// Para que nadie pueda colar código en el email escribiendo en el mensaje
function limpio(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function hora(fecha: string): string {
  return new Date(fecha).toLocaleString("es-ES", {
    timeZone: "Europe/Madrid", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  });
}

export function prepararCorreo({ aviso, mascota, propietario, paraPropietario }: Datos) {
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
  const fila = (etiqueta: string, valor: string) =>
    filas.push('<p style="margin:0 0 10px; font-size:15px; line-height:1.5;"><strong>' + etiqueta +
      "</strong><br>" + valor + "</p>");
  if (aviso.mensaje) fila("Mensaje", limpio(aviso.mensaje).replace(/\n/g, "<br>"));
  if (aviso.lugar) fila("Dónde", limpio(aviso.lugar));
  if (aviso.telefono) {
    const tel = aviso.telefono.replace(/[^\d+]/g, "");
    fila("Teléfono de contacto", '<a href="tel:' + tel + '" style="color:#ff6b4a; font-weight:bold;">' +
      limpio(aviso.telefono) + "</a>");
  }
  if (aviso.latitud != null && aviso.longitud != null) {
    const mapa = "https://www.google.com/maps/search/?api=1&query=" + aviso.latitud + "," + aviso.longitud;
    fila("Ubicación", '<a href="' + mapa + '" style="color:#ff6b4a; font-weight:bold;">Ver en el mapa ↗</a>');
  }
  fila("Cuándo", hora(aviso.creado_en));

  const html = `<div style="font-family: Arial, Helvetica, sans-serif; background:#fff8ef; padding:32px 16px;">
  <div style="max-width:520px; margin:0 auto; background:#ffffff; border-radius:18px; padding:32px; color:#1d2440;">
    <p style="font-size:26px; font-weight:bold; margin:0 0 24px;">Alerta<span style="color:#ff6b4a;">Patas</span> 🐾</p>
    <h1 style="font-size:22px; margin:0 0 12px;">${limpio(titulo)}</h1>
    <p style="font-size:16px; line-height:1.5; color:#5b6178; margin:0 0 20px;">${limpio(intro)}</p>
    <div style="background:#fff8ef; border-radius:14px; padding:18px 18px 8px; margin:0 0 24px;">${filas.join("")}</div>
    <p style="margin:0 0 28px;">
      <a href="${WEB}/mi-cuenta.html#bloque-avisos" style="display:inline-block; background:#ff6b4a; color:#ffffff; text-decoration:none; font-weight:bold; font-size:16px; padding:14px 26px; border-radius:999px;">Ver la alerta en AlertaPatas</a>
    </p>
    <p style="font-size:13px; line-height:1.5; color:#5b6178; margin:0;">Recibes este email porque ${paraPropietario
      ? "tienes una cuenta en AlertaPatas"
      : "eres contacto de confianza de " + limpio(dueno) + " en AlertaPatas"}. Si es una emergencia, llama al 112.</p>
  </div>
  <p style="text-align:center; font-size:12px; color:#5b6178; margin:16px 0 0;">AlertaPatas · Tu mascota, protegida pase lo que pase</p>
</div>`;

  const texto = [titulo, "", intro, "",
    ...(aviso.mensaje ? ["Mensaje: " + aviso.mensaje] : []),
    ...(aviso.lugar ? ["Dónde: " + aviso.lugar] : []),
    ...(aviso.telefono ? ["Teléfono: " + aviso.telefono] : []),
    "Cuándo: " + hora(aviso.creado_en), "", "Ver la alerta: " + WEB + "/mi-cuenta.html#bloque-avisos"].join("\n");

  return { asunto: asunto.slice(0, 200), html, texto };
}
