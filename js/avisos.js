/*
  avisos.js: la lista de "Alertas" en mi-cuenta.html
    · Alguien ha encontrado a tu mascota (desde su placa)
    · Alguien ha escaneado su placa mientras estaba en modo perdida
    · Le ha pasado algo a una persona de la que eres "de confianza" (desde su tarjeta)
    · Un contacto de confianza no puede cuidar de una mascota tuya (SQL 11 y 84)
  (usa "bd", "usuarioId", "aviso" y "crear", de conexion.js, mi-cuenta.js y confianza.js)
*/
let avisos = [];
let revisionAvisos = 0, limiteAvisos = 30, cargandoAvisos = false, avisosListos = false;
let anterioresVisibles = 5, hayMasAvisos = false;

// Si el aviso es de una mascota de otra persona (eres de confianza), se dice de quién es
const deQuien = (a) => a.propietario_id === usuarioId || !a.propietarios ? "" : " (de " + a.propietarios.nombre + ")";
// Icono de línea de cada tipo de alerta (estilos.css, «ICONOS DE LÍNEA»)
const ICONO_AVISO = { encontrada: "ubicacion", escaneo: "ojo", accidente: "ambulancia", confianza_baja: "personas", casa: "casa", perdida: "sirena",
  en_casa: "casa", busqueda_quitada: "sirena", objeto_encontrado: "llave", traspaso_mascota: "personas" };
const esEmergenciaAbierta = (a) => a.tipo === "accidente" && !a.terminado_en;

// ---------- Pendientes, nuevas y anteriores ----------
// · Pendientes: piden hacer algo. Siguen ahí aunque ya las hayas visto.
// · Nuevas: solo informan. Al verlas en pantalla quedan leídas y en la siguiente visita pasan a «Anteriores».
// · Anteriores: la persona ha pulsado «Ya está resuelta» (avisos_personales.oculto) o se han cerrado solas.
// Lo que se ve por primera vez en esta visita no cambia de sitio hasta la siguiente.
const vistasAhora = new Set();
const yaVista = (a) => a.leido && !vistasAhora.has(a.id);
const DIAS_PENDIENTE = 7;
const SOLO_INFORMAN = ["escaneo", "perdida", "en_casa", "busqueda_quitada", "traspaso_mascota"];   // basta con leerlas
const DE_BUSQUEDA = ["perdida", "en_casa", "busqueda_quitada"];   // la última sustituye a las anteriores
// La mascota perdida de otra persona sigue a la vista mientras la busca. Las tuyas ya salen en «Mascotas en búsqueda».
const ajenaEnBusqueda = (a) => a.tipo === "perdida" && !!a.mascotas?.modo_perdida && a.creado_por !== usuarioId && !mascotas.some((m) => m.id === a.mascota_id);
const soloInforma = (a) => SOLO_INFORMAN.includes(a.tipo) && !ajenaEnBusqueda(a);
const despuesDe = (fecha, a) => new Date(fecha) > new Date(a.creado_en);
function seCierraSola(a) {
  if (esEmergenciaAbierta(a)) return false;
  if (a.tipo === "accidente") return true;   // ya se ha dicho «Estoy bien» o ha terminado la prueba
  if (DE_BUSQUEDA.includes(a.tipo) && a.creado_por === usuarioId) return true;   // lo has hecho tú: no es una novedad
  if (a.tipo === "perdida" && avisos.some((b) => b.mascota_id === a.mascota_id && DE_BUSQUEDA.includes(b.tipo) && despuesDe(b.creado_en, a))) return true;
  if (ajenaEnBusqueda(a)) return false;
  if (SOLO_INFORMAN.includes(a.tipo)) return yaVista(a);
  if (a.tipo === "confianza_baja") return haElegidoOtraPersona(a);
  if (a.tipo === "encontrada") {
    if (avisos.some((b) => b.mascota_id === a.mascota_id && ["en_casa", "busqueda_quitada"].includes(b.tipo) && despuesDe(b.creado_en, a))) return true;
    if (a.mascotas?.modo_perdida) return false;   // todavía la estáis buscando
  }
  return yaVista(a) && Date.now() - new Date(a.creado_en) > DIAS_PENDIENTE * 86400000;
}
// Después de la alerta se ha asignado un contacto a cada mascota que se quedó sin él.
// Si eran varias, la alerta no lleva mascota y sus nombres van en «lugar» (SQL 67).
function haElegidoOtraPersona(a) {
  const nombres = a.mascota_id ? [] : (a.lugar || "").split(", ").filter(Boolean);
  const afectadas = mascotas.filter((m) => a.mascota_id ? m.id === a.mascota_id : nombres.includes(m.nombre));
  return afectadas.length > 0 && afectadas.every((m) => personas.some((p) => p.estado === "aceptada" &&
    (p.confianza_mascotas || []).some((c) => c.mascota_id === m.id && (c.creado_en && despuesDe(c.creado_en, a) || p.aceptada_en && despuesDe(p.aceptada_en, a)))));
}
const esAnterior = (a) => !esEmergenciaAbierta(a) && (a.oculto || seCierraSola(a));

// Cuál se ha escaneado, si es una pieza comprada (SQL 96). Lo impreso lleva siempre el mismo QR y no se distingue
const piezaDeAviso = (a) => (a.pieza_forma === "llavero" ? "tu llavero" : a.pieza_forma ? "tu tarjeta" : "tu tarjeta de emergencia") + (a.pieza_nombre ? " «" + a.pieza_nombre + "»" : "");
const TEXTO_AVISO = {
  traspaso_mascota: a => a.propietario_id === usuarioId
    ? "Ahora gestionas la ficha de " + (a.mascotas?.nombre || "tu mascota")
    : "Ha cambiado la persona que gestiona la ficha de " + (a.mascotas?.nombre || "la mascota"),
  objeto_encontrado: () => "Han encontrado un objeto tuyo",
  encontrada: (a) => "Han visto o encontrado a " + (a.mascotas ? a.mascotas.nombre : "tu mascota") + deQuien(a),
  escaneo: (a) => "Han escaneado la placa de " + (a.mascotas ? a.mascotas.nombre : "tu mascota") + deQuien(a),
  accidente: (a) => a.terminado_en && !a.es_prueba ? "Aviso de emergencia cerrado" : a.es_prueba   // «Hacer un simulacro» (SQL 30)
    ? (a.propietario_id === usuarioId ? "Has hecho un simulacro de emergencia"
      : (a.propietarios ? a.propietarios.nombre : "Alguien") + " ha hecho un simulacro de emergencia. No ha pasado nada")
    : a.propietario_id === usuarioId
    ? "Alguien ha usado " + piezaDeAviso(a) + ": estamos avisando a tus contactos de confianza"
    : (a.propietarios ? a.propietarios.nombre : "Alguien") + " necesita tu ayuda con sus mascotas",
  perdida: (a) => (a.creado_por === usuarioId
    ? "Has empezado la búsqueda de " + (a.mascotas ? a.mascotas.nombre : "tu mascota")
    : (a.mascotas ? a.mascotas.nombre : "Una mascota") + " se ha perdido" + deQuien(a)),
  // Fin del modo búsqueda (SQL 33)
  en_casa: (a) => (a.creado_por === usuarioId
    ? (a.mascotas ? a.mascotas.nombre : "Tu mascota") + " ya está en casa"
    : "¡" + (a.mascotas ? a.mascotas.nombre : "La mascota") + " ya está en casa!" + deQuien(a)),
  busqueda_quitada: (a) => (a.creado_por === usuarioId
    ? "Has finalizado la búsqueda de " + (a.mascotas ? a.mascotas.nombre : "tu mascota")
    : "Ya no se busca a " + (a.mascotas ? a.mascotas.nombre : "la mascota") + deQuien(a)),
  casa: (a) => a.propietario_id === usuarioId
    ? (a.casa_nombre ? "Alguien ha avisado con el cartel de «" + a.casa_nombre + "»: puede pasar algo en esa casa"
      : "Alguien ha avisado con tu cartel de emergencia: puede pasar algo en casa")
    : "Puede pasar algo en casa de " + (a.propietarios ? a.propietarios.nombre : "alguien que confía en ti")
      + (a.casa_nombre ? " («" + a.casa_nombre + "»)" : ""),   // solo si tiene más de una (SQL 81)
  // En "mensaje" va el nombre del contacto de confianza. Si cuidaba de varias mascotas
  // hay un solo aviso, sin mascota, y sus nombres van en "lugar" (SQL 67)
  confianza_baja: (a) => (a.mensaje || "Un contacto de confianza") + " no puede cuidar de " +
    (a.mascotas ? a.mascotas.nombre : a.lugar || "tus mascotas") + (esAnterior(a) ? "" : ". Elige a otra persona"),
};

