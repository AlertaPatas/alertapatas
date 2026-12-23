/*
  movil.js: «Tu tarjeta de emergencia en el móvil» (ventana de Mi cuenta).

  Casi siempre llevamos el móvil encima, así que la tarjeta de emergencia también va en él:
    1. Un fondo para la pantalla de bloqueo con el QR de tu tarjeta (/t/CODIGO).
       Se dibuja aquí mismo en un canvas: no se sube nada a ningún sitio.
       Se ve sin desbloquear el móvil. No lleva tu nombre ni ningún dato tuyo.
    2. Un texto para pegar en la ficha médica del móvil (iPhone: app Salud; Android: Ajustes),
       que los sanitarios pueden ver con el móvil bloqueado.
  Guardar el fondo cuenta como el paso «tarjeta de emergencia» de «Tu plan» (js/plan.js),
  igual que descargar el PDF.
*/
const MOVIL_ANCHO = 1170, MOVIL_ALTO = 2532;   // tamaño de la pantalla de un iPhone; en otros móviles se recorta un poco por los lados
const enIngles = () => { try { return localStorage.getItem("alertapatas-idioma") === "en"; } catch (e) { return false; } };
const esAndroid = () => /android/i.test(navigator.userAgent);
let fondoMovil = null;
let codigoFondoMovil = null;
let urlFondoMovil = null;
let generandoFondoMovil = false;   // la imagen ya dibujada (Blob)

function enlaceTarjeta() { return AP_CONFIG.web + "/t/" + codigoTarjeta; }   // codigoTarjeta: js/mi-cuenta.js

function textoFichaMedica() {
  return enIngles()
    ? "If something happens to me, I have pets at home who depend on me. To alert my trusted contacts, go to " + enlaceTarjeta()
    : "Si me pasa algo, tengo mascotas en casa que dependen de mí. Para avisar a mis contactos de confianza, entra en " + enlaceTarjeta();
}

// Parte un texto en líneas que quepan en "ancho" píxeles
function lineasQueQuepan(ctx, texto, ancho) {
  const lineas = [];
  let linea = "";
  texto.split(" ").forEach((palabra) => {
    const prueba = linea ? linea + " " + palabra : palabra;
    if (ctx.measureText(prueba).width > ancho && linea) { lineas.push(linea); linea = palabra; }
    else linea = prueba;
  });
  if (linea) lineas.push(linea);
  return lineas;
}

function escribir(ctx, texto, y, tam, peso, color, ancho, interlineado = 1.3) {
  ctx.font = peso + " " + tam + "px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  ctx.fillStyle = color;
  const lineas = lineasQueQuepan(ctx, texto, ancho);
  lineas.forEach((l, i) => ctx.fillText(l, MOVIL_ANCHO / 2, y + i * tam * interlineado));
  return y + lineas.length * tam * interlineado;
}

function rectRedondo(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// Dibuja el fondo de pantalla. Arriba se deja libre para el reloj y abajo para los botones de linterna y cámara.
async function dibujarFondoMovil() {
  if (!window.qrcode) await cargarScript("js/qrcode.js");   // cargarScript: js/pdfs.js
  const en = enIngles();
  const lienzo = document.createElement("canvas");
  lienzo.width = MOVIL_ANCHO; lienzo.height = MOVIL_ALTO;
  const ctx = lienzo.getContext("2d");
  ctx.textAlign = "center";
  ctx.textBaseline = "top";

  // Fondo azul noche
  const degradado = ctx.createLinearGradient(0, 0, 0, MOVIL_ALTO);
  degradado.addColorStop(0, "#1c2b4f");
  degradado.addColorStop(1, "#0f1628");
  ctx.fillStyle = degradado;
  ctx.fillRect(0, 0, MOVIL_ANCHO, MOVIL_ALTO);

  // Tarjeta blanca
  const x = 135, w = MOVIL_ANCHO - 2 * x, arriba = 930, alto = 1260, ancho = w - 120;
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.35)"; ctx.shadowBlur = 60; ctx.shadowOffsetY = 20;
  rectRedondo(ctx, x, arriba, w, alto, 56); ctx.fillStyle = "#ffffff"; ctx.fill();
  ctx.restore();

  // Franja roja de emergencia
  ctx.save();
  rectRedondo(ctx, x, arriba, w, alto, 56); ctx.clip();
  ctx.fillStyle = "#e30613"; ctx.fillRect(x, arriba, w, 170);
  ctx.restore();
  escribir(ctx, en ? "IF SOMETHING HAPPENS TO ME" : "SI ME PASA ALGO", arriba + 50, en ? 56 : 72, "800", "#ffffff", ancho);

  let y = escribir(ctx, en ? "I have pets at home who depend on me." : "Tengo mascotas en casa que dependen de mí.",
    arriba + 225, 52, "700", "#14213d", ancho);

  // QR
  const lado = 500, qx = (MOVIL_ANCHO - lado) / 2, qy = y + 40;
  const qr = window.qrcode(0, "M");
  qr.addData(enlaceTarjeta());
  qr.make();
  const n = qr.getModuleCount(), celda = lado / n;
  ctx.fillStyle = "#14213d";
  for (let f = 0; f < n; f++) for (let c = 0; c < n; c++) {
    if (qr.isDark(f, c)) ctx.fillRect(qx + c * celda, qy + f * celda, Math.ceil(celda), Math.ceil(celda));
  }

  y = escribir(ctx, en ? "Scan this code to alert my trusted contacts" : "Escanea el código para avisar a mis contactos de confianza",
    qy + lado + 40, 42, "500", "#14213d", ancho);

  // Línea y 112
  ctx.fillStyle = "#e6e8ee"; ctx.fillRect(x + 60, y + 30, ancho, 3);
  escribir(ctx, en ? "Is it urgent? Call 112" : "¿Es urgente? Llama al 112", y + 65, 50, "800", "#e30613", ancho);

  // Marca, discreta, fuera de la tarjeta
  const logo = await cargarLogo();   // js/pdfs.js
  const anchoLogo = 330, escalaLogo = anchoLogo / LOGO.ancho;
  ctx.save();
  ctx.translate((MOVIL_ANCHO - anchoLogo) / 2, arriba + alto + 44);
  ctx.scale(escalaLogo, escalaLogo);
  ctx.translate(-LOGO.x, -LOGO.y);
  ctx.fillStyle = "#ff7a1a"; ctx.fill(new Path2D(logo.simbolo), "evenodd");
  ctx.fillStyle = "#ffffff"; ctx.fill(new Path2D(logo.nombre));
  ctx.restore();
  if (AP_CONFIG.modoPruebas) escribir(ctx, en ? "TEST V2 · NOT FOR REAL EMERGENCIES" : "PRUEBA V2 · NO USAR EN EMERGENCIAS", 2350, 29, "700", "#ffffff", 940);

  return new Promise((ok) => lienzo.toBlob(ok, "image/png"));
}

