/*
  casas.js: un cartel por casa, para quien tiene más de una (SQL 81).
  Con una sola casa no se ve nada de esto, salvo «+ Añadir cartel para otra casa».
  «casas» y «casaActual» están en js/mi-cuenta.js: el resto de Kit trabaja siempre con la casa elegida.
*/
const MAX_CASAS = 5;
let casasListas = false;              // sin comprobar cuáles hay, no se ofrece añadir
let cartelesDeCasa = new Map();       // código del cartel físico → id de su casa
let cartelesSinCasa = new Set();      // volvieron a funcionar y su casa ya no existe: hay que elegir otra (SQL 86)
const casaDelCartel = codigo => cartelesSinCasa.has(codigo) ? null : casas.find(c => c.id === cartelesDeCasa.get(codigo)) || casas[0];

async function cargarCasas() {
  const cuenta = usuarioId;
  try {
    const [primera, otras, carteles] = await Promise.all([
      bd.from("propietarios").select("cartel_nombre").eq("id", cuenta).single(),
      bd.from("casas_v2").select("id, nombre, mascotas, codigo").order("creada_en").order("id"),
      bd.from("codigos_fisicos").select("codigo, casa_id, casa_pendiente").eq("tipo", "cartel"),
    ]);
    const error = primera.error || otras.error || carteles.error;
    if (error) throw error;
    if (cuenta !== usuarioId) return;
    casas[0].nombre = primera.data.cartel_nombre;
    casas = [casas[0], ...(otras.data || [])];
    cartelesDeCasa = new Map((carteles.data || []).filter(c => c.casa_id).map(c => [c.codigo, c.casa_id]));
    cartelesSinCasa = new Set((carteles.data || []).filter(c => c.casa_pendiente).map(c => c.codigo));
    casasListas = true;
  } catch { casasListas = false; }
  elegirCasa(casaActual.id);
}
// Al cambiar las casas. abrir: la fila que tiene que quedar abierta
function elegirCasa(id, abrir) {
  casaActual = casas.find(c => c.id === id) || casas[0];
  estadoMascotasCartel.textContent = "";
  pintarCasas(abrir); pintarMascotasCartel();
  actualizarPlan();
  actualizarVistaCartel();
}
// Al abrir otra fila: las filas siguen siendo las mismas
function verCasa(casa) {
  casaActual = casa;
  estadoMascotasCartel.textContent = estadoCartelQr.textContent = "";
  pintarBotonesCasa(); pintarMascotasCartel();
  actualizarVistaCartel();
}
function opcionCasa(tipo, name, valor, marcada, texto) {
  const label = document.createElement("label"), input = document.createElement("input"), span = document.createElement("span");
  Object.assign(input, { type: tipo, name, value: valor, checked: marcada });
  span.textContent = texto;
  label.append(input, span);
  return label;
}
const textoDescargarCartel = () => "Descargar cartel (PDF)";
const claveCasa = casa => casa.id || "primera";
function pintarBotonesCasa() {
  const varias = casas.length > 1, anadir = document.getElementById("anadir-casa");
  document.getElementById("nota-cartel-casas").hidden = !varias;
  anadir.hidden = !casasListas || casas.length >= MAX_CASAS;
  anadir.textContent = varias ? "+ Añadir otra casa" : "+ Añadir cartel para otra casa";
  if (!botonCartelPdf.disabled) botonCartelPdf.textContent = textoDescargarCartel();
}
function pintarCasas(abrir) {
  const caja = document.getElementById("casas-cartel"), abierta = abrir ?? [...caja.children].find(f => f.open)?.dataset.casa;
  aparcarCartel();
  caja.replaceChildren(...(casas.length > 1 ? casas : []).map(c => {
    const { fila, enlaces } = filaKit({ clave: "casa-" + claveCasa(c), icono: "i-casa", nombre: c.nombre, estado: "", abierta: claveCasa(c) === abierta });
    prepararFilaCasa(fila, c, enlaces);
    enlaces.remove();
    return fila;
  }));
  ponerEstadoDeCasas();
  pintarBotonesCasa();
  pintarVinculosKit();   // y colocarCartel
}
// Comprado o para imprimir, sin abrir la fila. No decimos «impreso»: la web no sabe si se llegó a imprimir.
function ponerEstadoDeCasas() {
  const poner = (nota, casa, sin) => {
    const comprado = cartelesDeLaCasa(casa).length > 0;   // js/mi-cuenta.js
    nota.textContent = comprado ? "Cartel AlertaPatas" : sin;
    nota.classList.toggle("kit-estado--si", comprado);
  };
  if (casas.length < 2) return poner(document.getElementById("kit-cartel-estado"), casas[0], resumenCartelSuelto());
  document.getElementById("kit-cartel-estado").classList.remove("kit-estado--si");
  for (const fila of document.querySelectorAll("#casas-cartel > [data-casa]")) {
    const casa = casas.find(c => claveCasa(c) === fila.dataset.casa);
    if (casa) poner(fila.querySelector(".kit-estado"), casa, "Cartel para imprimir");
  }
}

