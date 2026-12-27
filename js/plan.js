/*
  plan.js: el recuadro «Tu plan» de arriba del todo en Mi cuenta.

  Enseña cómo va el plan de emergencia (un anillo que se va llenando) y UN solo botón
  con lo siguiente que hay que hacer. Los pasos, en orden:
    1. Añadir a tu mascota
    2. Completar su ficha: foto de perfil, cuidados (comida, medicinas o cuidados) y veterinario
    3. Tener al menos un contacto de confianza que haya aceptado
    4. Llevar tu tarjeta de emergencia: se descarga en el móvil (js/movil.js, fondo de pantalla) o en PDF
       y la persona confirma que la lleva y que el QR funciona (la web no puede saberlo sola)
    5. Guardar AlertaPatas en tus contactos, para que los emails no acaben en spam
  Se recalcula cada vez que cambian tus mascotas o tus contactos (pintarMascotas y pintarPersonas
  llaman a actualizarPlan). Cuando todo está hecho, planListo pasa a true y aparece la invitación
  a la Comunidad (js/comunidad.js).
*/
let planListo = false;
let planProbable = false;   // listo, o a falta solo de comprobar la tarjeta descargada
let coberturaIndividualDisponible = false;
async function comprobarCoberturaIndividual() {
  try { const {data,error} = await bd.rpc("cobertura_individual_disponible"); coberturaIndividualDisponible = !error && data === true; }
  catch { coberturaIndividualDisponible = false; }
}
const claveTarjetaLista = () => "alertapatas-plan-tarjeta-" + usuarioId + "-" + codigoTarjeta;   // usuarioId: js/mi-cuenta.js
let tarjetaPreparadaEnCuenta = null;   // código de la tarjeta ya preparada (propietarios.tarjeta_preparada, SQL 67)
const tarjetaLista = () => !!codigoTarjeta && (tarjetaPreparadaEnCuenta === codigoTarjeta || leerMarca(claveTarjetaLista()));
// Se guarda en la cuenta para que cuente en todos los aparatos; la marca local cubre un fallo de conexión.
async function marcarTarjetaPreparada(codigoPreparado) {
  if (codigoPreparado !== codigoTarjeta) return;   // el QR cambió mientras se preparaba
  ponerMarca(claveTarjetaLista());
  actualizarPlan();
  try {
    const { error } = await bd.from("propietarios").update({ tarjeta_preparada: codigoPreparado }).eq("id", usuarioId);
    if (!error) tarjetaPreparadaEnCuenta = codigoPreparado;
  } catch { /* queda la marca de este aparato; se sube la próxima vez */ }
}
// Descargarla no es llevarla: el paso termina cuando la persona confirma que la lleva y que ha probado el QR.
let tarjetaComprobadaEnCuenta = null;   // código confirmado (propietarios.tarjeta_comprobada, SQL 71)
const tarjetaComprobada = () => !!codigoTarjeta && tarjetaComprobadaEnCuenta === codigoTarjeta;
let confirmandoTarjeta = false;
async function confirmarTarjeta() {
  if (confirmandoTarjeta || !codigoTarjeta) return;
  const codigo = codigoTarjeta;
  confirmandoTarjeta = true;
  pintarComprobarTarjeta();
  try {
    const { data, error } = await bd.from("propietarios").update({ tarjeta_comprobada: codigo }).eq("id", usuarioId).select("tarjeta_comprobada").maybeSingle();
    if (error || data?.tarjeta_comprobada !== codigo) throw error || Error();
    tarjetaComprobadaEnCuenta = codigo;
    mostrarAviso(aviso, "¡Bien hecho! Tu tarjeta de emergencia está lista.");
  } catch {
    mostrarAviso(aviso, "No hemos podido guardarlo. Inténtalo de nuevo.", "error");
  } finally {
    confirmandoTarjeta = false;
    actualizarPlan();
  }
}
// «Descargada, falta comprobarla»: el mismo recuadro en Plan y en Kit
const PASOS_TARJETA = [
  "Imprímela al 100 % y recórtala, o pon el fondo en la pantalla de bloqueo.",
  "Escanea el QR con la cámara de un móvil. Debe abrirse la página de tu tarjeta. No avisa a nadie.",
  "Llévala siempre encima: en la cartera, las llaves o el móvil.",
];
function pintarComprobarTarjeta(enPlan = false) {
  const pendiente = tarjetaLista() && !tarjetaComprobada();
  document.querySelectorAll("[data-comprobar-tarjeta]").forEach((caja) => {
    caja.hidden = !pendiente || (caja.dataset.comprobarTarjeta === "plan" && !enPlan && !confirmandoTarjeta);
    if (!caja.firstChild) {
      const titulo = document.createElement("h3");
      titulo.textContent = "Descargada, falta comprobarla";
      const lista = document.createElement("ol");
      PASOS_TARJETA.forEach((t) => { const li = document.createElement("li"); li.textContent = t; lista.append(li); });
      const boton = document.createElement("button");
      boton.type = "button";
      boton.className = "boton";
      boton.textContent = "Ya la llevo y el QR funciona";
      boton.addEventListener("click", confirmarTarjeta);
      caja.append(titulo, lista, boton);
    }
    caja.querySelector("button").disabled = confirmandoTarjeta;
  });
  // Un solo botón naranja a la vez: mientras falta comprobarla, es el de confirmar
  document.getElementById("boton-movil").classList.toggle("boton--secundario", pendiente);
}
const CONTACTO_YA_GUARDADO = "alertapatas-contacto-guardado";            // la misma que usa js/avisos.js

