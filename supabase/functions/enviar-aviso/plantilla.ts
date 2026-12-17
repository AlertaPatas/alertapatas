// plantilla.ts: el «envoltorio» de todos los emails de alertas, con el mismo estilo
// que los emails de la cuenta (supabase/emails/): estilo Pegatina, móvil y modo oscuro.
// ⚠️ Hay una copia IGUAL en enviar-aviso/ y en alertar-comunidad/ (cada función se
// publica por separado). Si cambias una, copia el archivo entero a la otra.

export const WEB = "https://alertapatas.es";

// Colores de la web (los mismos que en estilos.css)
export const COLOR = {
  amarillo: "#ffd23f", verde: "#3ddc97", lila: "#c9bdff", alerta: "#ff5a5f",
  violeta: "#5a3fe0", texto: "#161616", gris: "#4a4a4a",
};

// Para que nadie pueda colar código en el email escribiendo en un mensaje o un nombre
export function limpio(texto: string): string {
  return texto.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

const TITULO = "font-family:'Bricolage Grotesque', Arial, Helvetica, sans-serif;";
const LETRA = "font-family:'DM Sans', Arial, Helvetica, sans-serif;";

// Un enlace con el color de la web (en oscuro se aclara solo)
export function enlace(url: string, texto: string): string {
  return `<a href="${url}" class="enlace" style="color:${COLOR.violeta}; font-weight:700;">${texto}</a>`;
}

// Una fila de la caja de datos: icono + etiqueta + valor (el valor ya debe venir limpio)
export function fila(icono: string, etiqueta: string, valor: string): string {
  return `<tr>
      <td valign="top" style="padding:7px 12px 7px 0; font-size:20px; line-height:1.2;">${icono}</td>
      <td class="suave" style="padding:7px 0; ${LETRA} font-size:15px; line-height:1.45; color:${COLOR.gris};"><strong class="fuerte" style="color:${COLOR.texto};">${etiqueta}</strong><br>${valor}</td>
    </tr>`;
}

// La caja de color suave con varias filas
export function caja(filas: string[]): string {
  if (!filas.length) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="caja" style="background:#f6ead2; border:2px solid #d9ccb2; border-radius:14px; margin:0 0 24px;">
    <tr><td style="padding:12px 18px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0">${filas.join("")}</table></td></tr>
  </table>`;
}

// Foto redonda con borde (por ejemplo, la mascota que se busca)
export function foto(url: string, alt: string): string {
  return `<p style="margin:0 0 18px;"><img src="${limpio(url)}" alt="${alt}" width="150" height="150" class="pegatina" style="display:block; width:150px; height:150px; object-fit:cover; border-radius:50%; border:3px solid ${COLOR.texto};"></p>`;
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
            <td class="boton-celda" align="center" style="background:${COLOR.violeta}; border:2.5px solid ${COLOR.texto}; border-radius:12px; box-shadow:4px 4px 0 ${COLOR.texto};">
              <a href="${e.boton.url}" class="boton" style="display:inline-block; padding:15px 28px; ${TITULO} font-size:19px; font-weight:800; color:#ffffff; text-decoration:none;">${limpio(e.boton.texto)}</a>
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
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=DM+Sans:opsz,wght@9..40,400;9..40,700&display=swap" rel="stylesheet">
<style>
  body { margin:0; padding:0; background:#fdf3e1; }
  @media (max-width: 520px) { .tarjeta { padding:26px 20px !important; } .h1 { font-size:25px !important; } }
  @media (prefers-color-scheme: dark) {
    body, .fondo { background:#15131c !important; }
    .tarjeta { background:#221f2b !important; border-color:#f4f0ff !important; box-shadow:6px 6px 0 #7b66ff !important; }
    .fuerte, .h1 { color:#f4f0ff !important; }
    .suave { color:#b8b2c9 !important; }
    .logo-patas, .enlace { color:#b3a5ff !important; }
    .caja { background:#1b1823 !important; border-color:#3a3548 !important; }
    .pegatina { border-color:#f4f0ff !important; }
    .boton-celda { background:#9d8aff !important; border-color:#f4f0ff !important; box-shadow:4px 4px 0 #7b66ff !important; }
    a.boton { color:#15131c !important; }
  }
  [data-ogsc] .fuerte, [data-ogsc] .h1 { color:#f4f0ff !important; }
  [data-ogsc] .suave { color:#b8b2c9 !important; }
</style>
</head>
<body class="fondo" style="margin:0; padding:0; background:#fdf3e1;">
  <div style="display:none; max-height:0; overflow:hidden; mso-hide:all;">${limpio(e.preencabezado)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="fondo" style="background:#fdf3e1;">
    <tr><td align="center" style="padding:28px 14px 36px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;">
        <tr><td style="padding:0 4px 18px;">
          <a href="${WEB}" class="fuerte" style="${TITULO} font-size:28px; font-weight:800; color:${COLOR.texto}; text-decoration:none; letter-spacing:-0.5px;">Alerta<span class="logo-patas" style="color:${COLOR.violeta};">Patas</span> 🐾</a>
        </td></tr>
        <tr><td class="tarjeta" style="background:#ffffff; border:3px solid ${COLOR.texto}; border-radius:20px; box-shadow:6px 6px 0 ${COLOR.texto}; padding:34px 32px;">
          ${e.fotoArriba ?? ""}
          <table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
            <td class="pegatina" style="background:${e.colorPegatina}; border:2px solid ${COLOR.texto}; border-radius:999px; padding:5px 14px; ${LETRA} font-size:13px; font-weight:700; color:${COLOR.texto};">${limpio(e.pegatina)}</td>
          </tr></table>
          <h1 class="h1 fuerte" style="${TITULO} font-size:29px; line-height:1.15; font-weight:800; color:${COLOR.texto}; margin:18px 0 12px;">${limpio(e.titulo)}</h1>
          <p class="suave" style="${LETRA} font-size:17px; line-height:1.55; color:${COLOR.gris}; margin:0 0 24px;">${limpio(e.intro)}</p>
          ${e.cuerpo ?? ""}${boton}
          ${nota}
        </td></tr>
        <tr><td class="suave" style="padding:26px 8px 0; ${LETRA} font-size:13px; line-height:1.55; color:${COLOR.gris}; text-align:center;">
          ${e.pie}<br><br>
          <strong class="fuerte" style="color:${COLOR.texto};">AlertaPatas</strong> · Tu mascota, protegida pase lo que pase<br>
          <a href="${WEB}" class="enlace" style="color:${COLOR.violeta}; text-decoration:none; font-weight:700;">alertapatas.es</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
