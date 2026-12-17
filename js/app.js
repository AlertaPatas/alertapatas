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

// ---------- Aviso de cambios sin guardar ----------
/*
  Si alguien ha escrito o cambiado algo en un formulario y todavía no lo ha guardado,
  le preguntamos antes de que lo pierda: al cerrar la pestaña o recargar, al ir a otra
  página de la web o al pulsar un botón que borra lo que no está guardado («Cancelar»…).

  Cómo se usa:
  · Todos los <form> se vigilan solos: en cuanto la persona escribe, marca una casilla
    o pulsa un botón de dentro (p. ej. 🌍/🔒), el formulario queda «con cambios».
  · En el HTML:
      data-sin-aviso      en un <form>: no vigilarlo (p. ej. el de entrar con tu contraseña).
      data-sin-cambios    en un botón de un formulario: pulsarlo no cuenta como cambio.
      data-descarta="x y" en un botón que tira lo no guardado de los formularios con id «x» e «y»
                          (p. ej. «Cancelar»). Sin valor = el de todos (p. ej. «Cerrar sesión»).
                          Si elige «Salir sin guardar», cada formulario recibe el evento
                          «cambios-descartados», para que la página vuelva a poner lo guardado.
  · En el JS:
      cambiosGuardados(form)  cuando se ha guardado bien (o se ha vuelto a cargar de la base de datos).
      marcarCambios(form)     para cambios que no son escribir ni pulsar (p. ej. mover un punto en el mapa).
      vigilarCambios(fn)      si la página sabe por su cuenta si hay algo sin guardar (panel admin).
  · form.reset() también lo deja «sin cambios».
*/
const formulariosConCambios = new Set();
const otrosVigilantes = [];
let saliendoSinGuardar = false;   // ya ha elegido «Salir sin guardar»: no volver a preguntar

function formularioVigilado(form) {
  return form && form.nodeName === "FORM" && !form.closest("[data-sin-aviso]");
}
function marcarCambios(form) {
  if (formularioVigilado(form)) formulariosConCambios.add(form);
}
function cambiosGuardados(form) {
  formulariosConCambios.delete(form);
}
function vigilarCambios(fn) {
  otrosVigilantes.push(fn);
}
// ¿Hay algo sin guardar? (ids: solo en esos formularios; sin ids: en toda la página)
function hayCambiosSinGuardar(ids) {
  const formularios = [...formulariosConCambios].filter((f) => f.isConnected && (!ids || ids.includes(f.id)));
  if (formularios.length) return true;
  return !ids && otrosVigilantes.some((fn) => { try { return fn(); } catch { return false; } });
}

// 1. Escribir, elegir o marcar algo dentro de un formulario
function alCambiarCampo(e) {
  if (!e.isTrusted || !e.target.closest) return;   // solo lo que hace la persona, no nuestro código
  if (e.target.closest("[data-sin-aviso]")) return;
  marcarCambios(e.target.form || e.target.closest("form"));
}
document.addEventListener("input", alCambiarCampo, true);
document.addEventListener("change", alCambiarCampo, true);
document.addEventListener("reset", (e) => cambiosGuardados(e.target), true);

// 2. Pulsar un botón de dentro de un formulario que cambia algo (🌍/🔒, quitar foto, añadir dato…)
document.addEventListener("click", (e) => {
  if (!e.isTrusted || !e.target.closest) return;
  const boton = e.target.closest("button");
  if (!boton || !boton.form || boton.type === "submit") return;
  if (boton.matches(".info, [data-sin-cambios], [data-descarta]")) return;
  marcarCambios(boton.form);
}, true);

// 3. Antes de perder los cambios, preguntamos con una ventana de AlertaPatas
function preguntarSiSalir() {
  let ventana = document.getElementById("ventana-sin-guardar");
  if (!ventana) {
    ventana = document.createElement("dialog");
    ventana.id = "ventana-sin-guardar";
    ventana.className = "ventana";
    ventana.innerHTML =
      '<form method="dialog" class="formulario" data-sin-aviso>' +
        "<h2>✋ Tienes cambios sin guardar</h2>" +
        "<p>Si sales ahora, se perderán.</p>" +
        '<div class="botones">' +
          '<button value="seguir" class="boton" autofocus>Seguir editando</button>' +
          '<button value="salir" class="boton boton--secundario">Salir sin guardar</button>' +
        "</div>" +
      "</form>";
    document.body.append(ventana);
  }
  if (typeof ventana.showModal !== "function") {   // navegadores muy antiguos
    return Promise.resolve(confirm("Tienes cambios sin guardar. Si sales ahora, se perderán.\n\n¿Salir sin guardar?"));
  }
  return new Promise((resolver) => {
    ventana.returnValue = "seguir";   // si la cierra con Esc, sigue editando
    ventana.addEventListener("close", () => resolver(ventana.returnValue === "salir"), { once: true });
    ventana.showModal();
  });
}

// ¿Este enlace saca a la persona de la página (en la misma pestaña)?
function enlaceQueSale(enlace, e) {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return false;   // abre otra pestaña
  if ((enlace.target && enlace.target !== "_self") || enlace.hasAttribute("download")) return false;
  const destino = new URL(enlace.href, location.href);
  if (!/^https?:$/.test(destino.protocol)) return false;   // tel:, mailto:, whatsapp:…
  const mismaPagina = destino.origin === location.origin && destino.pathname === location.pathname && destino.search === location.search;
  return !(mismaPagina && destino.hash);   // un salto dentro de la misma página no pierde nada
}

let repitiendoClic = false;
window.addEventListener("click", (e) => {
  if (repitiendoClic || saliendoSinGuardar || !e.target.closest) return;
  const accion = e.target.closest("a[href], [data-descarta], #boton-idioma");   // la banderita recarga la página
  if (!accion) return;
  const esEnlace = accion.matches("a[href]");
  if (esEnlace && !enlaceQueSale(accion, e)) return;
  const ids = !esEnlace && accion.dataset.descarta ? accion.dataset.descarta.split(/\s+/) : null;
  if (!hayCambiosSinGuardar(ids)) return;

  // Paramos el clic, preguntamos, y si quiere salir lo repetimos
  e.preventDefault();
  e.stopImmediatePropagation();
  preguntarSiSalir().then((salir) => {
    if (!salir) return;
    if (esEnlace) { saliendoSinGuardar = true; location.href = accion.href; return; }
    if (ids) ids.forEach((id) => {
      const form = document.getElementById(id);
      if (!form || !formulariosConCambios.has(form)) return;
      cambiosGuardados(form);
      form.dispatchEvent(new Event("cambios-descartados"));
    });
    else {
      formulariosConCambios.clear();
      // Por si el botón recarga o cambia de página (banderita, cerrar sesión): sin segundo aviso
      saliendoSinGuardar = true;
      setTimeout(() => (saliendoSinGuardar = false), 2000);
    }
    repitiendoClic = true;
    try { accion.click(); } finally { repitiendoClic = false; }
  });
}, true);

// 4. Cerrar la pestaña, recargar o volver atrás: el navegador enseña su propio aviso
// (el texto lo pone el navegador, no se puede cambiar)
window.addEventListener("beforeunload", (e) => {
  if (saliendoSinGuardar || !hayCambiosSinGuardar()) return;
  e.preventDefault();
  e.returnValue = "";
});
// Si vuelve a esta página con el botón «atrás», volvemos a vigilar
window.addEventListener("pageshow", (e) => { if (e.persisted) saliendoSinGuardar = false; });