function leerMarca(clave) { try { return !!localStorage.getItem(clave); } catch (e) { return false; } }
function ponerMarca(clave) { try { localStorage.setItem(clave, "1"); } catch (e) { /* sin guardar, no pasa nada */ } }

// ¿Qué datos hacen falta para dar por completa la ficha de una mascota? Se elige en el panel de
// administración (grupo «Ficha completa», SQL 32). Mientras carga, valen los de siempre.
// Ningún dato es obligatorio para guardar: solo cuenta para el paso «Completa su ficha».
const DATOS_FICHA = [
  // clave del ajuste, texto corto para «Falta: …», cómo se comprueba
  { ajuste: "ficha_pide_foto", texto: "foto de perfil", campos: [], donde: "leyenda-foto", hecho: (m) => !!fotoDePerfil(m.fotos) },   // js/especies.js
  { ajuste: "ficha_pide_cuidados", texto: "un cuidado (comida, medicación o cuidados)", campos: ["dieta", "medicacion", "cuidados"],
    hecho: (m) => !!(m.dieta || m.cuidados || m.medicacion) },
  { ajuste: "ficha_pide_veterinario", texto: "veterinario", campos: ["veterinario_nombre"], hecho: (m) => !!m.veterinario_nombre },
  { ajuste: "ficha_pide_telefono_veterinario", texto: "teléfono del veterinario", campos: ["veterinario_telefono"], hecho: (m) => !!m.veterinario_telefono },
  { ajuste: "ficha_pide_alergias", texto: "alergias", campos: ["alergias"], hecho: (m) => !!m.alergias },
  { ajuste: "ficha_pide_senas", texto: "señas", campos: ["senas"], hecho: (m) => !!m.senas },
  { ajuste: "ficha_pide_raza", texto: "raza", campos: ["raza"], hecho: (m) => !!m.raza },
  { ajuste: "ficha_pide_sexo", texto: "sexo", campos: ["sexo"], hecho: (m) => !!m.sexo },
  { ajuste: "ficha_pide_nacimiento", texto: "fecha de nacimiento", campos: ["fecha_nacimiento"], hecho: (m) => !!m.fecha_nacimiento },
  // «Su placa» (SQL 34): del kit ya activada, hecha por ti o «No lleva placa». placasActivadas: js/mi-cuenta.js
  { ajuste: "ficha_pide_placa", texto: (m) => (m.placa === "kit" ? "activar su placa" : "elegir su placa"), campos: [], donde: "leyenda-placa",
    hecho: (m) => m.placa === "impresa" || m.placa === "sin_placa" || (m.placa === "kit" && placasActivadas.has(m.id)) },
];
const PIDE_FICHA = { ficha_pide_foto: true, ficha_pide_cuidados: true, ficha_pide_veterinario: true };
const datosPedidos = () => DATOS_FICHA.filter((d) => PIDE_FICHA[d.ajuste]);
bd.from("ajustes").select("clave, valor").like("clave", "ficha_pide_%").then(({ data }) => {
  if (!data || !data.length) return;   // SQL 32 aún sin aplicar: se quedan los de siempre
  data.forEach((a) => (PIDE_FICHA[a.clave] = Number(a.valor) === 1));
  actualizarPlan();
  if (typeof revisarFichaCompleta === "function") revisarFichaCompleta();   // js/mi-cuenta.js
});

