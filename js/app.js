/*
  app.js: hace que AlertaPatas se pueda instalar como una app en el móvil.
  Se carga en todas las páginas principales.
*/
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}
// Cierra en este aparato las notificaciones que ya no dicen la verdad
async function quitarNotificaciones(sobra) {
  try {
    const registro = await navigator.serviceWorker?.getRegistration();
    (await registro?.getNotifications() || []).filter(sobra).forEach(n => n.close());
  } catch { /* el navegador no lo permite */ }
}

// Android/Chrome avisa cuando la app se puede instalar: guardamos ese aviso
// para usarlo cuando la persona pulse nuestro botón "Instalar la app".
let avisoInstalar = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  avisoInstalar = e;
  document.dispatchEvent(new Event("app-instalable"));
});

let instalacionConfirmada = false;
window.addEventListener("appinstalled", () => {
  instalacionConfirmada = true; avisoInstalar = null;
  document.dispatchEvent(new Event("app-instalable"));
});

function appYaInstalada() {
  return instalacionConfirmada || window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}
function esIphone() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
async function instalarApp() {
  if (!avisoInstalar) return false;
  const solicitud = avisoInstalar;
  avisoInstalar = null;
  document.dispatchEvent(new Event("app-instalable"));
  try {
    await solicitud.prompt();
    const { outcome } = await solicitud.userChoice;
    return outcome === "accepted";
  } catch { return false; }
}

// Mostrar contraseña es una acción visual, no modifica el formulario.
document.querySelectorAll("[data-ver-contrasena]").forEach(boton => {
  const campo = document.getElementById(boton.dataset.verContrasena);
  if (!campo) return;
  boton.addEventListener("click", () => {
    const visible = campo.type === "password";
    campo.type = visible ? "text" : "password";
    boton.textContent = visible ? "Ocultar contraseña" : "Mostrar contraseña";
  });
});

// ---------- Invitaciones: alertapatas.es/?r=CODIGO (js/invitar.js, SQL 23) ----------
// Se guarda en el aparato para apuntarlo cuando la persona cree su cuenta y entre.
(function () {
  const r = new URLSearchParams(location.search).get("r");
  if (r && /^[A-Za-z0-9]{4,16}$/.test(r)) {
    try { localStorage.setItem("alertapatas-invitado-por", r.toUpperCase()); } catch (e) { /* sin guardar */ }
  }
})();

// ---------- Textos de ejemplo (placeholder) siempre enteros ----------
// En el móvil, una caja de texto estrecha cortaba el ejemplo. Cada caja grande crece
// lo justo para que se lea entero (se recalcula al girar el móvil o abrir una ventana).
function ajustarEjemplos() {
  document.querySelectorAll("textarea[placeholder]").forEach((caja) => {
    if (!caja.offsetParent || caja.value) return;   // oculta o ya escrita: nada que hacer
    caja.style.minHeight = "";
    caja.value = caja.placeholder;
    const alto = caja.scrollHeight + (caja.offsetHeight - caja.clientHeight);
    caja.value = "";
    if (alto > caja.offsetHeight) caja.style.minHeight = alto + "px";
  });
}
window.addEventListener("load", ajustarEjemplos);
window.addEventListener("resize", ajustarEjemplos);
document.addEventListener("toggle", ajustarEjemplos, true);   // desplegables y ventanas que se abren
document.addEventListener("click", () => setTimeout(ajustarEjemplos, 50));   // apartados que aparecen al tocar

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
    o pulsa un botón de dentro (p. ej./), el formulario queda «con cambios».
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
      vigilarCambios(hay, guardar)  si la página sabe por su cuenta si hay algo sin guardar (panel admin):
                              hay() dice si hay cambios; guardar() los guarda («Guardar y continuar»).
  · Abrir un menú (.quien) no es un cambio, y si las casillas vuelven a quedar como estaban, tampoco.
  · form.reset() también lo deja «sin cambios».
*/
const formulariosConCambios = new Set();
const cambiadosPorCodigo = new WeakSet();   // con cambios que no están en sus casillas (fotos, mapa, filas añadidas): solo se limpian al guardar
const alEmpezar = new WeakMap();            // cómo estaban las casillas antes de tocarlas
const casillasDe = (form) => JSON.stringify([...form.elements].filter((c) => !["BUTTON", "FIELDSET", "OUTPUT"].includes(c.nodeName) && c.type !== "file")
  .map((c) => c.type === "checkbox" || c.type === "radio" ? c.checked : c.value));