// El bloque del cartel (mascotas, qué se ve, tamaño, descarga) es uno solo y va dentro de la fila que está abierta
const PIEZAS_CARTEL = ["cartel-ajustes", "carteles-comprados", "cartel-imprimir", "casa-acciones"];
let focoCartel = null;   // al moverlo se pierde
function moverCartel(id, sitio) {
  const pieza = document.getElementById(id), foco = document.activeElement;
  if (pieza.parentElement === sitio) return;
  if (pieza.contains(foco)) focoCartel = foco;
  sitio.append(pieza);
}
function aparcarCartel() { for (const id of PIEZAS_CARTEL) moverCartel(id, document.getElementById("cartel-suelto")); }
function colocarCartel(abriendo) {
  const varias = casas.length > 1, suelto = document.getElementById("cartel-suelto");
  const fila = abriendo || [...document.getElementById("casas-cartel").children].find(f => f.open && f.dataset.casa && !("cerrando" in f.dataset));
  const sitio = fila?.querySelector(".casa-cuerpo") || suelto, casa = fila && casas.find(c => claveCasa(c) === fila.dataset.casa);
  if (sitio !== suelto || ![...suelto.children].length) aparcarCartel();   // para que entren siempre en el mismo orden
  for (const id of PIEZAS_CARTEL) moverCartel(id, sitio);
  for (const id of ["cartel-ajustes", "cartel-imprimir"]) document.getElementById(id).hidden = !mascotas.length;
  document.getElementById("casa-acciones").hidden = !varias;
  suelto.hidden = varias;
  focoCartel?.focus({ preventScroll: true }); focoCartel = null;
  if (casa && casa !== casaActual) verCasa(casa);
  const comprados = pintarCartelesDeCasa();   // js/mi-cuenta.js
  ponerEstadoDeCasas();
  document.getElementById("eliminar-casa").hidden = !casaActual.id || comprados;   // con un cartel comprado dentro no se puede eliminar
}
function prepararFilaCasa(fila, casa, enlaces) {
  const cuerpo = document.createElement("div");
  cuerpo.className = "casa-cuerpo";
  fila.dataset.casa = claveCasa(casa);
  enlaces.before(cuerpo);
  // Antes de que se despliegue (js/app.js): se cierra la otra y entra su contenido, sin que la fila pulsada se mueva de sitio
  fila.querySelector("summary").addEventListener("click", e => {
    if (fila.open && !("cerrando" in fila.dataset)) return;
    if (guardandoCartel || rotacionEnCurso) return e.preventDefault();
    const estaba = fila.getBoundingClientRect().top, hermanas = [...fila.parentElement.children].filter(f => f !== fila && f.open);
    fila.querySelector(".casa-copia")?.remove();
    for (const otra of hermanas) if (!("cerrando" in otra.dataset)) {
      // Lo de dentro se va a la fila nueva: mientras se pliega, se ve una copia
      const suyo = otra.querySelector(".casa-cuerpo"), copia = suyo.cloneNode(true);
      copia.className += " casa-copia"; copia.inert = true;
      copia.querySelectorAll("[id], [name], [for]").forEach(n => { n.removeAttribute("id"); n.removeAttribute("name"); n.removeAttribute("for"); });
      suyo.after(copia);
    }
    colocarCartel(fila);
    const quieta = () => window.scrollBy({ top: fila.getBoundingClientRect().top - estaba, behavior: "instant" });
    for (const otra of hermanas) if (!("cerrando" in otra.dataset))
      deslizarPlegable(otra, otra.querySelector("summary"), true, si => { otra.open = si; if (!si) otra.querySelector(".casa-copia")?.remove(); quieta(); });   // js/app.js
    // La fila pulsada no se mueve de sitio mientras se pliega la de arriba
    (function seguir() {
      quieta();
      if (hermanas.some(f => "cerrando" in f.dataset) && fila.isConnected) requestAnimationFrame(seguir);
    })();
  });
}