// Lo que le falta a esta mascota, en palabras («foto de perfil», «veterinario»…)
function faltaEnFicha(m) {
  return datosPedidos().filter((d) => !d.hecho(m)).map((d) => (typeof d.texto === "function" ? d.texto(m) : d.texto));
}
function fichaCompleta(m) { return faltaEnFicha(m).length === 0; }
// «foto de perfil, raza y veterinario»
function listaConY(cosas) { return cosas.length < 2 ? cosas.join("") : cosas.slice(0, -1).join(", ") + " y " + cosas[cosas.length - 1]; }

// These are preparation steps, not a guarantee of response or physical protection.
// Ha aceptado y hay una forma de avisarle (js/confianza.js)
const contactoUtil = (p) => p.estado === "aceptada" && (typeof sePuedeAvisar !== "function" || sePuedeAvisar(p));
function coberturaDeMascota(m, contactos = personas) {
  return contactos.filter((p) => contactoUtil(p) && mascotasDe(p).includes(m.id));
}
function resumenProteccion(misMascotas, contactos, tarjetaPreparada) {
  const sinCuidador = misMascotas.filter((m) =>
    !contactos.some((p) => contactoUtil(p) &&
      (p.confianza_mascotas || []).some((c) => c.mascota_id === m.id)));
  const tieneMascotas = misMascotas.length > 0;
  // Si aún no se ha aplicado la migración individual, mantener la protección conservadora.
  const elegibles = contactos.filter(p => contactoUtil(p) &&
    misMascotas.some(m => (p.confianza_mascotas || []).some(c => c.mascota_id === m.id)));
  const coberturaIntegral = tieneMascotas && !sinCuidador.length && (coberturaIndividualDisponible || (elegibles.length > 0 && elegibles.every(p =>
    misMascotas.every(m => (p.confianza_mascotas || []).some(c => c.mascota_id === m.id)))));
  return { tieneMascotas, sinCuidador, coberturaIntegral, tieneCuidador: tieneMascotas && !sinCuidador.length,
    tarjetaPreparada: tieneMascotas && tarjetaPreparada };
}

const BLOQUES_KIT = new Set(["bloque-kit", "bloque-imprimir", "kit-placas", "bloque-puerta", "kit-documento", "kit-fisico"]);
function irABloquePlan(id) {
  const destino = BLOQUES_KIT.has(id) ? "kit" : "plan";
  if (pestanaActual !== destino) elegirPestana(destino, { subir: false });
  if (id === "bloque-confianza") document.getElementById("cuidadores-detalles").open = true;
  const bloque = document.getElementById(id);
  if (!bloque) return;
  // Los apartados del kit están plegados: al llegar a uno, se abre
  if (bloque.tagName === "DETAILS") {
    bloque.open = true;
    enfocarFicha(bloque.querySelector("summary"));
    return;
  }
  bloque.scrollIntoView({ behavior: "smooth", block: "start" });
  // Al navegar desde el teclado, llegar al contenido y no quedarse en la pestaña anterior.
  bloque.setAttribute("tabindex", "-1");
  bloque.focus({ preventScroll: true });
}
function prepararTarjetaPlan() {
  irABloquePlan("bloque-imprimir");
}
function tieneCuidadoBasico(m) {
  return [m.dieta, m.medicacion, m.cuidados].some(v => typeof v === "string" && v.trim());
}
function pasosDelPlan() {
  const r = resumenProteccion(mascotas, personas, tarjetaComprobada());
  const pendiente = personas.some((p) => p.estado === "pendiente");
  const sinCuidados = mascotas.find((m) => !tieneCuidadoBasico(m));
  return [
    { hecho: r.tieneMascotas && !sinCuidados, texto: "Añade a tus mascotas y un cuidado básico de cada una",
      boton: !r.tieneMascotas ? "Añadir mascota" : sinCuidados ? "Completar los cuidados de " + sinCuidados.nombre : "Completar cuidados",
      accion: () => abrirFicha(sinCuidados || null, sinCuidados ? "cuidados" : "basico") },
    { hecho: r.coberturaIntegral, texto: coberturaIndividualDisponible ? "Confirma un contacto de confianza para cada mascota" : "Confirma contactos que puedan ayudar a todas tus mascotas",
      boton: r.tieneCuidador && !r.coberturaIntegral ? "Revisar contactos asignados" : pendiente ? "Revisar invitaciones" : "Elegir contactos de confianza",
      accion: () => { irABloquePlan("bloque-confianza"); if (!personas.length) document.getElementById("boton-anadir-persona").click(); } },
    { hecho: r.tarjetaPreparada, tarjeta: true, texto: tarjetaLista() ? "Comprueba tu tarjeta de emergencia y llévala encima" : "Prepara tu tarjeta de emergencia", boton: "Preparar mi tarjeta de emergencia", accion: prepararTarjetaPlan },
  ];
}
function ponerTextoPlan(id, texto) { document.getElementById(id).textContent = texto; }

