/*
  app.js: hace que AlertaPatas se pueda instalar como una app en el móvil.
  Se carga en todas las páginas principales.
*/
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

// Android/Chrome avisa cuando la app se puede instalar: guardamos ese aviso
// para usarlo cuando la persona pulse nuestro botón "Instalar la app".
let avisoInstalar = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  avisoInstalar = e;
  document.dispatchEvent(new Event("app-instalable"));
});

function appYaInstalada() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}
function esIphone() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
async function instalarApp() {
  if (!avisoInstalar) return false;
  avisoInstalar.prompt();
  const { outcome } = await avisoInstalar.userChoice;
  avisoInstalar = null;
  return outcome === "accepted";
}

// ---------- Botones ⓘ: enseñan u ocultan una explicación al tocarlos ----------
// En el HTML: <button class="info" aria-controls="nota-x"> y <p id="nota-x" class="nota-info" hidden>
document.addEventListener("click", (e) => {
  const boton = e.target.closest(".info");
  if (!boton) return;
  e.preventDefault();   // si está dentro de una casilla, que no la marque
  const nota = document.getElementById(boton.getAttribute("aria-controls"));
  if (!nota) return;
  nota.hidden = !nota.hidden;
  boton.setAttribute("aria-expanded", String(!nota.hidden));
});
// Vuelve a esconder una explicación (p. ej. al abrir de nuevo una ventana)
function cerrarInfo(id) {
  const nota = document.getElementById(id);
  if (nota) nota.hidden = true;
  document.querySelectorAll('.info[aria-controls="' + id + '"]').forEach((b) => b.setAttribute("aria-expanded", "false"));
}
