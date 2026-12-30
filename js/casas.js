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
function elegirCasa(id) {
  casaActual = casas.find(c => c.id === id) || casas[0];
  estadoMascotasCartel.textContent = "";
  pintarCasas(); pintarMascotasCartel();
  actualizarPlan();
  actualizarVistaCartel();
}
function opcionCasa(tipo, name, valor, marcada, texto) {
  const label = document.createElement("label"), input = document.createElement("input"), span = document.createElement("span");
  Object.assign(input, { type: tipo, name, value: valor, checked: marcada });
  span.textContent = texto;
  label.append(input, span);
  return label;
}
const textoDescargarCartel = () => casas.length > 1 ? "Descargar cartel de " + casaActual.nombre : "Descargar cartel (PDF)";
function pintarCasas() {
  const varias = casas.length > 1;
  document.getElementById("elegir-casa").hidden = document.getElementById("nota-cartel-casas").hidden = !varias;
  document.getElementById("eliminar-casa").hidden = !casaActual.id;
  const anadir = document.getElementById("anadir-casa"), sitio = document.getElementById(varias ? "lista-casas" : "fila-descargar-cartel");
  anadir.hidden = !casasListas || casas.length >= MAX_CASAS;
  anadir.textContent = varias ? "+ Añadir otra casa" : "+ Añadir cartel para otra casa";
  if (sitio.nextElementSibling !== anadir) sitio.after(anadir);   // con varias, el último de la lista; con una, bajo la descarga
  // Que no se imprima el de la casa equivocada
  if (!botonCartelPdf.disabled) botonCartelPdf.textContent = textoDescargarCartel();
  document.getElementById("lista-casas").replaceChildren(...(varias ? casas : []).map(c => opcionCasa("radio", "casa_cartel", c.id || "", c === casaActual, c.nombre)));
  pintarVinculosKit();
}
document.getElementById("lista-casas").addEventListener("change", e => {
  if (guardandoCartel || rotacionEnCurso) { e.target.checked = false; return pintarCasas(); }
  const id = e.target.value || null;
  elegirCasa(id);
  [...document.querySelectorAll("#lista-casas input")].find(i => i.checked)?.focus({ preventScroll: true });
});

// En «Mis productos vinculados»: a qué casa pertenece cada cartel físico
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
      elegirCasa(idCasaNueva);
    } else {
      const columna = casaActual.id ? "nombre" : "cartel_nombre";
      const { data, error } = await bd.from(casaActual.id ? "casas_v2" : "propietarios").update({ [columna]: nombre }).eq("id", casaActual.id || usuarioId).select(columna).maybeSingle();
      if (error || data?.[columna] !== nombre) throw error || Error();
      casaActual.nombre = nombre;
      pintarCasas(); pintarResumenCartel();
    }
    ventanaCasa.close();
    estadoMascotasCartel.textContent = idCasaNueva ? "Casa añadida. Descarga su cartel: lleva su propio QR." : "Nombre guardado.";
    document.getElementById("elegir-casa").scrollIntoView({ block: "center" });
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
    await plegarAlBorrar([...document.querySelectorAll("#lista-casas input")].find(i => i.value === casa.id)?.closest("label"));   // js/conexion.js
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