function presentarMascotasConfiadas(primero) {
  const propias = document.getElementById("bloque-mascotas");
  const confiadas = document.getElementById("bloque-cuidadas");
  const anterior = primero ? confiadas : propias;
  const siguiente = primero ? propias : confiadas;
  if (anterior.nextElementSibling !== siguiente) {
    const foco = document.activeElement;
    anterior.parentNode.insertBefore(anterior, siguiente);
    if (anterior.contains(foco)) foco.focus({ preventScroll: true });
  }
  document.getElementById("sin-mascotas").textContent = primero
    ? "Añade tus propias mascotas cuando quieras."
    : "Todavía no has añadido ninguna mascota. ¡Empieza por la primera!";
}
function resumenContactos(contactos, cargados) {
  if (!cargados) return "No hemos podido cargar tus contactos";
  if (!contactos.length) return "Aún no tienes contactos";
  const aceptados = contactos.filter(p => p.estado === "aceptada").length;
  const pendientes = contactos.filter(p => p.estado === "pendiente").length;
  return (aceptados === 1 ? "1 ha aceptado" : aceptados + " han aceptado") + " · " + pendientes + (pendientes === 1 ? " pendiente" : " pendientes");
}
function actualizarPlan() {
  if (!usuarioId || !planCargaTerminada) return;
  const caja = document.getElementById("estado-plan");
  const datosListos = Object.values(planDatos).every(Boolean);
  const kitListo = planDatos.perfil && planDatos.mascotas;   // el kit no depende de los contactos
  const soloCuidador = datosListos && !mascotas.length && (cuidadas.length || misPapeles.length);
  if (datosListos) presentarMascotasConfiadas(!!soloCuidador && cuidadas.length > 0);
  const boton = document.getElementById("estado-plan-boton");
  const progreso = document.getElementById("estado-plan-progreso");
  caja.hidden = !!soloCuidador;
  document.getElementById("situaciones-plan").hidden = !datosListos || !mascotas.length;
  const tieneProductos = typeof productosFisicos !== "undefined" && productosFisicos.length > 0;
  document.getElementById("bloque-kit").hidden = !kitListo || (!mascotas.length && !tieneProductos);
  document.getElementById("kit-detalles").classList.toggle("kit-solo-productos", !mascotas.length);
  if (kitListo && !mascotas.length && tieneProductos) document.getElementById("kit-fisico").open = true;   // es lo único que hay
  document.getElementById("kit-vacio").hidden = kitListo && !!mascotas.length;
  document.getElementById("kit-vacio-texto").textContent = kitListo ? (tieneProductos ? "Puedes gestionar tus productos. Añade una mascota para preparar su protección." : "Añade primero a tu mascota para preparar tus identificadores.") : "No hemos podido cargar tu kit. Vuelve a intentarlo.";
  document.getElementById("kit-vacio-boton").hidden = false;
  document.getElementById("kit-vacio-boton").textContent = kitListo ? "Añadir mascota" : "Reintentar";
  document.getElementById("resumen-cuidadores").textContent = resumenContactos(personas, planDatos.contactos);
  // A contact who has no own animals should see their entrusted animals, not a setup wizard.
  document.getElementById("bloque-confianza").hidden = !!soloCuidador;
  if (kitListo) ponerTextoPlan("kit-tarjeta-estado", tarjetaComprobada() ? "Comprobada" : tarjetaLista() ? "Descargada, falta comprobarla" : "Pendiente de preparar");
  pintarComprobarTarjeta();
  if (!datosListos) {
    planListo = planProbable = false;
    pintarComprobarTarjeta();
    document.getElementById("plan-cobertura-parcial").hidden = true;
    ponerTextoPlan("estado-plan-titulo", "No hemos podido cargar tu plan");
    ponerTextoPlan("estado-plan-sub", "Vuelve a intentarlo para consultar tus datos.");
    progreso.hidden = true;
    boton.hidden = false;
    boton.textContent = "Reintentar";
    boton.onclick = () => location.reload();
    document.getElementById("estado-plan-hoja").hidden = true;
    document.getElementById("probar-plan").hidden = true;
    document.querySelector(".estado-plan__lista").hidden = true;
    return;
  }
  progreso.hidden = false;
  document.querySelector(".estado-plan__lista").hidden = false;
  const r = resumenProteccion(mascotas, personas, tarjetaComprobada());
  const pasos = pasosDelPlan();
  const hechos = pasos.filter((p) => p.hecho).length;
  const siguiente = pasos.find((p) => !p.hecho);
  planListo = hechos === pasos.length;
  // Falta solo confirmar la tarjeta ya descargada: el simulacro y la hoja de cuidados no esperan a eso
  const comprobarTarjeta = !!siguiente?.tarjeta && tarjetaLista();
  planProbable = planListo || comprobarTarjeta;
  pintarComprobarTarjeta(comprobarTarjeta && !soloCuidador);
  ponerTextoPlan("estado-plan-titulo", planListo ? "Plan básico preparado" : hechos === 0 ? "Empieza tu plan" : hechos === 2 ? "Te queda un paso esencial" : "Sigue preparando tu plan");
  const avisoCobertura = document.getElementById("plan-cobertura-parcial");
  avisoCobertura.hidden = !(r.tieneCuidador && !r.coberturaIntegral);
  ponerTextoPlan("estado-plan-sub", planListo
    ? "Tienes hecho lo esencial."
    : "Pasos esenciales completados: " + hechos + " de 3");
  progreso.value = hechos;
  boton.hidden = planProbable || !!soloCuidador;
  document.getElementById("estado-plan-hoja").hidden = !planProbable;
  if (siguiente) { boton.textContent = siguiente.boton; boton.onclick = siguiente.accion; }
  const lista = document.getElementById("estado-plan-pasos");
  lista.replaceChildren();
  pasos.forEach((p) => {
    const li = document.createElement("li");
    li.className = p.hecho ? "hecho" : "";
    li.textContent = (p.hecho ? "✓ " : "") + p.texto;
    lista.append(li);
  });
  const pendientes = mascotas.filter((m) => !fichaCompleta(m));
  if (pendientes.length) {
    const li = document.createElement("li");
    li.textContent = "Recomendado: completa los cuidados y datos de sus fichas.";
    lista.append(li);
  }
  if (!leerMarca(CONTACTO_YA_GUARDADO)) {
    const li = document.createElement("li");
    li.textContent = "Recomendado: guarda AlertaPatas en tus contactos de correo.";
    lista.append(li);
  }
  ponerTextoPlan("situacion-propietario", !r.tieneCuidador ? "Falta confirmar un contacto de confianza"
    : !r.coberturaIntegral ? "Cobertura conjunta pendiente de verificar"
    : !r.tarjetaPreparada ? (tarjetaLista() ? "Descargada, falta comprobarla" : "Tarjeta pendiente") : planListo ? "Plan básico preparado" : "Cuidados pendientes");
  ponerTextoPlan("situacion-perdida", mascotas.some((m) => m.modo_perdida) ? "Una o más mascotas en búsqueda"
    : mascotas.every((m) => m.placa === "kit" && placasActivadas.has(m.id)) ? "Placas vinculadas"
    : "Consulta las placas de tus mascotas");
  ponerTextoPlan("situacion-hogar", cartelQr !== "ninguno" && casaActual.codigo ? "Cartel listo para descargar" : "Preparar cartel");
  document.querySelectorAll("[data-plan-mascota]").forEach((el) => {
    const m = mascotas.find((x) => x.id === el.dataset.planMascota);
    if (!m) return;
    const confirmado = coberturaDeMascota(m).length > 0;
    el.textContent = confirmado ? "Contacto de confianza confirmado" : "Sin contacto de confianza confirmado";
    el.dataset.estado = confirmado ? "ok" : "pendiente";
  });
  pintarHojaCuidados();
  if (typeof pintarProbarPlan === "function") pintarProbarPlan();
  // Recompensas de suscripción no activas hasta definir el modelo comercial.
  if (typeof mostrarInvitacionComunidad === "function") mostrarInvitacionComunidad();
}
document.querySelectorAll("[data-plan-ir]").forEach((b) =>
  b.addEventListener("click", () => irABloquePlan(b.dataset.planIr)));