function recordarCasillas(e) {
  const form = e.target.form || e.target.closest?.("form");
  if (formularioVigilado(form) && !formulariosConCambios.has(form)) alEmpezar.set(form, casillasDe(form));
}
document.addEventListener("focusin", recordarCasillas, true);
document.addEventListener("pointerdown", recordarCasillas, true);
const otrosVigilantes = [];
let saliendoSinGuardar = false;   // ya ha elegido «Salir sin guardar»: no volver a preguntar

function formularioVigilado(form) {
  return form && form.nodeName === "FORM" && !form.closest("[data-sin-aviso]");
}
function marcarCambios(form) {
  if (!formularioVigilado(form)) return;
  cambiadosPorCodigo.add(form);
  anotarCambios(form);
}
function anotarCambios(form) {
  formulariosConCambios.add(form);
  form.classList.add("con-cambios");   // la ficha deja «Guardar» a la vista (estilos.css)
}
function cambiosGuardados(form) {
  formulariosConCambios.delete(form);
  if (form) { cambiadosPorCodigo.delete(form); alEmpezar.delete(form); }
  form?.classList?.remove("con-cambios");
}
function vigilarCambios(hay, guardar) {
  otrosVigilantes.push({ hay, guardar });
}
// ¿Hay algo sin guardar? (ids: solo en esos formularios; sin ids: en toda la página)
function hayCambiosSinGuardar(ids) {
  const formularios = [...formulariosConCambios].filter((f) => f.isConnected && (!ids || ids.includes(f.id)));
  if (formularios.length) return true;
  return !ids && otrosVigilantes.some((v) => { try { return v.hay(); } catch { return false; } });
}

// 1. Escribir, elegir o marcar algo dentro de un formulario
function alCambiarCampo(e) {
  if (!e.isTrusted || !e.target.closest) return;   // solo lo que hace la persona, no nuestro código
  if (e.target.closest("[data-sin-aviso]")) return;
  const form = e.target.form || e.target.closest("form");
  if (!formularioVigilado(form)) return;
  if (e.target.type === "file") return marcarCambios(form);
  revisarCambios(form);
}
// Si todo vuelve a estar como al principio, no hay nada que perder
function revisarCambios(form) {
  if (!cambiadosPorCodigo.has(form) && alEmpezar.get(form) === casillasDe(form)) {
    formulariosConCambios.delete(form);
    form.classList.remove("con-cambios");
  } else anotarCambios(form);
}
document.addEventListener("input", alCambiarCampo, true);
document.addEventListener("change", alCambiarCampo, true);
document.addEventListener("reset", (e) => cambiosGuardados(e.target), true);

// 2. Pulsar un botón de dentro de un formulario que cambia algo (, quitar foto, añadir dato…)
document.addEventListener("click", (e) => {
  if (!e.isTrusted || !e.target.closest) return;
  const boton = e.target.closest("button");
  if (!boton || !boton.form || boton.type === "submit") return;
  if (boton.matches(".info, .quien, [data-sin-cambios], [data-descarta]") || boton.closest("[data-sin-aviso]")) return;
  marcarCambios(boton.form);
}, true);

// 3. Antes de perder los cambios, preguntamos con una ventana de AlertaPatas:
//    «Guardar y continuar», «Salir sin guardar» o ✕ (también Esc o tocar fuera) para seguir editando.
function ventanaSinGuardar() {
  let ventana = document.getElementById("ventana-sin-guardar");
  if (ventana) return ventana;
  ventana = document.createElement("dialog");
  ventana.id = "ventana-sin-guardar";
  ventana.className = "ventana";
  ventana.innerHTML =
    '<div class="formulario">' +
      '<button type="button" value="seguir" class="ventana__cerrar" aria-label="Seguir editando" title="Seguir editando">✕</button>' +
      "<h2>Tienes cambios sin guardar</h2>" +
      "<p>Si sales sin guardar, se perderán.</p>" +
      '<div class="botones">' +
        '<button type="button" value="guardar" class="boton boton--pequeno">Guardar y continuar</button>' +
        '<button type="button" value="salir" class="boton boton--pequeno boton--secundario">Salir sin guardar</button>' +
      "</div>" +
    "</div>";
  document.body.append(ventana);
  return ventana;
}