async function cargarAvisos() {
  const revision = ++revisionAvisos;
  const mas = document.getElementById("avisos-mas"), reintentar = document.getElementById("avisos-reintentar");
  cargandoAvisos = true; mas.disabled = true; reintentar.disabled = true;
  try {
    const campos = "id, propietario_id, mascota_id, tipo, leido, creado_en, creado_por, terminado_en, es_prueba, casa_nombre, pieza_forma, pieza_nombre, mascotas(nombre, especie, fotos, modo_perdida), avisos_personales(leido, oculto, eliminada), aportaciones_emergencia_v2(creado_en,mensaje,lugar,telefono,latitud,longitud)";
    // Las emergencias abiertas no dependen de la página de historial cargada.
    const [historial, abiertas] = await Promise.all([
      bd.from("avisos").select(campos).order("creado_en",{ascending:false}).order("id",{ascending:false}).limit(limiteAvisos),
      bd.from("avisos").select(campos).eq("tipo","accidente").is("terminado_en",null).order("creado_en",{ascending:false}).order("id",{ascending:false}).limit(100)
    ]);
    const {data,error} = historial;
    if (revision !== revisionAvisos) return;
    if (error || abiertas.error) throw error || abiertas.error;
    // Si una lectura devuelve el mismo ID, prima el estado cerrado para no volver a ofrecer una emergencia terminada.
    const porId = new Map((abiertas.data||[]).map(a=>[a.id,a]));
    for (const a of data||[]) if (!porId.has(a.id) || a.terminado_en) porId.set(a.id,a);
    // De quién es cada una y lo que escribió quien avisó, solo si puedes verlo ahora (SQL 75)
    const [personasDeAvisos, detalles] = await Promise.all([
      personasRelacionadas([...porId.values()].map(a=>a.propietario_id).filter(id=>id!==usuarioId)),
      porId.size ? bd.rpc("detalles_avisos_v2",{p_ids:[...porId.keys()]}) : {data:[]}
    ]);
    if (detalles.error) throw detalles.error;
    if (revision !== revisionAvisos) return;
    for (const a of porId.values()) a.propietarios = personasDeAvisos.get(a.propietario_id) || null;
    for (const d of detalles.data||[]) Object.assign(porId.get(d.id)||{},d);
    avisos = [...porId.values()].map(a=>{
      const mio=(a.avisos_personales||[])[0]||{};
      a.leido=!!mio.leido||(a.propietario_id===usuarioId&&!!a.leido);
      a.oculto=!!mio.oculto;
      a.eliminada=!!mio.eliminada;
      return a;
    }).filter(a=>!a.eliminada);   // la has quitado de tu lista
    // Las emergencias abiertas visibles encabezan la lista, aunque sean anteriores.
    avisos.sort((a,b)=>Number(esEmergenciaAbierta(b))-Number(esEmergenciaAbierta(a)) || (new Date(b.creado_en)-new Date(a.creado_en)));
    document.getElementById("avisos-limite-abiertas").hidden = (abiertas.data||[]).length < 100;
    document.getElementById("avisos-error-carga").hidden = reintentar.hidden = true;
    hayMasAvisos = (data||[]).length >= limiteAvisos;
    avisosListos = true;
    // Una alerta terminada no deja su notificación puesta en este aparato
    const terminadas = new Set(avisos.filter(a=>a.terminado_en).map(a=>"aviso-"+a.id));
    quitarNotificaciones(n=>terminadas.has(n.tag));   // js/app.js
    pintarAvisos();
  } catch {
    if (revision !== revisionAvisos) return;
    document.getElementById("avisos-error-carga").hidden = reintentar.hidden = false;
    document.getElementById("sin-avisos").hidden = true;
  } finally { if (revision===revisionAvisos) { cargandoAvisos=false; mas.disabled=false; reintentar.disabled=false; } }
}
document.getElementById("avisos-mas").addEventListener("click",()=>{
  if (cargandoAvisos) return;
  const quedan = avisos.filter(esAnterior).length > anterioresVisibles;
  anterioresVisibles += 30;
  if (quedan) return pintarAvisos();   // primero, las que ya están cargadas
  limiteAvisos+=30; cargarAvisos();
});
document.getElementById("avisos-reintentar").addEventListener("click",()=>cargarAvisos());

// Guarda el estado personal de una alerta: leida, y oculto = «ya está resuelta»
function guardarEstadoPersonal(a, cambios) {
  return bd.from("avisos_personales")
    .upsert({ aviso_id: a.id, usuario_id: usuarioId, ...cambios }, { onConflict: "aviso_id,usuario_id" });
}

function repintarAvisos() { if (avisosListos) pintarAvisos(); }