// A qué casa pertenece cada cartel físico
function selectorCasa(p) {
  const label = document.createElement("label"), select = document.createElement("select"), actual = casaDelCartel(p.codigo);
  label.className = "casa-del-cartel";
  label.append("¿En qué casa está?", select);
  if (!actual) { select.add(new Option("Elige una casa", "", true, true)); select.options[0].disabled = true; }
  casas.forEach(c => select.add(new Option(c.nombre || "Mi casa", c.id || "", false, c === actual)));
  select.addEventListener("change", async () => {
    const id = select.value || null;
    select.disabled = true;
    try {
      const { error } = await bd.rpc("asignar_cartel_casa_v2", { p_codigo: p.codigo, p_casa: id });
      if (error) throw error;
      if (id) cartelesDeCasa.set(p.codigo, id); else cartelesDeCasa.delete(p.codigo);
      cartelesSinCasa.delete(p.codigo);
      mostrarAviso(aviso, casas.length > 1 ? "Guardado. Las alertas de este cartel dirán «" + casaDelCartel(p.codigo).nombre + "»." : "Guardado.");
    } catch (error) { mostrarAviso(aviso, traducirError(error), "error"); }
    pintarProductosVinculados();
  });
  return label;
}

// ---------- Añadir una casa o cambiarle el nombre ----------
const ventanaCasa = document.getElementById("ventana-casa"), formCasa = document.getElementById("form-casa");
const avisoCasa = document.getElementById("casa-aviso");
let idCasaNueva = null, guardandoCasa = false;   // idCasaNueva: repetir el envío no crea dos casas. null = cambiar el nombre
function abrirCasa(nueva) {
  if (!casasListas || guardandoCasa || guardandoCartel || ventanaCasa.open) return;
  idCasaNueva = nueva ? crypto.randomUUID() : null;
  formCasa.reset();
  avisoCasa.hidden = true;
  document.getElementById("casa-titulo").textContent = nueva ? "Un cartel para otra casa" : "Cambiar el nombre";
  document.getElementById("casa-guardar").textContent = nueva ? "Añadir casa" : "Guardar";
  document.getElementById("casa-campo-primera").hidden = !nueva || !!casas[0].nombre;
  document.getElementById("casa-etiqueta-nombre").textContent = !nueva ? "Nombre de la casa" : casas[0].nombre ? "¿Cómo llamas a la otra casa?" : "¿Y a la otra?";
  if (!nueva) formCasa.nombre.value = casaActual.nombre || "";
  document.getElementById("casa-mascotas").hidden = !nueva;
  document.getElementById("casa-mascotas-lista").replaceChildren(...mascotas.map(m => opcionCasa("checkbox", "casa_mascota", m.id, mascotas.length === 1, emojiDeEspecie(m.especie) + " " + m.nombre)));
  ventanaCasa.showModal();
}
document.getElementById("anadir-casa").addEventListener("click", () => abrirCasa(true));
document.getElementById("cambiar-nombre-casa").addEventListener("click", () => abrirCasa(false));
document.getElementById("casa-cancelar").addEventListener("click", () => ventanaCasa.close());
ventanaCasa.addEventListener("cancel", e => { if (guardandoCasa) e.preventDefault(); });
formCasa.addEventListener("submit", async e => {
  e.preventDefault();
  if (guardandoCasa) return;
  const nombre = formCasa.nombre.value.trim(), primera = casas[0].nombre || formCasa.primera.value.trim();
  const ids = [...formCasa.querySelectorAll('input[name="casa_mascota"]:checked')].map(i => i.value);
  const igual = (a, b) => (a || "").toLowerCase() === b.toLowerCase();
  const fallo = !nombre || (idCasaNueva && !primera) ? "CASA_SIN_NOMBRE"
    : (idCasaNueva ? igual(primera, nombre) || casas.some(c => igual(c.nombre, nombre)) : casas.some(c => c !== casaActual && igual(c.nombre, nombre))) ? "CASA_REPETIDA"
    : idCasaNueva && !ids.length ? "CASA_SIN_MASCOTAS" : null;
  if (fallo) return mostrarAviso(avisoCasa, traducirError({ message: fallo }), "error");
  const boton = document.getElementById("casa-guardar"), cancelar = document.getElementById("casa-cancelar");
  guardandoCasa = boton.disabled = cancelar.disabled = true;
  avisoCasa.hidden = true;
  try {
    if (idCasaNueva) {
      const { data, error } = await bd.rpc("anadir_casa_v2", { p_id: idCasaNueva, p_nombre: nombre, p_mascotas: ids, p_nombre_primera: primera });
      if (error || data !== idCasaNueva) throw error || Error();
      await cargarCasas();
      if (!casas.some(c => c.id === idCasaNueva)) throw Error();
      elegirCasa(idCasaNueva, idCasaNueva);
    } else {
      const columna = casaActual.id ? "nombre" : "cartel_nombre";
      const { data, error } = await bd.from(casaActual.id ? "casas_v2" : "propietarios").update({ [columna]: nombre }).eq("id", casaActual.id || usuarioId).select(columna).maybeSingle();
      if (error || data?.[columna] !== nombre) throw error || Error();
      casaActual.nombre = nombre;
      pintarCasas(); pintarResumenCartel();
    }
    ventanaCasa.close();
    estadoMascotasCartel.textContent = idCasaNueva ? "Casa añadida. Descarga su cartel: lleva su propio QR." : "Nombre guardado.";
    [...document.getElementById("casas-cartel").children].find(f => f.dataset.casa === claveCasa(casaActual))?.scrollIntoView({ block: "start", behavior: "smooth" });
  } catch (error) {
    mostrarAviso(avisoCasa, traducirError(error), "error");
  } finally { guardandoCasa = boton.disabled = cancelar.disabled = false; }
});