// Devuelve "guardado", "salir" o "seguir". guardar(): intenta guardar y dice si ha ido bien.
function preguntarSiSalir(guardar) {
  const ventana = ventanaSinGuardar();
  if (typeof ventana.showModal !== "function") {   // navegadores muy antiguos
    return Promise.resolve(confirm("Tienes cambios sin guardar. Si sales ahora, se perderán.\n\n¿Salir sin guardar?") ? "salir" : "seguir");
  }
  const botones = ventana.querySelectorAll("button");
  const botonGuardar = ventana.querySelector('[value="guardar"]');
  return new Promise((resolver) => {
    let guardando = false;
    const terminar = (respuesta) => { ventana.close(); resolver(respuesta); };
    ventana.onclick = async (e) => {
      if (guardando) return;
      if (e.target === ventana) return terminar("seguir");   // ha tocado fuera de la ventana
      const boton = e.target.closest("button");
      if (!boton) return;
      if (boton.value !== "guardar") return terminar(boton.value);
      guardando = true;
      botones.forEach((b) => (b.disabled = true));
      botonGuardar.textContent = "Guardando…";
      const bien = await guardar();
      guardando = false;
      botones.forEach((b) => (b.disabled = false));
      botonGuardar.textContent = "Guardar y continuar";
      // Si algo ha fallado, se queda donde estaba y ve el mensaje de error de la página
      terminar(bien ? "guardado" : "seguir");
    };
    ventana.oncancel = (e) => {   // tecla Esc
      e.preventDefault();
      if (!guardando) terminar("seguir");
    };
    ventana.showModal();
  });
}