function pintarAvisos() {
  const el = (id) => document.getElementById(id);
  const abiertas = avisos.filter(esEmergenciaAbierta);
  const anteriores = avisos.filter(esAnterior);
  const quedan = avisos.filter((a) => !esEmergenciaAbierta(a) && !esAnterior(a));
  const pendientes = quedan.filter((a) => !soloInforma(a)), nuevas = quedan.filter(soloInforma);

  el("sin-avisos").hidden = avisos.length > 0;
  el("avisos-abiertos").hidden = !abiertas.length;
  el("lista-avisos-abiertos").replaceChildren(...abiertas.map((a) => tarjetaDeAviso(a)));

  el("avisos-pendientes-titulo").hidden = !pendientes.length && (!anteriores.length || abiertas.length > 0 || nuevas.length > 0);
  el("sin-pendientes").hidden = quedan.length > 0 || abiertas.length > 0 || !anteriores.length;
  el("lista-avisos").replaceChildren(...pendientes.map((a) => tarjetaDeAviso(a)));

  el("avisos-nuevas-titulo").hidden = el("lista-nuevas").hidden = !nuevas.length;
  el("lista-nuevas").replaceChildren(...nuevas.map((a) => filaDeAviso(a, true)));

  el("avisos-anteriores-titulo").hidden = el("lista-anteriores").hidden = !anteriores.length;
  el("lista-anteriores").replaceChildren(...anteriores.slice(0, anterioresVisibles).map((a) => filaDeAviso(a)));
  el("avisos-mas").hidden = anteriores.length <= anterioresVisibles && !hayMasAvisos;
  pintarBusquedasEnAlertas();

  // Número rojo en «Alertas» de la barra de abajo (js/mi-cuenta.js).
  // Si se llega desde el enlace de un email, la página se abre directamente en «Alertas».
  actualizarContadorAlertas();
  vigilarVistas();
}

// ---------- Leídas al verlas ----------
// Una alerta queda leída cuando lleva un segundo en pantalla. Las emergencias abiertas, no: esas hay que tocarlas.
const AL_VERLA = 1000;
let vigilanteVistas = null;
function vigilarVistas() {
  vigilanteVistas?.disconnect();
  if (!("IntersectionObserver" in window)) return;
  const relojes = new Map();
  const vigilante = vigilanteVistas = new IntersectionObserver((entradas) => entradas.forEach(({ target, isIntersecting }) => {
    clearTimeout(relojes.get(target));
    if (isIntersecting) relojes.set(target, setTimeout(() => {
      if (vigilante !== vigilanteVistas || document.visibilityState !== "visible") return;
      vigilante.unobserve(target);
      marcarVistas([target.dataset.avisoId]);
    }, AL_VERLA));
  }), { rootMargin: "0px 0px -90px 0px" });   // lo que tapa la barra de abajo no cuenta
  // Se vigila la línea del título, que cabe siempre en la pantalla
  document.querySelectorAll("#lista-avisos .aviso-item, #lista-nuevas .aviso-anterior, #lista-anteriores .aviso-anterior").forEach((el) => {
    const a = avisos.find((x) => x.id === el.dataset.avisoId);
    if (!a || a.leido) return;
    const titulo = el.querySelector("summary, .aviso-item__cabecera") || el;
    titulo.dataset.avisoId = a.id;
    vigilante.observe(titulo);
  });
}
async function marcarVistas(ids) {
  const lista = avisos.filter((a) => ids.includes(a.id) && !a.leido && !a.guardandoLeido && !esEmergenciaAbierta(a));
  if (!lista.length) return;
  lista.forEach((a) => { a.guardandoLeido = true; vistasAhora.add(a.id); });
  try {
    const { error } = await bd.from("avisos_personales").upsert(
      lista.map((a) => ({ aviso_id: a.id, usuario_id: usuarioId, leido: true })), { onConflict: "aviso_id,usuario_id" });
    if (error) throw error;
    // La lista ha podido recargarse mientras se guardaba
    avisos.forEach((a) => { if (ids.includes(a.id)) a.leido = true; });
    actualizarContadorAlertas();
  } catch { /* sigue sin leer: se vuelve a intentar la próxima vez que se vea */ }
  finally { lista.forEach((a) => { a.guardandoLeido = false; }); }
}
// Se llama al entrar en «Alertas», al salir (js/mi-cuenta.js) y al volver a la app
function nuevaVisitaAlertas() { vistasAhora.clear(); repintarAvisos(); }

function pintarBusquedasEnAlertas() {
  const panel = document.getElementById("avisos-busquedas");
  const lista = document.getElementById("avisos-busquedas-lista");
  if (!panel || !lista) return;
  const enBusqueda = mascotas.filter(m=>m.modo_perdida);
  panel.hidden = !enBusqueda.length;
  lista.replaceChildren(...enBusqueda.map(m=>{
    const li = crear("li"), ir = crear("button","fila-enlace");
    ir.type = "button";
    ir.append(crear("strong","","Buscando a " + m.nombre));
    if (m.perdida_desde) ir.append(crear("small","",desdeCuando(m.perdida_desde)));
    ir.addEventListener("click",()=>irABloquePlan("bloque-busquedas-activas"));   // js/plan.js
    li.append(ir);
    return li;
  }));
}

const tituloDeAviso = (a) => TEXTO_AVISO[a.tipo] ? TEXTO_AVISO[a.tipo](a) : "Alerta";

// Una alerta nueva o anterior: una línea que se abre al tocarla para ver los detalles
function filaDeAviso(a, nueva = false) {
  const fila = crear("details", "aviso-anterior" + (nueva ? " aviso-anterior--nueva" : ""));
  fila.dataset.avisoId = a.id;
  const resumen = crear("summary", "i i-" + (ICONO_AVISO[a.tipo] || "campana"));
  const fecha = new Date(a.creado_en), esteAnio = fecha.getFullYear() === new Date().getFullYear();
  resumen.append(crear("span", "aviso-anterior__titulo", tituloDeAviso(a)),
    crear("span", "aviso-anterior__fecha", fecha.toLocaleDateString("es-ES",
      { day: "numeric", month: "short", ...(esteAnio ? {} : { year: "numeric" }) })));
  fila.append(resumen);
  fila.alAbrir = () => { if (fila.children.length === 1) fila.append(tarjetaDeAviso(a, true)); };   // antes de deslizarse (js/app.js)
  fila.addEventListener("toggle", () => { if (fila.open) fila.alAbrir(); });
  return fila;
}

// Botón que pasa una alerta a «Anteriores» o la devuelve a «Pendientes»
function botonResuelta(a, resuelta) {
  const boton = crear("button", "boton boton--pequeno boton--secundario", resuelta ? "Ya está resuelta" : "Volver a pendientes");
  boton.type = "button";
  boton.addEventListener("click", async (e) => {
    e.stopPropagation();
    boton.disabled = true;
    try {
      const { error } = await guardarEstadoPersonal(a, { leido: true, oculto: resuelta });
      if (error) throw error;
      // Sale de su lista y aparece en la otra. En la ficha de una mascota que cuidas (js/confianza.js) no se mueve
      if (boton.closest("#apartado-alertas")) await plegarAlBorrar(boton.closest(".aviso-anterior") || boton.closest(".aviso-item"));
      await cargarAvisos();
      mostrarAviso(aviso, resuelta ? "Guardada en «Anteriores»." : "Está otra vez en «Pendientes».");
    } catch { mostrarAviso(aviso, "No hemos podido guardar el cambio. Vuelve a intentarlo.", "error"); }
    finally { boton.disabled = false; }
  });
  return boton;
}

