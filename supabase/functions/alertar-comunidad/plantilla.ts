// plantilla.ts: el «envoltorio» de todos los emails de alertas, con el mismo estilo
// que los emails de la cuenta (supabase/emails/): estilo de la web (Inter, tarjeta blanca, botón naranja), móvil y modo oscuro.
// ⚠️ Hay una copia IGUAL en procesar-avisos/ y en alertar-comunidad/ (cada función se
// publica por separado). Si cambias una, copia el archivo entero a la otra.

export const WEB = "https://alertapatas.es";

// Colores de la web (los mismos que en estilos.css)
export const COLOR = {
  amarillo: "#ffc069", verde: "#34c38f", lila: "#dbe6ff", alerta: "#c6212c",
  naranja: "#ff7a1a", violeta: "#14213d", texto: "#14213d", gris: "#5b6375",
};

// Para que nadie pueda colar código en el email escribiendo en un mensaje o un nombre
export function limpio(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

const TITULO = "font-family:Inter, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;";
const LETRA = "font-family:Inter, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;";

// Un enlace con el color de la web (en oscuro se aclara solo)
export function enlace(url: string, texto: string): string {
  return `<a href="${url}" class="enlace" style="color:${COLOR.texto}; font-weight:700;">${texto}</a>`;
}

// Una fila de la caja de datos: icono + etiqueta + valor (el valor ya debe venir limpio).
// Los iconos son los de la web, en img/email/ (los emails no admiten los de estilos.css).
export type Icono = "mensaje" | "ubicacion" | "telefono" | "whatsapp" | "mapa" | "reloj";
export function fila(icono: Icono, etiqueta: string, valor: string): string {
  return `<tr>
      <td valign="top" width="36" style="padding:7px 14px 7px 0;"><img src="${WEB}/img/email/${icono === "mensaje" ? "whatsapp" : icono}.png" width="36" height="36" alt="" style="display:block; width:36px; height:36px; border:0;"></td>
      <td class="suave" style="padding:7px 0; ${LETRA} font-size:15px; line-height:1.45; color:${COLOR.gris};"><strong class="fuerte" style="color:${COLOR.texto};">${etiqueta}</strong><br>${valor}</td>
    </tr>`;
}

// La caja de color suave con varias filas
export function caja(filas: string[]): string {
  if (!filas.length) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="caja" style="background:#edf0f3; border-radius:14px; margin:0 0 24px;">
    <tr><td style="padding:12px 18px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0">${filas.join("")}</table></td></tr>
  </table>`;
}

// Foto redonda con borde (por ejemplo, la mascota que se busca)
export function foto(url: string, alt: string): string {
  return `<p style="margin:0 0 18px;"><img src="${limpio(url)}" alt="${alt}" width="150" height="150" class="pegatina" style="display:block; width:150px; height:150px; object-fit:cover; border-radius:50%; border:4px solid #ffffff; box-shadow:0 2px 10px rgba(20,33,61,0.18);"></p>`;
}

export type Email = {
  preencabezado: string;   // texto que se ve en la bandeja, junto al asunto (sin HTML)
  pegatina: string;        // la etiqueta de color de arriba (sin HTML)
  colorPegatina: string;
  titulo: string;          // sin HTML
  intro: string;           // sin HTML
  cuerpo?: string;         // HTML ya preparado (foto, caja de datos…)
  boton?: { texto: string; url: string };   // texto sin HTML
  nota?: string;           // HTML ya preparado, debajo del botón
  pie: string;             // HTML ya preparado: por qué recibe este email
  fotoArriba?: string;     // HTML ya preparado, encima de la pegatina
};

export function emailHtml(e: Email): string {
  const boton = e.boton ? `
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px;"><tr>
            <td class="boton-celda" align="center" style="background:${COLOR.naranja}; border-radius:12px;">
              <a href="${e.boton.url}" class="boton" style="display:inline-block; padding:15px 28px; ${TITULO} font-size:19px; font-weight:800; color:#14213d; text-decoration:none;">${limpio(e.boton.texto)}</a>
            </td>
          </tr></table>` : "";
  const nota = e.nota
    ? `<p class="suave" style="${LETRA} font-size:14px; line-height:1.5; color:${COLOR.gris}; margin:0;">${e.nota}</p>` : "";

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${limpio(e.titulo)}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>
  body { margin:0; padding:0; background:#f3f4f6; }
  @media (max-width: 520px) { .tarjeta { padding:26px 20px !important; } .h1 { font-size:25px !important; } }
  @media (prefers-color-scheme: dark) {
    body, .fondo { background:#101725 !important; }
    .tarjeta { background:#202c40 !important; border-color:#30425d !important; box-shadow:none !important; }
    .fuerte, .h1 { color:#f2f4f8 !important; }
    .suave { color:#b7c1d0 !important; }
    .enlace { color:#f2f4f8 !important; }
    .caja { background:#162133 !important; }
    .boton-celda { background:#ff9142 !important; }
    a.boton { color:#0f1628 !important; }
  }
  [data-ogsc] .fuerte, [data-ogsc] .h1 { color:#f2f4f8 !important; }
  [data-ogsc] .suave { color:#b7c1d0 !important; }
</style>
</head>
<body class="fondo" style="margin:0; padding:0; background:#f3f4f6;">
  <div style="display:none; max-height:0; overflow:hidden; mso-hide:all;">${limpio(e.preencabezado)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fondo" style="background:#f3f4f6;">
    <tr><td align="center" style="padding:28px 14px 36px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;">
        <tr><td style="padding:0 4px 18px;">
          <a href="${WEB}" class="fuerte" style="${TITULO} font-size:28px; font-weight:800; color:${COLOR.texto}; text-decoration:none; letter-spacing:-0.5px;"><img src="${WEB}/img/logo-email.png" width="42" height="29" alt="" style="display:inline-block; width:42px; height:29px; border:0; vertical-align:-4px; margin-right:8px;">AlertaPatas</a>
        </td></tr>
        <tr><td class="tarjeta" style="background:#ffffff; border:1px solid #dce1e8; border-radius:20px; box-shadow:0 1px 2px rgba(20,33,61,0.045), 0 4px 16px rgba(20,33,61,0.045); padding:34px 32px;">
          ${e.fotoArriba ?? ""}
          <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
            <td class="pegatina" style="background:${e.colorPegatina}; border-radius:999px; padding:5px 14px; ${LETRA} font-size:13px; font-weight:700; color:${[COLOR.alerta, COLOR.gris].includes(e.colorPegatina) ? "#ffffff" : COLOR.texto};">${limpio(e.pegatina)}</td>
          </tr></table>
          <h1 class="h1 fuerte" style="${TITULO} font-size:29px; line-height:1.15; font-weight:800; color:${COLOR.texto}; margin:18px 0 12px;">${limpio(e.titulo)}</h1>
          <p class="suave" style="${LETRA} font-size:17px; line-height:1.55; color:${COLOR.gris}; margin:0 0 24px;">${limpio(e.intro)}</p>
          ${e.cuerpo ?? ""}${boton}
          ${nota}
        </td></tr>
        <tr><td class="suave" style="padding:26px 8px 0; ${LETRA} font-size:13px; line-height:1.55; color:${COLOR.gris}; text-align:center;">
          ${e.pie}<br><br>
          <strong class="fuerte" style="color:${COLOR.texto};">AlertaPatas</strong> · Si te pasa algo, tu mascota no se queda sola<br>
          <a href="${WEB}" class="enlace" style="color:${COLOR.texto}; text-decoration:underline; font-weight:700;">alertapatas.es</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