async function guardarFondoMovil() {
  if (!fondoMovil || codigoFondoMovil !== codigoTarjeta) return;
  const archivo = new File([fondoMovil], "fondo-tarjeta-de-emergencia.png", { type: "image/png" });
  const clave = claveTarjetaLista();
  const marcarPreparada = () => { ponerMarca(clave); actualizarPlan(); };
  // En el móvil, «Compartir» deja guardarla directamente en Fotos o en la galería
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo] }); marcarPreparada(); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(fondoMovil);
  a.download = archivo.name;
  document.body.append(a); a.click(); a.remove();
  marcarPreparada();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function pasosSegunMovil() {
  const iphone = esIphone(), android = esAndroid(), ambos = !iphone && !android;   // esIphone: js/app.js
  document.querySelectorAll("[data-movil]").forEach((el) => {
    el.hidden = !(ambos || (el.dataset.movil === "iphone" && iphone) || (el.dataset.movil === "android" && android));
  });
}

async function abrirVentanaMovil() {
  if (!codigoTarjeta) { mostrarAviso(aviso, "No hemos podido preparar tu tarjeta. Inténtalo de nuevo.", "error"); return; }
  const ventana = document.getElementById("ventana-movil");
  document.getElementById("movil-texto").textContent = textoFichaMedica();
  pasosSegunMovil();
  if (!ventana.open) ventana.showModal();
  const vista = document.getElementById("movil-vista");
  const guardar = document.getElementById("movil-guardar");
  if (codigoFondoMovil !== codigoTarjeta) {
    fondoMovil = null;
    if (urlFondoMovil) URL.revokeObjectURL(urlFondoMovil);
    urlFondoMovil = null; vista.removeAttribute("src"); vista.hidden = true;
  }
  guardar.disabled = !fondoMovil;
  guardar.textContent = "Guardar fondo de pantalla";
  if (!fondoMovil && !generandoFondoMovil) {
    const codigoActual = codigoTarjeta;
    generandoFondoMovil = true;
    try {
      const creado = await dibujarFondoMovil();
      if (!creado || codigoActual !== codigoTarjeta) throw Error();
      fondoMovil = creado; codigoFondoMovil = codigoActual;
      urlFondoMovil = URL.createObjectURL(fondoMovil);
      vista.src = urlFondoMovil; vista.hidden = false;
      guardar.disabled = false;
    } catch { guardar.textContent = "No disponible. Descarga el PDF"; }
    finally { generandoFondoMovil = false; }
  }
}

document.getElementById("boton-movil")?.addEventListener("click", abrirVentanaMovil);
document.getElementById("movil-guardar").addEventListener("click", guardarFondoMovil);
document.getElementById("movil-copiar").addEventListener("click", async (e) => {
  try { await navigator.clipboard.writeText(textoFichaMedica()); e.target.textContent = "✓ Copiado"; }
  catch (err) { e.target.textContent = "Mantén pulsado el texto para copiarlo"; }
  setTimeout(() => { e.target.textContent = "Copiar texto"; }, 2500);
});
document.getElementById("movil-pdf").addEventListener("click", () => document.getElementById("boton-pdf-tarjeta").click());

// Google Wallet: la función tarjeta-wallet firma la tarjeta y devuelve el enlace de Google
document.getElementById("movil-wallet")?.addEventListener("click", async (e) => {
  const boton = e.currentTarget;
  boton.disabled = true;
  const { data, error } = await bd.functions.invoke("tarjeta-wallet");
  boton.disabled = false;
  if (error || !data || !data.url) {
    return mostrarAviso(aviso, "No hemos podido preparar la tarjeta para Google Wallet. Inténtalo dentro de un rato.", "error");
  }
  location.href = data.url;
});