// Papelera de una alerta anterior (SQL 69). Si es tuya se elimina para todo el mundo;
// si eres contacto de confianza, solo desaparece de tu lista.
function papeleraDeAviso(a) {
  const boton = crear("button", "aviso-anterior__papelera i i-solo i-papelera");
  boton.type = "button";
  boton.title = "Eliminar alerta";
  boton.setAttribute("aria-label", "Eliminar alerta");
  boton.addEventListener("click", async () => {
    const mia = a.propietario_id === usuarioId || mascotas.some((m) => m.id === a.mascota_id);
    const compartida = mia && ["encontrada", "escaneo", "perdida", "en_casa", "busqueda_quitada", "accidente", "casa"].includes(a.tipo);
    if (!(await confirmarEliminarAlertas("¿Eliminar esta alerta?", mia
      ? (compartida ? "También desaparecerá para las demás personas que la ven. No se puede deshacer." : "No se puede deshacer.")
      : "Desaparecerá solo de tu lista. No se puede deshacer."))) return;
    boton.disabled = true;
    try {
      const { error } = await bd.rpc("eliminar_alerta_v2", { p_aviso: a.id });
      if (error) throw error;
      await plegarAlBorrar(boton.closest(".aviso-anterior") || boton.closest(".aviso-item"));   // js/conexion.js
      await cargarAvisos();
      mostrarAviso(aviso, "Alerta eliminada.");
    } catch { mostrarAviso(aviso, "No hemos podido eliminar la alerta. Vuelve a intentarlo.", "error"); }
    finally { boton.disabled = false; }
  });
  return boton;
}
function confirmarEliminarAlertas(titulo, texto) {
  const ventana = document.getElementById("ventana-eliminar-alertas");
  document.getElementById("eliminar-alertas-titulo").textContent = titulo;
  document.getElementById("eliminar-alertas-texto").textContent = texto;
  return new Promise((resolver) => {
    ventana.returnValue = "";
    ventana.addEventListener("close", () => resolver(ventana.returnValue === "eliminar"), { once: true });
    ventana.showModal();
  });
}

// Ajustes → «Alertas anteriores»: cuánto se guardan (propietarios.alertas_meses, SQL 69)
let mesesGuardados = 12;
const selectorMeses = document.getElementById("alertas-meses");
function mostrarMesesAlertas(meses) {
  mesesGuardados = [1, 3, 6, 12].includes(meses) ? meses : 12;
  selectorMeses.value = String(mesesGuardados);
}
selectorMeses.addEventListener("change", async () => {
  const meses = Number(selectorMeses.value), enTexto = meses === 1 ? "1 mes" : meses + " meses";
  if (meses < mesesGuardados && !(await confirmarEliminarAlertas("¿Guardar las alertas solo " + enTexto + "?",
    "Se eliminarán ahora las alertas anteriores con más de " + enTexto + ". No se puede deshacer."))) return mostrarMesesAlertas(mesesGuardados);
  selectorMeses.disabled = true;
  try {
    const { error } = await bd.from("propietarios").update({ alertas_meses: meses }).eq("id", usuarioId);
    if (error) throw error;
    if (meses < mesesGuardados) cargarAvisos();   // las que ya han cumplido el plazo desaparecen ahora
    mostrarMesesAlertas(meses);
    mostrarAviso(aviso, "Guardado. Las alertas anteriores se eliminarán " + (meses === 1 ? "al cabo de " : "a los ") + enTexto + ".");
  } catch {
    mostrarMesesAlertas(mesesGuardados);
    mostrarAviso(aviso, "No hemos podido guardar el cambio. Vuelve a intentarlo.", "error");
  } finally { selectorMeses.disabled = false; }
});