// «Guardar y continuar»: pulsamos por la persona el botón de guardar de cada formulario con
// cambios y esperamos a que se guarde (cambiosGuardados) o a que salga un mensaje de error.
function esperar(comprobar, maximo = 30000) {
  return new Promise((resolver) => {
    const inicio = Date.now();
    (function mirar() {
      const r = comprobar();
      if (r !== null) return resolver(r);
      if (Date.now() - inicio > maximo) return resolver(false);
      setTimeout(mirar, 150);
    })();
  });
}
function erroresALaVista() {
  return new Map([...document.querySelectorAll(".aviso--error")]
    .filter((a) => !a.hidden && a.offsetParent !== null).map((a) => [a, a.textContent]));
}
function hayErrorNuevo(antes) {
  return [...erroresALaVista()].some(([a, texto]) => antes.get(a) !== texto);
}
async function guardarFormulario(form) {
  if (!form.checkValidity()) {   // falta algo obligatorio: lo enseñamos al cerrar la ventana
    setTimeout(() => form.reportValidity(), 50);
    return false;
  }
  const antes = erroresALaVista();
  if (form.requestSubmit) form.requestSubmit();
  else { const b = form.querySelector('[type="submit"]'); if (b) b.click(); else return false; }
  return esperar(() => (!formulariosConCambios.has(form) ? true : hayErrorNuevo(antes) ? false : null));
}
async function guardarCambios(ids) {
  const formularios = [...formulariosConCambios].filter((f) => f.isConnected && (!ids || ids.includes(f.id)));
  for (const form of formularios) {
    if (!(await guardarFormulario(form))) return false;
  }
  if (!ids) {
    for (const v of otrosVigilantes) {
      if (!v.hay()) continue;
      if (!v.guardar) return false;
      const antes = erroresALaVista();
      v.guardar();
      if (!(await esperar(() => (!v.hay() ? true : hayErrorNuevo(antes) ? false : null)))) return false;
    }
  }
  return true;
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
  if (e.target.closest("#ventana-sin-guardar")) return;
  const accion = e.target.closest("a[href], [data-descarta], #boton-idioma");   // la banderita recarga la página
  if (!accion) return;
  const esEnlace = accion.matches("a[href]");
  if (esEnlace && !enlaceQueSale(accion, e)) return;
  const ids = !esEnlace && accion.dataset.descarta ? accion.dataset.descarta.split(/\s+/) : null;
  if (!hayCambiosSinGuardar(ids)) return;

  // Paramos el clic, preguntamos, y si guarda o quiere salir lo repetimos
  e.preventDefault();
  e.stopImmediatePropagation();
  preguntarSiSalir(() => guardarCambios(ids)).then((respuesta) => {
    if (respuesta === "seguir") return;
    if (esEnlace) { saliendoSinGuardar = true; location.href = accion.href; return; }
    if (respuesta === "salir" && ids) ids.forEach((id) => {
      const form = document.getElementById(id);
      if (!form || !formulariosConCambios.has(form)) return;
      cambiosGuardados(form);
      form.dispatchEvent(new Event("cambios-descartados"));
    });
    else if (respuesta === "salir") {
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

/* Todo lo que se despliega (preguntas, secciones, contactos…) se abre y se cierra deslizándose, sin saltos.
   El mismo tiempo y la misma curva que plegarAlBorrar (js/conexion.js). Si se pulsa a mitad, da la vuelta desde donde está.
   caja: lo que crece · titulo: lo que queda siempre a la vista · poner(si): enseña o esconde el contenido. */
function deslizarPlegable(caja, titulo, abierta, poner) {
  const abrir = !abierta || "cerrando" in caja.dataset;
  if (!caja.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return poner(abrir);
  const contenido = () => [...caja.children].filter((x) => x !== titulo);
  const desde = caja.offsetHeight, visto = abierta && contenido()[0] ? getComputedStyle(contenido()[0]).opacity : 0;
  caja.enMarcha?.forEach((a) => a.cancel());
  // data-cerrando: la caja ya tiene los márgenes de cerrada, aunque el contenido se vea un momento más (estilos.css)
  if (abrir) { delete caja.dataset.cerrando; poner(true); } else caja.dataset.cerrando = "";
  const suyo = getComputedStyle(caja);
  const hasta = abrir ? caja.offsetHeight : titulo.offsetHeight + caja.offsetHeight - caja.clientHeight + parseFloat(suyo.paddingTop) + parseFloat(suyo.paddingBottom);
  const opciones = { duration: 320, easing: "cubic-bezier(.3, 0, .1, 1)", fill: "forwards" };
  caja.style.overflow = "hidden";
  const altura = caja.animate([{ height: desde + "px" }, { height: hasta + "px" }], opciones);
  const marcha = caja.enMarcha = [altura, ...contenido().map((x) => x.animate([{ opacity: visto }, { opacity: abrir ? getComputedStyle(x).opacity : 0 }], { ...opciones, duration: abrir ? 320 : 200 }))];
  altura.onfinish = () => {
    if (!abrir) { poner(false); delete caja.dataset.cerrando; }
    caja.style.overflow = "";
    marcha.forEach((a) => a.cancel());
  };
}
// Lo de dentro ha cambiado con la caja abierta (p. ej. al llegar una consulta): crece desde donde estaba
function ajustarPlegable(caja, desde) {
  if (!caja.animate || !caja.open || "cerrando" in caja.dataset || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const [anterior, ...resto] = caja.style.overflow ? caja.enMarcha : [];   // si aún se está abriendo, sigue desde ahí
  anterior?.cancel();
  caja.style.overflow = "hidden";
  const altura = caja.animate([{ height: desde + "px" }, { height: caja.offsetHeight + "px" }], { duration: 320, easing: "cubic-bezier(.3, 0, .1, 1)" });
  const marcha = caja.enMarcha = [altura, ...resto];
  altura.onfinish = () => { caja.style.overflow = ""; marcha.forEach((a) => a.cancel()); };
}
document.addEventListener("click", (e) => {
  const titulo = e.target.closest?.("details > summary");
  if (!titulo || e.defaultPrevented || e.target.closest("a, button, input, select, label")) return;
  e.preventDefault();
  const caja = titulo.parentElement;
  deslizarPlegable(caja, titulo, caja.open, (si) => { if (si) caja.alAbrir?.(); caja.open = si; });   // alAbrir: lo que se crea al abrir (js/avisos.js)
});
