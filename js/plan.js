/*
  plan.js: el recuadro «Tu plan» de arriba del todo en Mi cuenta.

  Enseña cómo va el plan de emergencia (los tres pasos, cada uno con lo que falta) y UN solo botón
  con lo siguiente que hay que hacer. Con el plan listo, los pasos se pliegan. Los pasos, en orden:
    1. Un cuidado básico de cada mascota
    2. Un contacto de confianza que haya aceptado para cada una
    3. La tarjeta de emergencia, descargada y comprobada (la web no puede saberlo sola: lo confirma la persona)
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
// La tarjeta o el llavero del kit ya llegan hechos y se activan escaneando su QR: no hay nada que preparar ni comprobar
const tarjetaDelKit = () => typeof productosFisicos !== "undefined" && productosFisicos.some((p) => p.tipo === "tarjeta" && !p.revocado_en && p.usuario_id === usuarioId);
const tarjetaLista = () => tarjetaDelKit() || (!!codigoTarjeta && (tarjetaPreparadaEnCuenta === codigoTarjeta || leerMarca(claveTarjetaLista())));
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
const tarjetaComprobada = () => tarjetaDelKit() || (!!codigoTarjeta && tarjetaComprobadaEnCuenta === codigoTarjeta);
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
  // clave del ajuste, texto corto para «Falta …», cómo se comprueba
  { ajuste: "ficha_pide_foto", texto: "su foto", campos: [], hecho: (m) => !!fotoDePerfil(m.fotos) },   // js/especies.js
  { ajuste: "ficha_pide_cuidados", texto: "sus cuidados", campos: ["dieta", "medicacion", "cuidados"],
    hecho: (m) => !!(m.dieta || m.cuidados || m.medicacion) },
  { ajuste: "ficha_pide_veterinario", texto: "su veterinario", campos: ["veterinario_nombre"], hecho: (m) => !!m.veterinario_nombre },
  { ajuste: "ficha_pide_telefono_veterinario", texto: "el teléfono del veterinario", campos: ["veterinario_telefono"], hecho: (m) => !!m.veterinario_telefono },
  { ajuste: "ficha_pide_alergias", texto: "sus alergias", campos: ["alergias"], hecho: (m) => !!m.alergias },
  { ajuste: "ficha_pide_senas", texto: "sus señas", campos: ["senas"], hecho: (m) => !!m.senas },
  { ajuste: "ficha_pide_raza", texto: "su raza", campos: ["raza"], hecho: (m) => !!m.raza },
  { ajuste: "ficha_pide_sexo", texto: "su sexo", campos: ["sexo"], hecho: (m) => !!m.sexo },
  { ajuste: "ficha_pide_nacimiento", texto: "su fecha de nacimiento", campos: ["fecha_nacimiento"], hecho: (m) => !!m.fecha_nacimiento },
  // «Su placa» (SQL 34): del kit ya activada, hecha por ti o «No lleva placa». placasActivadas: js/mi-cuenta.js
  { ajuste: "ficha_pide_placa", texto: (m) => (m.placa === "kit" ? "activar su placa" : "elegir su placa"), campos: [],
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

// Lo que le falta a esta mascota, en palabras («su foto», «su veterinario»…)
function faltaEnFicha(m) {
  return datosPedidos().filter((d) => !d.hecho(m)).map((d) => (typeof d.texto === "function" ? d.texto(m) : d.texto));
}
// «Faltan su foto y su veterinario»; con más de tres, solo cuántos: cada apartado dice los suyos
function fraseFalta(falta) {
  if (falta.length > 3) return "Faltan " + falta.length + " datos";
  return (falta.length > 1 || falta[0].startsWith("sus ") ? "Faltan " : "Falta ") + listaConY(falta);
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

let contactosPedidos = false;   // en una cuenta vacía, los contactos salen al pedirlos desde su paso
const BLOQUES_KIT = new Set(["bloque-kit", "bloque-imprimir", "kit-placas", "bloque-puerta", "kit-documento", "kit-autorizacion", "kit-fisico"]);
function irABloquePlan(id) {
  const destino = BLOQUES_KIT.has(id) ? "kit" : "plan";
  if (pestanaActual !== destino) elegirPestana(destino, { subir: false });
  if (id === "bloque-confianza") {
    contactosPedidos = true;
    document.getElementById("bloque-confianza").hidden = false;
    document.getElementById("cuidadores-detalles").open = true;
  }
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
// «Cody, Milo y 2 más»: para que una lista larga no ocupe media pantalla
function nombresCortos(nombres) { return listaConY(nombres.length > 3 ? [...nombres.slice(0, 2), (nombres.length - 2) + " más"] : nombres); }
const conPuntos = (nombres, tope = 3) => (nombres.length > tope ? [...nombres.slice(0, tope - 1), (nombres.length - tope + 1) + " más"] : nombres).join(" · ");
// Quien ha dicho que no puede (SQL 84) no cuenta como pendiente: hay que elegir a otra persona
// Pendientes: quien no ha aceptado la invitación y quien ya es contacto pero no ha respondido por esta mascota (SQL 89)
const contactosPendientesDe = (m) => personas.filter((p) => p.estado === "pendiente" ? !p.rechazada_en && mascotasDe(p).includes(m.id)
  : permisosContactos.some((c) => c.persona_id === p.id && c.mascota_id === m.id && c.estado === "pendiente"));
// Lleva a elegir quién cuida de una mascota: a su ficha, o a crear el primer contacto
function elegirContactoPara(m) {
  if (personas.length) return abrirFicha(m, "cuidadores");
  irABloquePlan("bloque-confianza");
  document.getElementById("boton-anadir-persona").click();
}
function pasoDeContactos(r) {
  const irContactos = () => irABloquePlan("bloque-confianza");
  if (!r.tieneMascotas) return { detalle: "Quien cuidará de tus mascotas si te pasa algo", boton: "Elegir contactos de confianza", accion: () => { irContactos(); if (!personas.length) document.getElementById("boton-anadir-persona").click(); } };
  // Primero, quien no tiene a nadie; después, quien solo espera una respuesta
  const sinNadie = r.sinCuidador.filter((m) => !contactosPendientesDe(m).length);
  if (sinNadie.length) return { detalle: nombresCortos(sinNadie.map((m) => m.nombre)) + (sinNadie.length === 1 ? " no tiene a nadie" : " no tienen a nadie"),
    boton: "Elegir contacto para " + sinNadie[0].nombre, accion: () => elegirContactoPara(sinNadie[0]) };
  if (r.sinCuidador.length) return { detalle: textoPendientes([...new Set(r.sinCuidador.flatMap(contactosPendientesDe))]), boton: "Revisar invitaciones", accion: irContactos };
  if (!r.coberturaIntegral) return { detalle: "Falta alguien que pueda ayudar a todas", boton: "Revisar contactos asignados", accion: irContactos };
  return { detalle: conPuntos(personas.filter((p) => contactoUtil(p) && mascotas.some((m) => mascotasDe(p).includes(m.id))).map((p) => p.nombre)), accion: irContactos };
}
function textoPendientes(pendientes) { return nombresCortos(pendientes.map((p) => p.nombre)) + (pendientes.length === 1 ? " aún no ha aceptado" : " aún no han aceptado"); }
function pasosDelPlan() {
  const r = resumenProteccion(mascotas, personas, tarjetaComprobada());
  const sinCuidados = mascotas.filter((m) => !tieneCuidadoBasico(m));
  return [
    { hecho: r.tieneMascotas && !sinCuidados.length, titulo: "Cuidados de tus mascotas",
      detalle: !r.tieneMascotas ? "Añade a la primera" : sinCuidados.length ? "Faltan los de " + nombresCortos(sinCuidados.map((m) => m.nombre)) : conPuntos(mascotas.map((m) => m.nombre)),
      boton: !r.tieneMascotas ? "Añadir mascota" : sinCuidados.length ? "Completar los cuidados de " + sinCuidados[0].nombre : "",
      accion: () => (r.tieneMascotas && !sinCuidados.length ? irABloquePlan("bloque-mascotas") : abrirFicha(sinCuidados[0] || null, sinCuidados.length ? "cuidados" : "basico")) },
    { hecho: r.coberturaIntegral, titulo: "Contactos de confianza", ...pasoDeContactos(r) },
    { hecho: r.tarjetaPreparada, tarjeta: true, titulo: "Tu tarjeta de emergencia",
      detalle: tarjetaDelKit() ? "Ya llevas la comprada" : tarjetaComprobada() ? "Comprobada" : tarjetaLista() ? "Descargada, falta comprobarla" : "Para llevarla siempre encima",
      boton: "Preparar mi tarjeta", accion: prepararTarjetaPlan },
  ];
}
// Cada paso: su estado, qué falta y un toque para ir a él
// Un paso recién completado dibuja su marca (js/conexion.js). Si el plan está escondido, la dibuja al volver a él.
let pasosHechos = null;          // qué estaba hecho la última vez; null: aún no se sabe
const pasosPorDibujar = new Set();
function pintarPasosPlan(pasos) {
  pasos.forEach((p, i) => {
    if (!p.hecho) pasosPorDibujar.delete(i);
    else if (pasosHechos && !pasosHechos[i]) pasosPorDibujar.add(i);
  });
  pasosHechos = pasos.map((p) => !!p.hecho);
  document.getElementById("estado-plan-pasos").replaceChildren(...pasos.map((p, i) => {
    const li = document.createElement("li"), boton = document.createElement("button"), marca = document.createElement("span"),
      texto = document.createElement("span"), titulo = document.createElement("strong"), detalle = document.createElement("small"), leer = document.createElement("span"), flecha = document.createElement("span");
    boton.type = "button";
    boton.className = "paso-plan" + (p.hecho ? " paso-plan--hecho" : "");
    marca.className = "paso-plan__marca"; marca.setAttribute("aria-hidden", "true");
    if (p.hecho) marca.innerHTML = TRAZO_MARCA; else marca.textContent = i + 1;
    if (pasosPorDibujar.has(i)) {
      marca.classList.add("marca-dibuja");
      marca.addEventListener("animationend", (e) => { if (e.target === marca) return; pasosPorDibujar.delete(i); marca.classList.remove("marca-dibuja"); });
    }
    titulo.textContent = p.titulo; detalle.textContent = p.detalle;
    leer.className = "solo-lectores"; leer.textContent = p.hecho ? "Hecho" : "Pendiente";
    texto.className = "paso-plan__texto"; texto.append(titulo, detalle, leer);
    flecha.textContent = "›"; flecha.setAttribute("aria-hidden", "true");
    boton.append(marca, texto, flecha);
    boton.addEventListener("click", p.accion);
    li.append(boton);
    return li;
  }));
}
// En la tarjeta de cada mascota: quién cuidaría de ella, por su nombre, o que no hay nadie
function pintarContactosDeMascota(el, m) {
  const confirmados = coberturaDeMascota(m).map((p) => p.nombre), pendientes = contactosPendientesDe(m);
  const mudos = personas.filter((p) => p.estado === "aceptada" && !contactoUtil(p) && mascotasDe(p).includes(m.id)).map((p) => p.nombre);
  el.dataset.estado = confirmados.length ? "ok" : "pendiente";
  if (confirmados.length) {
    const partes = [...confirmados, ...pendientes.map((p) => p.nombre + ", pendiente")];
    el.textContent = (partes.length === 1 ? "Contacto: " : "Contactos: ") + conPuntos(partes);
    return;
  }
  const texto = document.createElement("span"), enlace = document.createElement("button");
  texto.textContent = pendientes.length ? textoPendientes(pendientes) : mudos.length ? "No podemos avisar a " + nombresCortos(mudos) : "Sin contacto de confianza";
  enlace.type = "button"; enlace.className = "enlace";
  enlace.textContent = pendientes.length || mudos.length ? "Revisar" : "Elegir";
  enlace.setAttribute("aria-label", enlace.textContent + " contactos de " + m.nombre);
  enlace.addEventListener("click", () => (pendientes.length || mudos.length ? irABloquePlan("bloque-confianza") : elegirContactoPara(m)));
  el.replaceChildren(texto, " · ", enlace);
}
function ponerTextoPlan(id, texto) { document.getElementById(id).textContent = texto; }

function presentarMascotasConfiadas(primero) {
  const propias = document.getElementById("bloque-mascotas");
  const confiadas = document.getElementById("bloque-cuidadas");
  const anterior = primero ? confiadas : propias;
  const siguiente = primero ? propias : confiadas;
  // Si solo tiene mascotas confiadas, la primera vez salen abiertas
  const detalles = document.getElementById("cuidadas-detalles");
  if (primero && detalles && !detalles.dataset.vista) { detalles.dataset.vista = "si"; detalles.open = true; }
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
  const partes = [...contactos.filter(p => p.estado === "aceptada").map(p => p.nombre), ...contactos.filter(p => p.estado === "pendiente").map(p => p.nombre + (p.rechazada_en ? ", no puede" : ", pendiente"))];
  if (!partes.length) return "Nadie ha aceptado todavía";
  return conPuntos(partes, 4);
}
// En Kit, junto a la tarjeta y el llavero: sin nadie que haya aceptado, escanearlos no avisaría a ningún contacto
function pintarSinContactos() {
  const nadie = planDatos.contactos && !personas.some(contactoUtil), pendiente = personas.some((p) => p.estado === "pendiente" && !p.rechazada_en);
  document.querySelectorAll("[data-sin-contactos]").forEach((n) => {
    n.hidden = !nadie;
    n.querySelector("span").textContent = pendiente ? "Falta que acepten tu invitación." : "Añade tu primer contacto de confianza.";
    const boton = n.querySelector("button");
    boton.textContent = pendiente ? "Ver invitaciones" : "Añadir contacto";
    boton.onclick = () => { irABloquePlan("bloque-confianza"); if (!personas.length) document.getElementById("boton-anadir-persona").click(); };
  });
}
function actualizarPlan() {
  if (!usuarioId || !planCargaTerminada) return;
  pintarSinContactos();
  const caja = document.getElementById("estado-plan");
  const datosListos = Object.values(planDatos).every(Boolean);
  const kitListo = planDatos.perfil && planDatos.mascotas;   // el kit no depende de los contactos
  const soloCuidador = datosListos && !mascotas.length && (cuidadas.length || misPapeles.length);
  if (datosListos) presentarMascotasConfiadas(!!soloCuidador && cuidadas.length > 0);
  const boton = document.getElementById("estado-plan-boton");
  const lista = document.getElementById("estado-plan-lista"), sub = document.getElementById("estado-plan-sub");
  caja.hidden = !!soloCuidador;
  const tieneProductos = typeof productosFisicos !== "undefined" && productosFisicos.length > 0;
  document.getElementById("bloque-kit").hidden = !kitListo || (!mascotas.length && !tieneProductos);
  document.getElementById("kit-detalles").classList.toggle("kit-solo-productos", !mascotas.length);
  document.getElementById("kit-vacio").hidden = kitListo && !!mascotas.length;
  document.getElementById("kit-vacio-texto").textContent = kitListo ? (tieneProductos ? "Puedes gestionar tus productos. Añade una mascota para preparar su protección." : "Añade primero a tu mascota para preparar tus identificadores.") : "No hemos podido cargar tu kit. Vuelve a intentarlo.";
  document.getElementById("kit-vacio-boton").hidden = false;
  document.getElementById("kit-vacio-boton").textContent = kitListo ? "Añadir mascota" : "Reintentar";
  document.getElementById("resumen-cuidadores").textContent = resumenContactos(personas, planDatos.contactos);
  // A contact who has no own animals should see their entrusted animals, not a setup wizard.
  document.getElementById("bloque-confianza").hidden = !!soloCuidador;
  document.getElementById("kit-tarjeta-estado").classList.toggle("esta-bien", tarjetaDelKit() || tarjetaComprobada());
  if (kitListo) ponerTextoPlan("kit-tarjeta-estado", tarjetaDelKit() ? (productosFisicos.filter(p => p.tipo === "tarjeta" && !p.revocado_en).length > 1 ? "Ya las llevas" : "Ya la llevas") : tarjetaComprobada() ? "Comprobada" : tarjetaLista() ? "Descargada, falta comprobarla" : "Pendiente de preparar");
  pintarComprobarTarjeta();
  document.getElementById("bloque-mascotas").hidden = false;
  document.getElementById("buscar-otra").hidden = !correoSesionCuenta;   // la cuenta provisional solo admite una mascota
  if (!datosListos) {
    caja.classList.remove("estado-plan--plegado");
    document.getElementById("estado-plan-abrir").hidden = true;
    planListo = planProbable = false;
    pintarComprobarTarjeta();
    document.getElementById("plan-cobertura-parcial").hidden = true;
    ponerTextoPlan("estado-plan-titulo", "No hemos podido cargar tu plan");
    ponerTextoPlan("estado-plan-sub", "Vuelve a intentarlo para consultar tus datos.");
    sub.hidden = false;
    lista.hidden = true;
    document.querySelectorAll("[data-plan-mascota]").forEach((el) => (el.textContent = ""));
    boton.hidden = false;
    boton.textContent = "Reintentar";
    boton.onclick = () => location.reload();
    document.getElementById("probar-plan").hidden = true;
    return;
  }
  lista.hidden = false;
  // Cuenta vacía: los pasos del plan ya dicen qué añadir; no repetirlo debajo
  const cuentaVacia = !mascotas.length && !soloCuidador;
  const propias = document.getElementById("bloque-mascotas"), buscarOtra = document.getElementById("buscar-otra");
  propias.hidden = cuentaVacia;
  // Con la cuenta vacía ese bloque no se ve, pero buscar una mascota sigue a mano
  if (cuentaVacia === propias.contains(buscarOtra)) cuentaVacia ? propias.after(buscarOtra) : propias.append(buscarOtra);
  ponerTextoPlan("buscar-otra-titulo", cuentaVacia ? "¿Se ha perdido una mascota?" : "¿Se ha perdido otra mascota?");
  if (cuentaVacia && !personas.length && !contactosPedidos) document.getElementById("bloque-confianza").hidden = true;
  const r = resumenProteccion(mascotas, personas, tarjetaComprobada());
  const pasos = pasosDelPlan();
  const hechos = pasos.filter((p) => p.hecho).length;
  const siguiente = pasos.find((p) => !p.hecho);
  const antesListo = planListo;
  planListo = hechos === pasos.length;
  // Con algo pendiente, los pasos siempre a la vista; al completarlos se pliegan, y luego manda la persona
  lista.classList.toggle("estado-plan__lista--fija", !planListo);
  caja.classList.toggle("estado-plan--listo", planListo);
  if (!planListo || !antesListo) lista.open = !planListo;
  // Falta solo confirmar la tarjeta ya descargada: el simulacro no espera a eso
  const comprobarTarjeta = !!siguiente?.tarjeta && tarjetaLista();
  planProbable = planListo || comprobarTarjeta;
  pintarComprobarTarjeta(comprobarTarjeta && !soloCuidador);
  ponerTextoPlan("estado-plan-titulo", "Tu plan de emergencia");   // cómo va, debajo
  pintarMarcaPlan(planListo, planConocido && !antesListo);
  planConocido = true;
  const avisoCobertura = document.getElementById("plan-cobertura-parcial");
  avisoCobertura.hidden = !(r.tieneCuidador && !r.coberturaIntegral);
  ponerTextoPlan("estado-plan-sub", planListo ? "Preparado." : hechos === 0 ? (planEmpezado() ? "Te quedan tres pasos" : "Empieza con estos tres pasos") : hechos === 2 ? "Te queda un paso" : "Te quedan dos pasos");
  sub.hidden = false;
  boton.hidden = planProbable || !!soloCuidador;
  if (siguiente) { boton.textContent = siguiente.boton; boton.onclick = siguiente.accion; }
  pintarPasosPlan(pasos);
  // Las recomendaciones, solo con el plan listo: antes distraen de lo que falta
  const recomendado = [];
  if (planListo && mascotas.some((m) => !fichaCompleta(m))) recomendado.push("Recomendado: completa los datos de sus fichas.");
  if (planListo && !leerMarca(CONTACTO_YA_GUARDADO)) recomendado.push("Recomendado: guarda AlertaPatas en tus contactos de correo.");
  document.getElementById("estado-plan-recomendado").replaceChildren(...recomendado.map((t) => { const li = document.createElement("li"); li.textContent = t; return li; }));
  document.querySelectorAll("[data-plan-mascota]").forEach((el) => {
    const m = mascotas.find((x) => x.id === el.dataset.planMascota);
    if (m) pintarContactosDeMascota(el, m);
  });
  plegarPlanEnBusqueda(caja, pasos.length - hechos);
  pintarHojaCuidados();
  pintarAutorizacion();
  if (typeof pintarProbarPlan === "function") pintarProbarPlan();
  // Recompensas de suscripción no activas hasta definir el modelo comercial.
  if (typeof mostrarInvitacionComunidad === "function") mostrarInvitacionComunidad();
}
// Con el plan preparado. Se dibuja solo cuando se acaba de completar
let planConocido = false;
function pintarMarcaPlan(listo, recien) {
  const marca = document.getElementById("estado-plan-marca");
  marca.hidden = !listo;
  if (!listo) return marca.classList.remove("marca-dibuja");
  if (!marca.innerHTML) marca.innerHTML = TRAZO_MARCA;   // js/conexion.js
  if (!recien) return;
  marca.classList.add("marca-dibuja");
  marca.addEventListener("animationend", (e) => { if (e.target !== marca) marca.classList.remove("marca-dibuja"); });
}
// Algo hay ya hecho, aunque ningún paso esté completo para todas las mascotas
const planEmpezado = () => mascotas.some((m) => tieneCuidadoBasico(m) || coberturaDeMascota(m).length) || tarjetaLista();
// Mientras se busca a una mascota, lo urgente es eso: el plan, en una línea que se puede abrir
let planAbierto = false;
function plegarPlanEnBusqueda(caja, faltan) {
  const plegar = !planAbierto && mascotas.some((m) => m.modo_perdida) && !(typeof ultimaPrueba !== "undefined" && ultimaPrueba && !ultimaPrueba.terminado_en);
  caja.classList.toggle("estado-plan--plegado", plegar);
  document.getElementById("estado-plan-abrir").hidden = !plegar;
  ponerTextoPlan("estado-plan-resumen", !faltan ? (typeof simulacroSinAyuda === "function" && simulacroSinAyuda() ? "Completo" : "Preparado") : faltan === 1 ? "Falta un paso" : "Faltan " + faltan + " pasos");
}
document.getElementById("estado-plan-abrir").addEventListener("click", () => {
  planAbierto = true;
  actualizarPlan();
  const titulo = document.getElementById("estado-plan-titulo");
  titulo.setAttribute("tabindex", "-1");
  titulo.focus({ preventScroll: true });
});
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

// La autorización para el veterinario: una mascota y una persona por hoja. Es un borrador y no se guarda nada.
let autorizada = { mascota: null, contacto: undefined };   // contacto: "" para escribirlo a mano; sin tocar, el primero
function eleccionAutorizacion() {
  const contactos = contactosParaHoja();
  return { contactos, mascota: mascotas.find((m) => m.id === autorizada.mascota) || mascotas[0],
    contacto: autorizada.contacto === "" ? null : contactos.find((p) => p.id === autorizada.contacto) || contactos[0] || null };
}
function pintarAutorizacion() {
  const lista = document.getElementById("autorizacion-mascotas-lista"), { contactos, mascota, contacto } = eleccionAutorizacion();
  document.getElementById("autorizacion-mascotas").hidden = mascotas.length < 2;
  const firma = JSON.stringify([mascotas.map((m) => [m.id, m.nombre]), contactos.map((p) => [p.id, p.nombre, p.telefono])]);
  if (lista.dataset.firma === firma) return;
  lista.dataset.firma = firma;
  lista.replaceChildren(...mascotas.map((m) => opcionHoja("radio", "autorizacion_mascota", m.id, m === mascota, m.nombre)));
  document.getElementById("autorizacion-contactos-lista").replaceChildren(
    ...contactos.map((p) => opcionHoja("radio", "autorizacion_contacto", p.id, p === contacto, p.nombre, p.telefono)),
    opcionHoja("radio", "autorizacion_contacto", "", !contacto, "Lo escribo a mano"));
}
document.getElementById("autorizacion-mascotas-lista").addEventListener("change", (e) => { autorizada.mascota = e.target.value; });
document.getElementById("autorizacion-contactos-lista").addEventListener("change", (e) => { autorizada.contacto = e.target.value; });
document.getElementById("boton-pdf-autorizacion").addEventListener("click", async (e) => {
  const boton = e.currentTarget, { mascota, contacto } = eleccionAutorizacion();
  if (!mascota) return;
  boton.disabled = true;
  try { await pdfAutorizacion({ mascota, contacto, nombre: formPerfil.nombre.value.trim(), telefono: formPerfil.telefono.value.trim() }); }
  catch { mostrarAviso(aviso, "No hemos podido generar el PDF. Inténtalo de nuevo.", "error"); }
  finally { boton.disabled = false; }
});