// La tarjeta de una alerta: en «Pendientes», en la ficha de una mascota que cuidas (js/confianza.js)
// o dentro de una línea de «Nuevas» o «Anteriores» (enFila: el título ya se ve en la línea)
function tarjetaDeAviso(a, enFila = false) {
  const anterior = esAnterior(a), sinLeer = !yaVista(a) && !anterior;
  const tarjeta = crear("article", "aviso-item" + (sinLeer ? " aviso-item--nuevo" : "") +
    (esEmergenciaAbierta(a) && !a.es_prueba ? " aviso-item--urgente" : ""));
  tarjeta.dataset.avisoId = a.id;
  // Cabecera: punto naranja si está sin leer, y título
  if (!enFila) {
    const cabecera = crear("div", "aviso-item__cabecera");
    if (sinLeer) {
      const punto = crear(esEmergenciaAbierta(a) ? "button" : "span", "aviso-item__punto");
      if (esEmergenciaAbierta(a)) {
        punto.type = "button";
        punto.title = "Marcar como leída";
        punto.setAttribute("aria-label", "Sin leer. Marcar como leída");
      }
      cabecera.append(punto);
      // Al tocar la alerta (o cualquier botón suyo) deja de estar sin leer
      tarjeta.addEventListener("click", () => marcarLeido(a, tarjeta));
    }
    cabecera.append(crear("h3", "i i-" + (ICONO_AVISO[a.tipo] || "campana"), tituloDeAviso(a)));
    tarjeta.append(cabecera);
  }
  if (enFila && anterior) tarjeta.append(papeleraDeAviso(a));
  if (esEmergenciaAbierta(a)) tarjeta.append(crear("p","aviso-item__estado", a.es_prueba ? "Simulacro abierto" : "Emergencia abierta"));
  tarjeta.append(crear("p", "aviso-item__fecha", cuandoFue(a.creado_en)));   // js/conexion.js

  if (a.mensaje && !a.es_prueba && a.tipo !== "confianza_baja") tarjeta.append(crear("p", "aviso-item__mensaje",
    a.tipo === "traspaso_mascota" ? a.mensaje : "«" + a.mensaje + "»"));
  if (a.lugar && a.tipo !== "confianza_baja") tarjeta.append(crear("p", "i i-ubicacion", a.lugar));

  if (a.tipo === "objeto_encontrado") {
    if (a.pieza_forma) tarjeta.append(crear("p", "", "Han escaneado " + piezaDeAviso(a) + "."));
    tarjeta.append(crear("p", "objeto-aviso-nota", "Objeto perdido · No se ha activado el plan de emergencia."));
  }
  if (["encontrada","objeto_encontrado"].includes(a.tipo) && (a.telefono || a.email_contacto)) tarjeta.append(crear("p","grupo__nota","Comprueba la información antes de quedar. Nunca pagues por adelantado para recuperar tu mascota o un objeto."));
  const deContacto = a.tipo === "perdida" && !anterior && busquedasContacto.get(a.mascota_id);   // js/confianza.js (SQL 91)
  if (deContacto && !deContacto.soy_yo) tarjeta.append(crear("p", "", deContacto.nombre + " cuidaba de " + (a.mascotas?.nombre || "la mascota") + " y lleva la búsqueda."));
  if (a.tipo === "escaneo" && !anterior) tarjeta.append(crear("p", "grupo__nota", "Puede ser alguien que acaba de encontrar a tu mascota, o solo curiosidad. Si te deja un mensaje, lo verás aquí."));
  const acciones = crear("div", "persona__acciones");
  // Algo pasa en casa: lo primero es poder pedir ayuda
  if (a.tipo === "casa" && !anterior) {
    tarjeta.append(crear("p", "grupo__nota", "Si alguien puede estar en peligro, llama al 112."));
    const emergencias = crear("a", "boton boton--pequeno boton--alerta i i-telefono", "Llamar al 112");
    emergencias.href = "tel:112";
    acciones.append(emergencias);
  }
  if (esEmergenciaAbierta(a) && a.propietario_id === usuarioId) {
    const seguimiento = crear("button","boton boton--pequeno","Ver seguimiento");
    seguimiento.type = "button";
    seguimiento.addEventListener("click", async () => {
      seguimiento.disabled = true;
      try { await abrirSeguimientoAviso(a.id); }
      finally { seguimiento.disabled = false; }
    });
    acciones.append(seguimiento);
  }
  // Emergencia de otra persona: responder o ver las mascotas que cuidas (js/encargos.js)
  const encargo = esEmergenciaAbierta(a) && typeof encargos !== "undefined" && encargos.find(e => e.id === a.id && e.mascotas);
  if (encargo) {
    const ir = crear("a", "boton boton--pequeno", encargo.estado === "pendiente" ? "Responder" : "Ver las mascotas que cuidas");
    ir.href = enlaceEncargo(encargo);
    acciones.append(ir);
  }
  if (a.telefono) {
    const llamar = crear("a", "boton boton--pequeno i i-telefono", matchMedia("(pointer: coarse)").matches ? "Llamar" : "Llamar al " + a.telefono);
    llamar.setAttribute("aria-label", "Llamar al " + a.telefono);
    llamar.href = "tel:" + a.telefono.replace(/[^\d+]/g, "");
    acciones.append(llamar);
    const numero = telefonoParaWhatsApp(a.telefono);   // js/conexion.js
    if (numero) {
      const nombre = a.tipo === "objeto_encontrado" ? "un objeto que he perdido" : a.mascotas ? a.mascotas.nombre : "mi mascota";
      const whatsapp = crear("a", "boton boton--pequeno boton--whatsapp i i-whatsapp", "WhatsApp");
      whatsapp.href = "https://wa.me/" + numero + "?text=" + encodeURIComponent("Hola, te escribo por tu aviso de AlertaPatas sobre " + nombre + ". ¡Gracias por avisar!");
      whatsapp.target = "_blank";
      whatsapp.rel = "noopener";
      acciones.append(whatsapp);
    }
  }
  if (a.tipo === "objeto_encontrado" && a.email_contacto && /^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(a.email_contacto)) {
    const correo = crear("a", "boton boton--pequeno boton--secundario i i-correo-ok", "Escribir por email");
    correo.href = "mailto:" + encodeURIComponent(a.email_contacto).replace(/%40/g, "@")
      + "?subject=" + encodeURIComponent("Gracias por encontrar mi objeto · AlertaPatas");
    acciones.append(correo);
  }
  // Abre la ficha de la mascota, donde se eligen sus contactos de confianza (js/mi-cuenta.js)
  // Si eran varias, un botón por mascota: cada una tiene sus contactos.
  if ((a.tipo === "confianza_baja" || a.tipo === "traspaso_mascota") && a.propietario_id === usuarioId) {
    const nombres = a.mascota_id ? [] : (a.lugar || "").split(", ");
    const afectadas = mascotas.filter((m) => a.mascota_id ? m.id === a.mascota_id : a.tipo === "confianza_baja" && nombres.includes(m.nombre));
    afectadas.forEach((m) => {
      const elegir = crear("button", "boton boton--pequeno i i-personas", a.tipo === "traspaso_mascota" ? "Revisar ficha y contactos"
        : "Elegir a otra persona" + (afectadas.length > 1 ? " para " + m.nombre : ""));
      elegir.type = "button";
      elegir.addEventListener("click", () => abrirFicha(m, "cuidadores"));
      acciones.append(elegir);
    });
  }
  let cajaMapa = null;
  if (Number.isFinite(a.latitud) && Number.isFinite(a.longitud) && Math.abs(a.latitud)<=90 && Math.abs(a.longitud)<=180) {
    cajaMapa = crear("div", "mapa-aviso");
    cajaMapa.hidden = true;
    const mapa = crear("button", "boton boton--pequeno boton--secundario i i-mapa", "Ver en el mapa");
    mapa.type = "button";
    mapa.addEventListener("click", () => {
      cajaMapa.hidden = !cajaMapa.hidden;
      mapa.textContent = cajaMapa.hidden ? "Ver en el mapa" : "Ocultar el mapa";
      if (!cajaMapa.hidden) mostrarMapa(cajaMapa, a);
    });
    acciones.append(mapa);
  }
  // Las que piden hacer algo se pueden cerrar a mano; las que solo informan pasan solas al leerlas
  if (!anterior && !esEmergenciaAbierta(a) && !SOLO_INFORMAN.includes(a.tipo)) acciones.append(botonResuelta(a, true));
  else if (anterior && a.oculto && !seCierraSola(a)) acciones.append(botonResuelta(a, false));
  if (acciones.children.length) tarjeta.append(acciones);
  if (cajaMapa) tarjeta.append(cajaMapa);
  if (a.propietario_id===usuarioId && a.tipo!=="escaneo") {   // el escaneo no pide ayuda a nadie
    const entregas=crear("div","");
    tarjeta.append(entregas);
    insertarResumenEntregas(entregas,a.id,{soloProblemas:true});   // en Alertas, solo si algo ha fallado
  }
  const aportaciones = (a.aportaciones_emergencia_v2 || []).slice().sort((x,y)=>new Date(x.creado_en)-new Date(y.creado_en));
  if (aportaciones.length) {
    const grupo = crear("section","aportaciones-aviso");
    grupo.append(crear("h4","","Información adicional (" + aportaciones.length + ")"));
    for (const x of aportaciones) {
      const item = crear("div","aportaciones-aviso__item");
      item.append(crear("p","aviso-item__fecha",new Date(x.creado_en).toLocaleString("es-ES")));
      if (x.mensaje) item.append(crear("p","",x.mensaje));
      if (x.lugar) item.append(crear("p","i i-ubicacion",x.lugar));
      if (x.telefono) {
        const a = crear("a","boton boton--pequeno i i-telefono","Llamar al " + x.telefono);
        a.href = "tel:" + x.telefono.replace(/[^\d+]/g,""); item.append(a);
      }
      if (Number.isFinite(x.latitud) && Number.isFinite(x.longitud)) {
        const a = crear("a","boton boton--pequeno boton--secundario i i-mapa","Ver ubicación");
        a.href = "https://www.google.com/maps/search/?api=1&query=" + x.latitud + "," + x.longitud;
        a.target = "_blank"; a.rel = "noopener"; item.append(a);
      }
      if (!x.mensaje && !x.lugar && !x.telefono && x.latitud == null) item.append(crear("p","grupo__nota","Sin detalles adicionales."));
      grupo.append(item);
    }
    tarjeta.append(grupo);
  }
  return tarjeta;
}