document.getElementById("kit-vacio-boton").addEventListener("click", () => { if (!planDatos.perfil || !planDatos.mascotas) return location.reload(); elegirPestana("plan"); abrirFicha(null); });
// The download is recorded only after the PDF generator succeeds (js/mi-cuenta.js).
document.querySelectorAll("[data-guardar-contacto], [data-copiar-contacto]").forEach((b) =>
  b.addEventListener("click", () => { ponerMarca(CONTACTO_YA_GUARDADO); actualizarPlan(); }));

// La hoja de cuidados en PDF (js/pdf-plan.js): se eligen las mascotas y un contacto de reserva, y no se guarda nada
const hojaQuitadas = new Set();   // mascotas desmarcadas
let hojaReserva;                  // id del contacto, "" si no se quiere ninguno; sin tocar, el primero de la lista
const contactosParaHoja = () => personas.filter((p) => p.estado === "aceptada" && p.telefono);
function opcionHoja(tipo, name, valor, marcada, titulo, detalle) {
  const label = document.createElement("label"), input = document.createElement("input"), texto = document.createElement("span"), fuerte = document.createElement("strong");
  Object.assign(input, { type: tipo, name, value: valor, checked: marcada });
  fuerte.textContent = titulo;
  texto.append(fuerte);
  if (detalle) {
    const suave = document.createElement("span");
    suave.className = "texto-suave"; suave.textContent = detalle;
    texto.append(document.createElement("br"), suave);
  }
  label.append(input, texto);
  return label;
}
function pintarHojaCuidados() {
  const listaMascotas = document.getElementById("hoja-mascotas-lista"), listaReserva = document.getElementById("hoja-reserva-lista");
  const contactos = contactosParaHoja();
  if (hojaReserva && !contactos.some((p) => p.id === hojaReserva)) hojaReserva = undefined;
  const elegida = hojaReserva ?? contactos[0]?.id ?? "";
  document.getElementById("hoja-mascotas").hidden = mascotas.length < 2;
  // Solo se vuelve a pintar si ha cambiado algo, para no perder el foco del teclado
  const firma = JSON.stringify([mascotas.map((m) => [m.id, m.nombre]), contactos.map((p) => [p.id, p.nombre, p.telefono])]);
  if (listaMascotas.dataset.firma !== firma) {
    listaMascotas.dataset.firma = firma;
    listaMascotas.replaceChildren(...mascotas.map((m) => opcionHoja("checkbox", "hoja_mascota", m.id, !hojaQuitadas.has(m.id), m.nombre)));
    listaReserva.replaceChildren(...contactos.map((p) => opcionHoja("radio", "hoja_reserva", p.id, p.id === elegida, p.nombre, p.telefono)),
      opcionHoja("radio", "hoja_reserva", "", !elegida, "Sin contacto de reserva"));
  }
  document.getElementById("hoja-reserva-nota").hidden = contactos.length > 0;
}
document.getElementById("hoja-mascotas-lista").addEventListener("change", (e) =>
  e.target.checked ? hojaQuitadas.delete(e.target.value) : hojaQuitadas.add(e.target.value));
