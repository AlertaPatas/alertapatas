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