// Quita el punto de «sin leer» sin recargar la lista (así no se cierra el mapa si lo acabas de abrir)
async function marcarLeido(a, tarjeta) {
  if (a.leido || a.guardandoLeido) return;
  a.guardandoLeido = true;
  try {
    const { error } = await guardarEstadoPersonal(a, { leido: true });
    if (error) throw error;
  } catch { return mostrarAviso(aviso, "No hemos podido marcar la alerta como leída. Vuelve a intentarlo.", "error"); }
  finally { a.guardandoLeido = false; }
  a.leido = true;
  tarjeta.classList.remove("aviso-item--nuevo");
  tarjeta.querySelector(".aviso-item__punto")?.remove();
  actualizarContadorAlertas();   // js/mi-cuenta.js
}

// ---------- Mapa con el sitio donde la han encontrado ----------
// Usa Leaflet (js/leaflet/) con los mapas gratuitos de OpenStreetMap.
// El marcador es la foto de la mascota en un círculo con su nombre debajo
// (o una huella si no tiene foto).
async function cargarLeaflet() {
  if (window.L) return;
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "/js/leaflet/leaflet.css";
  document.head.append(css);
  await cargarScript("/js/leaflet/leaflet.js");   // cargarScript está en js/pdfs.js
}

async function fotoDeLaMascota(mascota) {
  const perfil = mascota && fotoDePerfil(mascota.fotos);   // js/especies.js
  if (!perfil) return null;
  return (await enlacesDeFotos([perfil.ruta]))[perfil.ruta] || null;   // js/conexion.js
}

// La lista incluye también las fichas que compartimos, no las que nos han confiado.
function mascotaPropiaParaBuscar(a) {
  // También la que cuidas y estás buscando tú (SQL 91)
  const deContacto = typeof cuidadas !== "undefined" && cuidadas.find(m => m.id === a.mascota_id && m.llevoBusqueda);
  return deContacto || (typeof mascotas !== "undefined" ? mascotas.find(m => m.id === a.mascota_id && m.modo_perdida) || null : null);
}
async function mostrarMapa(caja, a) {
  if (caja.dataset.listo) return;          // el mapa ya está hecho
  caja.dataset.listo = "si";
  try {
    await cargarLeaflet();
  } catch (e) {
    caja.textContent = "No se ha podido cargar el mapa.";
    delete caja.dataset.listo;
    return;
  }
  const foto = await fotoDeLaMascota(a.mascotas);
  const nombre = a.mascotas ? a.mascotas.nombre : "Aquí";

  // El dibujo del marcador
  const marcador = crear("div", "marcador");
  const circulo = crear("div", "marcador__foto", foto ? "" : (a.mascotas ? emojiDeEspecie(a.mascotas.especie) : "🐾"));
  if (foto) circulo.style.backgroundImage = "url('" + foto.replace(/'/g, "%27") + "')";
  marcador.append(crear("span", "marcador__nombre", nombre), circulo);

  const sitio = [a.latitud, a.longitud];
  const lienzo = crear("div", "mapa-aviso__mapa");
  caja.append(lienzo);
  const mapa = L.map(lienzo, { scrollWheelZoom: false }).setView(sitio, 16);
  capaDelMapa().addTo(mapa);
  L.marker(sitio, {
    icon: L.divIcon({ html: marcador, className: "", iconSize: [120, 100], iconAnchor: [60, 99] }),
    title: nombre,
  }).addTo(mapa);

  // Enlace para que el móvil abra su app de mapas con la ruta hasta allí.
  // En iPhone/iPad usamos Mapas de Apple (el enlace de Google se quedaba sin destino);
  // en el resto, Google Maps. Siempre ofrecemos la otra opción debajo.
  const destino = a.latitud + "," + a.longitud;
  const enlaceApple = "https://maps.apple.com/?daddr=" + destino + "&dirflg=d";
  const enlaceGoogle = "https://www.google.com/maps/dir/?api=1&destination=" + destino + "&travelmode=driving";
  const iphone = typeof esIphone === "function" && esIphone();   // esIphone está en js/app.js
  const enlaces = crear("p", "");
  const ir = crear("a", "mapa-aviso__ir", "Cómo llegar ↗");
  ir.href = iphone ? enlaceApple : enlaceGoogle;
  const otro = crear("a", "texto-suave", iphone ? "o con Google Maps" : "o con Mapas de Apple");
  otro.href = iphone ? enlaceGoogle : enlaceApple;
  // En el ordenador se abre en una pestaña nueva; en el móvil, directamente la app de mapas
  [ir, otro].forEach((enlace) => {
    if (!/android|iphone|ipad|ipod/i.test(navigator.userAgent) && !iphone) enlace.target = "_blank";
    enlace.rel = "noopener";
  });
  enlaces.append(ir, " ", otro);
  caja.append(enlaces);

  // Si sigue en modo búsqueda: mover la búsqueda a este sitio con un toque (js/comunidad.js)
  const mia = mascotaPropiaParaBuscar(a);
  if (mia && mia.modo_perdida && typeof buscarPorAqui === "function") {
    const buscar = crear("button", "boton boton--pequeno i i-buscar", "Buscar por aquí");
    buscar.type = "button";
    buscar.addEventListener("click", () => buscarPorAqui(mia, a.latitud, a.longitud));
    caja.append(buscar);
  }
}

// ---------- Avisos al momento, sin refrescar la página ----------
// Supabase nos "empuja" cada aviso nuevo en cuanto se crea (Realtime).
// Solo llegan los avisos que la persona tiene permiso para ver (las mismas reglas de siempre).
// Cuando llega uno: aparece arriba de la lista, suena un "ding", la pestaña muestra (1)
// y, si están activadas, sale una notificación del sistema.
let avisosSinVer = 0;
const tituloOriginal = document.title;

let canalAvisos = null;
let avisosConocidos = new Set();

function conectarCanal() {
  if (canalAvisos) bd.removeChannel(canalAvisos);
  canalAvisos = bd.channel("avisos-nuevos")
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "avisos" }, avisoNuevo)
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "avisos" }, () => { cargarAvisos(); if (typeof cargarEncargos === "function") cargarEncargos(); })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "aportaciones_emergencia_v2" }, () => cargarAvisos())
    .subscribe();
}

function escucharAvisos() {
  avisosConocidos = new Set(avisos.map((a) => a.id));
  conectarCanal();
  // Al volver a la pestaña o a la app: el móvil suele cortar la conexión mientras está
  // en segundo plano, así que la rehacemos y miramos si ha llegado algo mientras tanto
  document.addEventListener("visibilitychange", async () => {
    if (document.visibilityState !== "visible") return;
    avisosSinVer = 0;
    document.title = tituloOriginal;
    nuevaVisitaAlertas();
    if (!canalAvisos || canalAvisos.state !== "joined") conectarCanal();
    await cargarAvisos();
    const nuevos = avisos.filter((a) => !avisosConocidos.has(a.id));
    avisos.forEach((a) => avisosConocidos.add(a.id));
    if (nuevos.length) {
      mostrarAviso(aviso, nuevos.length === 1 ? "Tienes una alerta nueva" : "Tienes " + nuevos.length + " alertas nuevas");
      sonarDing();
    }
  });
  prepararBarraNotificaciones();
  prepararInterruptorNotificaciones();
}

