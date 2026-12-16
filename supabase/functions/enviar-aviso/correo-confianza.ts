// correo-confianza.ts: email para el dueño cuando un contacto de confianza
// deja de cuidar de una de sus mascotas (alerta "confianza_baja", SQL 11).
// Está aparte de correo.ts para no mezclarlo con los avisos de placa y tarjeta.

const WEB = "https://alertapatas.es";

function limpio(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// persona: nombre del contacto de confianza (va en aviso.mensaje) · mascota: nombre de la mascota
export function prepararCorreoConfianza(persona: string | null, mascota: string | null) {
  const quien = persona || "Uno de tus contactos de confianza";
  const nombre = mascota || "una de tus mascotas";
  const asunto = "🤝 " + quien + " ya no puede cuidar de " + nombre;
  const titulo = nombre + " necesita otro contacto de confianza";
  const intro = quien + " nos ha pedido dejar de ser contacto de confianza de " + nombre +
    ". ¡Gracias por el tiempo que ha estado ahí! Para que " + nombre +
    " siga bien cuidada si algún día te pasa algo, elige a otra persona en su ficha.";

  const html = `<div style="font-family: Arial, Helvetica, sans-serif; background:#fff8ef; padding:32px 16px;">
  <div style="max-width:520px; margin:0 auto; background:#ffffff; border-radius:18px; padding:32px; color:#1d2440;">
    <p style="font-size:26px; font-weight:bold; margin:0 0 24px;">Alerta<span style="color:#ff6b4a;">Patas</span> 🐾</p>
    <h1 style="font-size:22px; margin:0 0 12px;">${limpio(titulo)}</h1>
    <p style="font-size:16px; line-height:1.5; color:#5b6178; margin:0 0 24px;">${limpio(intro)}</p>
    <p style="margin:0 0 28px;">
      <a href="${WEB}/mi-cuenta.html#bloque-avisos" style="display:inline-block; background:#ff6b4a; color:#ffffff; text-decoration:none; font-weight:bold; font-size:16px; padding:14px 26px; border-radius:999px;">Elegir a otra persona</a>
    </p>
    <p style="font-size:13px; line-height:1.5; color:#5b6178; margin:0;">Recibes este email porque tienes una cuenta en AlertaPatas.</p>
  </div>
  <p style="text-align:center; font-size:12px; color:#5b6178; margin:16px 0 0;">AlertaPatas · Tu mascota, protegida pase lo que pase</p>
</div>`;

  const texto = [titulo, "", intro, "", "Elegir a otra persona: " + WEB + "/mi-cuenta.html#bloque-avisos"].join("\n");
  return { asunto: asunto.slice(0, 200), html, texto };
}