document.getElementById("hoja-reserva-lista").addEventListener("change", (e) => { hojaReserva = e.target.value; });

let hojaEnCurso = false;
async function descargarHojaCuidados() {
  if (hojaEnCurso) return;
  if (!mascotas.length) return mostrarAviso(aviso, "Añade primero a tu mascota.", "error");
  const elegidas = mascotas.length === 1 ? mascotas.slice() : mascotas.filter((m) => !hojaQuitadas.has(m.id));
  if (!elegidas.length) return mostrarAviso(aviso, "Elige al menos una mascota.", "error");
  const contactos = contactosParaHoja(), boton = document.getElementById("boton-pdf-hoja");
  const reserva = hojaReserva === "" ? null : contactos.find((p) => p.id === hojaReserva) || contactos[0] || null;
  hojaEnCurso = boton.disabled = true;
  try {
    const datos = { nombre: formPerfil.nombre.value.trim(), telefono: formPerfil.telefono.value.trim(), codigoTarjeta };
    const rutas = elegidas.map((m) => fotoDePerfil(m.fotos)).filter(Boolean).map((f) => f.ruta);
    const enlacesFotos = rutas.length ? await enlacesDeFotos(rutas).catch(() => ({})) : {};
    await pdfHojaDeCuidados({ ...datos, mascotas: elegidas, reserva, enlacesFotos });
  } catch {
    mostrarAviso(aviso, "No hemos podido generar el PDF. Inténtalo de nuevo.", "error");
  } finally { hojaEnCurso = boton.disabled = false; }
}
document.getElementById("boton-pdf-hoja").addEventListener("click", descargarHojaCuidados);