// Ha terminado, o ya hay otra más nueva de esa búsqueda: no se anuncia como algo que esté pasando
function superada(leida) {
  const a = avisos.find((x) => x.id === leida.id) || leida;
  return !!a.terminado_en || DE_BUSQUEDA.includes(a.tipo) && avisos.some((x) => x.mascota_id === a.mascota_id
    && DE_BUSQUEDA.includes(x.tipo) && new Date(x.creado_en) > new Date(a.creado_en));
}
// La enseña sw.js, que ordena por su versión estas y las que llegan del servidor: ninguna atrasada tapa a la última,
// tampoco desde otra pestaña. false = no ha contestado (todavía es el sw.js anterior).
function pedirNotificacion(trabajador, datos) {
  return new Promise((ok) => {
    const canal = new MessageChannel();
    canal.port1.onmessage = () => { canal.port1.close(); ok(true); };
    setTimeout(() => { canal.port1.close(); ok(false); }, 3000);
    trabajador.postMessage({ tipo: "notificacion", datos }, [canal.port2]);
  });
}
async function avisoNuevo(cambio) {
  if (avisosConocidos.has(cambio.new.id)) return;     // ya lo teníamos
  avisosConocidos.add(cambio.new.id);
  if (typeof cargarEncargos === "function") cargarEncargos();   // js/encargos.js
  await cargarAvisos();                               // trae el aviso con el nombre de la mascota
  const a = avisos.find((x) => x.id === cambio.new.id) || cambio.new;
  // La búsqueda ha empezado o terminado desde otra cuenta: las tarjetas de «Plan» también cambian
  if (typeof cargarCuidadas === "function" && DE_BUSQUEDA.includes(a.tipo) && a.creado_por !== usuarioId)
    Promise.allSettled([cargarMascotas(), cargarCuidadas()]).then(repintarAvisos);
  if (superada(a)) return;   // ha cambiado mientras se cargaba
  const texto = TEXTO_AVISO[a.tipo] ? TEXTO_AVISO[a.tipo](a) : "Tienes una alerta nueva";

  // 1. Mensaje destacado arriba y la tarjeta del aviso parpadea
  mostrarAviso(aviso, "Alerta nueva: " + texto);   // "aviso" está en mi-cuenta.js
  const tarjeta = [...document.querySelectorAll("#lista-avisos .aviso-item, #lista-avisos-abiertos .aviso-item, #lista-nuevas .aviso-anterior")].find(el=>el.dataset.avisoId===a.id);
  if (tarjeta) tarjeta.classList.add("aviso-item--recien");

  // 2. Un "ding"
  sonarDing();

  // 3. Si la pestaña no está a la vista: (1) en el título y notificación del sistema
  if (document.visibilityState !== "visible") {
    avisosSinVer++;
    document.title = "(" + avisosSinVer + ") " + tituloOriginal;
    if ("Notification" in window && Notification.permission === "granted") {
      const registro = await navigator.serviceWorker?.getRegistration();
      if (superada(a)) return;   // ha podido cambiar en cada espera
      // La misma etiqueta y el mismo orden que la notificación del servidor (SQL 85): así nunca salen dos iguales
      const datos = { titulo: texto, cuerpo: (!a.es_prueba && a.mensaje) || "Entra para ver los detalles", url: "/mi-cuenta.html",
        etiqueta: DE_BUSQUEDA.includes(a.tipo) ? "busqueda-" + a.mascota_id : "aviso-" + a.id, version: Date.parse(a.creado_en) };
      if (registro?.active && await pedirNotificacion(registro.active, datos)) return;
      if (superada(a)) return;
      const opciones = { body: datos.cuerpo, icon: "/iconos/icono-192.png?v=5", tag: datos.etiqueta, data: { url: datos.url } };
      if (registro) registro.showNotification(texto, opciones);
      else new Notification(texto, opciones);
    }
  }
}

// Un "ding" corto hecho con el propio navegador (sin archivos de sonido).
// Los navegadores (sobre todo el iPhone) no dejan sonar nada hasta que la persona toca
// la página, así que "despertamos" el sonido en el primer toque y lo reutilizamos siempre.
let sonido = null;
function despertarSonido() {
  try {
    if (!sonido) sonido = new (window.AudioContext || window.webkitAudioContext)();
    if (sonido.state === "suspended") sonido.resume();
  } catch (e) { /* sin sonido, no pasa nada */ }
}
["pointerdown", "touchend", "keydown"].forEach((evento) =>
  document.addEventListener(evento, despertarSonido, { passive: true }));

function sonarDing() {
  try {
    despertarSonido();
    if (!sonido) return;
    [880, 1320].forEach((frecuencia, i) => {
      const nota = sonido.createOscillator();
      const volumen = sonido.createGain();
      nota.frequency.value = frecuencia;
      const empieza = sonido.currentTime + i * 0.15;
      volumen.gain.setValueAtTime(0.25, empieza);
      volumen.gain.exponentialRampToValueAtTime(0.001, empieza + 0.4);
      nota.connect(volumen).connect(sonido.destination);
      nota.start(empieza);
      nota.stop(empieza + 0.4);
    });
  } catch (e) { /* si el navegador no deja sonar, no pasa nada */ }
}