document.getElementById("eliminar-casa").addEventListener("click", async e => {
  const casa = casaActual, boton = e.currentTarget;
  if (!casa.id || guardandoCartel || rotacionEnCurso) return;
  if (!confirm("¿Eliminar «" + casa.nombre + "»? Los carteles que hayas impreso para esta casa dejarán de funcionar. Las alertas recibidas se conservan.")) return;
  boton.disabled = true;
  try {
    const { error } = await bd.rpc("eliminar_casa_v2", { p_id: casa.id });
    if (error) throw error;
    casas = casas.filter(c => c !== casa);
    casaActual = casas[0];
    const fila = boton.closest(".kit-mascota");
    aparcarCartel();
    await plegarAlBorrar(fila);   // js/conexion.js
    elegirCasa(null);
    mostrarAviso(aviso, "Casa eliminada. Retira los carteles que hubiera en ella.");
  } catch (error) { mostrarAviso(aviso, traducirError(error), "error"); }
  finally { boton.disabled = false; }
});

// ---------- Segundo cartel en PDF ----------
// Se pregunta una sola vez, la segunda vez que alguien con una sola casa descarga el cartel.
const CARTEL_DESCARGADO = "alertapatas-cartel-descargado", CARTEL_PREGUNTADO = "alertapatas-cartel-preguntado";
function cartelDescargado() { ponerMarca(CARTEL_DESCARGADO + "-" + usuarioId); }
async function esLaMismaCasa() {
  if (!casasListas || casas.length > 1 || !leerMarca(CARTEL_DESCARGADO + "-" + usuarioId) || leerMarca(CARTEL_PREGUNTADO + "-" + usuarioId)) return true;
  const ventana = document.getElementById("ventana-misma-casa");
  ventana.returnValue = "";
  const respuesta = await new Promise(resolve => {
    ventana.addEventListener("close", () => resolve(ventana.returnValue), { once: true });
    ventana.showModal();
  });
  if (respuesta === "misma") { ponerMarca(CARTEL_PREGUNTADO + "-" + usuarioId); return true; }
  if (respuesta === "otra") abrirCasa(true);
  return false;
}
