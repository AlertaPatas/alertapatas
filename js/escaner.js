/* «Añadir al kit»: lee con la cámara el QR de una pieza comprada, sin salir de Mi cuenta.
   La imagen se mira en el propio móvil: no se guarda ni se envía. */
const ventanaEscaner = document.getElementById("ventana-escaner"), videoEscaner = document.getElementById("escaner-video"),
  avisoEscaner = document.getElementById("escaner-aviso");
let turnoEscaner = 0, camaraEscaner = null, ultimoQR = "";

// El código de un QR de AlertaPatas (/p/, /t/ y /c/, también en mayúsculas), o null si es de otra cosa
function codigoDeQR(texto) {
  let u;
  try { u = new URL(texto); } catch { return null; }
  // Las piezas llevan siempre alertapatas.es, aunque se mire desde una copia de la web
  if (!/^https?:$/.test(u.protocol) || !(/(^|\.)alertapatas\.es$/.test(u.hostname) || u.hostname === location.hostname)) return null;
  const codigo = /^\/[ptc]\/([a-z0-9]{1,16})\/?$/i.exec(u.pathname)?.[1] || (/^\/activar(\.html)?$/i.test(u.pathname) && /^[a-z0-9]{1,16}$/i.exec(u.searchParams.get("c") || "")?.[0]);
  return codigo ? codigo.toUpperCase() : null;
}
function decirEscaner(texto, tipo) {
  if (texto) mostrarAviso(avisoEscaner, texto, tipo); else avisoEscaner.hidden = true;
}
function cargarLectorQR() {
  if (window.jsQR) return Promise.resolve();
  return new Promise((bien, mal) => {
    const s = document.createElement("script");
    s.src = "/js/jsqr.min.js"; s.onload = bien; s.onerror = () => { s.remove(); mal(Error("lector")); };
    document.head.append(s);
  });
}
function apagarCamara() {
  turnoEscaner++;
  camaraEscaner?.getTracks().forEach(t => t.stop());
  camaraEscaner = videoEscaner.srcObject = null;
  ventanaEscaner.classList.remove("con-camara");
}
async function encenderCamara() {
  apagarCamara();
  const turno = turnoEscaner;
  ultimoQR = ""; decirEscaner("");
  ventanaEscaner.classList.remove("sin-camara");
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw Error("sin cámara");
    const [camara] = await Promise.all([
      navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } })
        .then(c => { if (turno !== turnoEscaner) c.getTracks().forEach(t => t.stop()); else camaraEscaner = c; return c; }),
      cargarLectorQR(),
    ]);
    if (turno !== turnoEscaner) return;   // se cerró mientras se pedía permiso
    videoEscaner.srcObject = camara;
    await videoEscaner.play();
    if (turno !== turnoEscaner) return;
    ventanaEscaner.classList.add("con-camara");
    buscarQR(turno);
  } catch (error) {
    if (turno !== turnoEscaner) return;
    apagarCamara();
    ventanaEscaner.classList.add("sin-camara");
    document.getElementById("escaner-a-mano").open = true;
    decirEscaner(error?.name === "NotAllowedError" ? "No hay permiso para usar la cámara. Puedes darlo en los ajustes del móvil o escribir el código." : "No hemos podido abrir la cámara. Escribe el código.", "error");
  }
}
// Mira el cuadrado que se ve en pantalla, unas seis veces por segundo
const lienzoEscaner = document.createElement("canvas");
async function buscarQR(turno) {
  if (turno !== turnoEscaner) return;
  const ancho = videoEscaner.videoWidth, alto = videoEscaner.videoHeight, lado = Math.min(ancho, alto);
  if (lado && videoEscaner.readyState >= 2) {
    const m = lienzoEscaner.width = lienzoEscaner.height = Math.min(lado, 640), c = lienzoEscaner.getContext("2d", { willReadFrequently: true });
    c.drawImage(videoEscaner, (ancho - lado) / 2, (alto - lado) / 2, lado, lado, 0, 0, m, m);
    const texto = jsQR(c.getImageData(0, 0, m, m).data, m, m)?.data;
    if (texto && texto !== ultimoQR) {
      ultimoQR = texto;
      if (await atenderQR(texto, turno)) return;
    }
  }
  setTimeout(() => buscarQR(turno), 160);
}
// true: se va a añadir. false: ese no sirve y se sigue mirando
async function atenderQR(texto, turno) {
  const codigo = codigoDeQR(texto);
  if (!codigo) { decirEscaner("Ese QR no es de AlertaPatas."); return false; }
  if (productosFisicos.some(p => p.codigo === codigo && !p.revocado_en && !p.liberado_en)) { decirEscaner("Esa pieza ya está en tu kit."); return false; }
  decirEscaner("QR leído. Un momento…");
  let estado = {};
  try {
    const { data, error } = await bd.rpc("estado_codigo", { p_codigo: codigo });
    if (!error) estado = data;
  } catch { /* la página siguiente lo vuelve a comprobar y lo explica */ }
  if (turno !== turnoEscaner) return true;
  if (!estado) { decirEscaner("Ese QR es de algo impreso, no del Kit AlertaPatas. No hace falta añadirlo."); return false; }
  apagarCamara();
  location.assign("/activar.html?c=" + encodeURIComponent(codigo));
  return true;
}
document.getElementById("anadir-al-kit").addEventListener("click", () => {
  document.getElementById("escaner-a-mano").open = false;
  document.getElementById("aviso-codigo-kit").textContent = "";
  ventanaEscaner.showModal();
  encenderCamara();
});
document.getElementById("escaner-cancelar").addEventListener("click", () => ventanaEscaner.close());
ventanaEscaner.addEventListener("close", apagarCamara);
// Al salir de la web la cámara se apaga; al volver, se enciende otra vez
document.addEventListener("visibilitychange", () => {
  if (!ventanaEscaner.open) return;
  if (document.hidden) apagarCamara(); else if (!ventanaEscaner.classList.contains("sin-camara")) encenderCamara();
});
window.addEventListener("pagehide", apagarCamara);
window.addEventListener("pageshow", e => { if (e.persisted && ventanaEscaner.open) ventanaEscaner.close(); });