// Barra "Activar notificaciones": para que las alertas lleguen al móvil aunque AlertaPatas
// esté cerrada (las manda la función enviar-aviso de Supabase). Reutiliza lo de la Comunidad
// (puedeRecibirNotificaciones y activarNotificacionesMovil están en js/comunidad.js).
//   · Si este móvil puede y aún no las tiene → botón «Activar notificaciones».
//   · iPhone en Safari → los 3 pasos para añadirla a la pantalla de inicio. Safari y el icono no
//     comparten datos, así que Safari no sabe si el icono ya las tiene: si la cuenta ya recibe
//     notificaciones en un dispositivo Apple, primero se pregunta si es este.
//   · Ya activadas, permiso denegado, ordenador sin notificaciones o mensaje ocultado → nada.
//     (Los pasos quedan siempre en Ajustes, «Notificaciones».)
const NO_PREGUNTAR = "alertapatas-notificaciones-ahora-no";
async function tieneDispositivoApple() {
  const { data, error } = await bd.from("suscripciones_push").select("id")
    .eq("usuario_id", usuarioId).like("endpoint", "https://web.push.apple.com/%").limit(1);
  if (error) throw error;
  return data.length > 0;
}
async function prepararBarraNotificaciones() {
  const barra = document.getElementById("barra-notificaciones");
  const iphone = document.getElementById("notificaciones-iphone");
  const boton = document.getElementById("boton-notificaciones");
  const pregunta = document.getElementById("notificaciones-pregunta-iphone");
  const esEste = document.getElementById("notificaciones-es-este");
  const otro = document.getElementById("notificaciones-otro");
  const ocultar = document.getElementById("notificaciones-ocultar");
  let mostrar = "nada";
  try {
    if (localStorage.getItem(NO_PREGUNTAR)) mostrar = "nada";
    else if (puedeRecibirNotificaciones()) {
      if (Notification.permission !== "denied") {
        const registro = await navigator.serviceWorker.getRegistration();
        const sub = registro && (await registro.pushManager.getSubscription());
        if (!sub || Notification.permission !== "granted") mostrar = "boton";
      }
    } else if (esIphone() && !appYaInstalada()) mostrar = (await tieneDispositivoApple()) ? "es-este" : "iphone";   // js/app.js
  } catch (e) { mostrar = "nada"; }

  const pintar = () => {
    barra.hidden = mostrar === "nada";
    iphone.hidden = mostrar !== "iphone";   // «Ver cómo» lleva a los pasos, en Ajustes (js/resumen-cuenta.js)
    document.getElementById("notificaciones-pregunta").hidden = mostrar !== "boton";
    boton.hidden = mostrar !== "boton";
    pregunta.hidden = !["iphone", "es-este"].includes(mostrar);
    pregunta.textContent = mostrar === "es-este"
      ? "Ya recibes las alertas en un dispositivo Apple. ¿Es este?"
      : "Activa las notificaciones en este iPhone.";
    esEste.hidden = otro.hidden = mostrar !== "es-este";
    ocultar.hidden = mostrar === "es-este";
  };
  pintar();

  const noPreguntarMas = () => {
    try { localStorage.setItem(NO_PREGUNTAR, "1"); } catch (e) { /* sin guardar, no pasa nada */ }
    barra.hidden = true;
  };
  esEste.onclick = ocultar.onclick = noPreguntarMas;
  otro.onclick = () => { mostrar = "iphone"; pintar(); iphone.click(); };
  boton.onclick = async () => {
    boton.disabled = true;
    const ok = await activarNotificacionesMovil();
    boton.disabled = false;
    if (!ok) return;   // activarNotificacionesMovil ya ha explicado qué ha pasado
    barra.hidden = true;
    mostrarAviso(aviso, "¡Hecho! Te llegarán las alertas a este dispositivo, aunque AlertaPatas esté cerrada.");
    prepararInterruptorNotificaciones();
  };
}

// Barra del primer acceso «Guarda AlertaPatas en tus contactos» (apartado Mascotas).
// Sale hasta que se toca «Guardar en mis contactos» o «Ya lo he hecho»; el bloque de Mi cuenta queda siempre.
const CONTACTO_GUARDADO = "alertapatas-contacto-guardado";
function prepararBarraContacto() {
  // (La barra ya no está en Mi cuenta: ahora es un paso de «Tu plan», js/plan.js. Si no está, solo se prepara el bloque de Ajustes.)
  const barra = document.getElementById("barra-contacto") || document.createElement("div");
  const ocultar = () => {
    try { localStorage.setItem(CONTACTO_GUARDADO, "1"); } catch (e) { /* sin guardar, no pasa nada */ }
    barra.hidden = true;
  };
  try { barra.hidden = !!localStorage.getItem(CONTACTO_GUARDADO); } catch (e) { barra.hidden = false; }
  // Móvil: el botón abre la ficha de contacto (.vcf) y se guarda con un toque.
  // Ordenador: eso no sirve, hay que copiar la dirección y añadirla a mano en el correo.
  // Cada texto y botón lleva data-solo-movil o data-solo-ordenador (barra de Mascotas y bloque de Mi cuenta).
  const movil = /android|iphone|ipad|ipod/i.test(navigator.userAgent) || esIphone();   // js/app.js
  document.querySelectorAll("[data-solo-movil]").forEach((el) => {
    if (!movil) el.hidden = true;
  });
  document.querySelectorAll("[data-solo-ordenador]").forEach((el) => {
    // Las notas ⓘ se quedan cerradas: solo se abren al tocar su botón
    if (movil) el.hidden = true;
    else if (!el.classList.contains("nota-info")) el.hidden = false;
  });
  document.querySelectorAll("[data-copiar-contacto]").forEach((copiar) => {
    copiar.onclick = async () => {
      try {
        await navigator.clipboard.writeText("alertas@alertapatas.es");
        mostrarAviso(aviso, "Copiado. Ahora añádelo a los contactos de tu correo.");
      } catch (e) {
        mostrarAviso(aviso, "Añade alertas@alertapatas.es a los contactos de tu correo.");
      }
    };
  });
  document.querySelectorAll("[data-guardar-contacto]").forEach((a) => a.addEventListener("click", ocultar));
  const yaHecho = document.getElementById("contacto-ya-hecho");
  if (yaHecho) yaHecho.onclick = ocultar;
}
document.addEventListener("DOMContentLoaded", prepararBarraContacto);   // cuando ya está js/app.js (esIphone)

// Interruptor «Recibir notificaciones en este dispositivo» (apartado Mi cuenta):
// para activarlas o quitarlas cuando se quiera, también después de «Ocultar este mensaje».
const interruptorNotificaciones = document.getElementById("notificaciones-aqui");
async function suscripcionDeEsteDispositivo() {
  const registro = await navigator.serviceWorker.getRegistration();
  return registro ? registro.pushManager.getSubscription() : null;
}
async function prepararInterruptorNotificaciones() {
  const bloque = document.getElementById("bloque-notificaciones");
  const puede = puedeRecibirNotificaciones();   // js/comunidad.js
  // iPhone en Safari: no hay interruptor, pero sí los pasos para activarlas desde el icono
  const pasos = document.getElementById("notificaciones-pasos");
  pasos.hidden = puede || !esIphone() || appYaInstalada();
  interruptorNotificaciones.closest(".formulario").hidden = !puede;
  bloque.hidden = !puede && pasos.hidden;
  const resumir = () => { if (typeof pintarResumenAjustes === "function") pintarResumenAjustes(); };   // js/resumen-cuenta.js
  if (!puede) return resumir();
  document.getElementById("notificaciones-bloqueadas").hidden = Notification.permission !== "denied";
  try {
    interruptorNotificaciones.checked = Notification.permission === "granted" && !!(await suscripcionDeEsteDispositivo());
  } catch (e) { interruptorNotificaciones.checked = false; }
  resumir();
}
interruptorNotificaciones.addEventListener("change", async () => {
  interruptorNotificaciones.disabled = true;
  if (interruptorNotificaciones.checked) {
    const ok = await activarNotificacionesMovil();
    interruptorNotificaciones.checked = ok;
    if (ok) mostrarAviso(aviso, "¡Hecho! Te llegarán las alertas a este dispositivo, aunque AlertaPatas esté cerrada.");
  } else {
    try {
      const sub = await suscripcionDeEsteDispositivo();
      if (sub) {
        await bd.from("suscripciones_push").delete().eq("endpoint", sub.endpoint);
        await sub.unsubscribe();
      }
      mostrarAviso(aviso, "Listo: ya no te enviaremos notificaciones a este dispositivo. Las alertas te siguen llegando por email.");
    } catch (e) {
      interruptorNotificaciones.checked = true;
      mostrarAviso(aviso, "No se han podido desactivar las notificaciones. Inténtalo otra vez.", "error");
    }
  }
  interruptorNotificaciones.disabled = false;
  if (typeof pintarResumenAjustes === "function") pintarResumenAjustes();
  prepararBarraNotificaciones();
});
