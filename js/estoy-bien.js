/*
  estoy-bien.js: si alguien ha usado tu tarjeta de emergencia en las últimas 72 horas y la alerta
  sigue abierta, «Tu plan» enseña arriba del todo un recuadro rojo con:
    · a quién hemos avisado ya y qué ha respondido (aviso en cadena, SQL 19)
    · el botón «Estoy bien», que cierra la alerta y avisa a quien la recibió
  La alerta sigue abierta aunque un contacto diga «Me encargo yo»: solo se cierra con
  «Estoy bien» (terminado_en, SQL 29). Mientras tanto se ve quién se encarga.
  Se revisa al entrar y cada minuto mientras la página está abierta.
*/
let alertaActiva = null;
let revisionAlerta = 0, avisoEnSeguimiento = null;

function haceCuanto(fecha) {
  const min = Math.round((Date.now() - new Date(fecha)) / 60000);
  if (min < 1) return "ahora mismo";
  if (min < 60) return "hace " + min + " min";
  const h = Math.round(min / 60);
  return "hace " + h + (h === 1 ? " hora" : " horas");
}

async function cargarAlertaActiva(id = avisoEnSeguimiento) {
  if (!usuarioId) return;   // js/mi-cuenta.js
  const revision = ++revisionAlerta;
  let respuesta;
  try { let consulta = bd.from("avisos")
    .select("id, creado_en, resuelto_en, resuelto_por, cadena_agotada_en, ronda_cadena, es_prueba, avisos_cadena(persona_id, nombre, paso, respuesta, avisado_en, respondido_en, sin_entrega_en, ronda,mascotas_renunciadas, repregunta)")
    .eq("propietario_id", usuarioId).eq("tipo", "accidente").is("terminado_en", null);
    if (id) consulta = consulta.eq("id", id);
    respuesta = await consulta.order("creado_en", { ascending: false }).limit(30); }
  catch (e) { respuesta = { error: true }; }
  const { data, error } = respuesta;
  if (revision !== revisionAlerta) return;
  if (error) {
    document.getElementById("alerta-consulta-error").hidden = false;
    return false;
  }
  document.getElementById("alerta-consulta-error").hidden = true;
  const activa = (data && data[0]) || null;
  if (activa) activa.otrosAbiertos = Math.max(0, data.length - 1);
  if (activa && coberturaIndividualDisponible) {
    try {
      const consulta = await bd.rpc("estado_cobertura_aviso", {p_aviso: activa.id});
      if (!consulta.error) activa.cobertura = consulta.data;
    } catch { /* estado no verificable */ }
  }
  if (revision !== revisionAlerta) return;
  alertaActiva = activa;
  avisoEnSeguimiento = id && activa ? id : null;
  pintarAlertaActiva();
  return !!activa;
}

async function abrirSeguimientoAviso(id) {
  // Nunca se muestra el seguimiento de otro aviso como respuesta a este clic.
  const anterior = avisoEnSeguimiento;
  avisoEnSeguimiento = id;
  const ok = await cargarAlertaActiva(id);
  if (!ok || alertaActiva?.id !== id) {
    if (avisoEnSeguimiento === id) avisoEnSeguimiento = anterior;
    mostrarAviso(aviso,"No hemos podido abrir el seguimiento de este aviso. Actualiza la bandeja.","error");
    return;
  }
  irABloquePlan("alerta-activa");
}

// Qué ha hecho cada contacto avisado (textos neutros: «le avisamos», no «avisado/a»)
function lineaDeContacto(p, encargado, prueba) {
  const tarda = p.respondido_en && p.avisado_en ? " (" + Math.max(1, Math.round((new Date(p.respondido_en) - new Date(p.avisado_en)) / 60000)) + " min)" : "";
  if (p.respuesta === "me_encargo") return p.nombre + (p.mascotas_renunciadas?.length ? ": ha renunciado a parte o toda su ayuda" : ": registró una aceptación" + tarda);
  if(p.ronda && p.ronda!==alertaActiva.ronda_cadena && !p.respuesta)return p.nombre+": solicitud anterior sustituida";
  if (p.respuesta === "no_puedo") return p.nombre + (prueba ? ": no podría" + tarda : ": no puede");
  // Ni el email ni la notificación han llegado a salir (SQL 67): ya se ha pasado al siguiente contacto
  if (p.sin_entrega_en && !alertaActiva.resuelto_en) return p.nombre + ": no hemos podido enviarle el aviso. Revisa su email o llama por teléfono";
  if (resumirCoberturaAviso(alertaActiva.cobertura)?.total === 0) return p.nombre + ": ya no se solicita ayuda para este aviso";
  if (alertaActiva.resuelto_en && (!alertaActiva.cobertura?.individual || resumirCoberturaAviso(alertaActiva.cobertura)?.completa)) return p.nombre + ": ya no se necesita su respuesta";
  if (p.repregunta && !ventanaAyudaVencida(alertaActiva)) return p.nombre + ": le hemos vuelto a preguntar y aún no ha respondido";
  if (alertaActiva.cadena_agotada_en || ventanaAyudaVencida(alertaActiva)) return p.nombre + ": sin respuesta registrada";
  return p.nombre + ": aún no ha respondido";
}

function resumirCoberturaAviso(cobertura) {
  if (!cobertura?.individual || !Array.isArray(cobertura.mascotas)) return null;
  const total = cobertura.mascotas.length;
  const confirmadas = cobertura.mascotas.filter(m => m.estado === "confirmada").length;
  const revision = cobertura.mascotas.some(m => m.estado === "revision");
  return {total, confirmadas, revision, completa: total > 0 && total === confirmadas};
}
// Se ha vuelto a preguntar a alguien porque no queda nadie más y sigue dentro de su tiempo de respuesta (SQL 68)
function esperandoRepregunta(a) {
  const espera = (Number(document.getElementById("espera-cadena")?.value) || 15) * 60000;
  return !a.resuelto_en && !ventanaAyudaVencida(a)
    && (a.avisos_cadena || []).some(p => p.repregunta && p.ronda === a.ronda_cadena && !p.respuesta && !p.sin_entrega_en
      && Date.now() - new Date(p.avisado_en) < espera);
}
function ventanaAyudaVencida(a) { return Date.now() - new Date(a.creado_en) >= 72 * 3600 * 1000; }
// Qué ha pasado con cada mascota, en orden (SQL 73). Haber aceptado antes no significa que siga cuidándola.
const PASO_HISTORIA = {
  pregunta: (n) => "Preguntamos a " + n, repregunta: (n) => "Volvimos a preguntar a " + n,
  acepta: (n) => n + " aceptó", acepta_otra_vez: (n) => n + " volvió a aceptar",
  no_puede: (n) => n + " no puede", renuncia: (n) => n + " dejó de encargarse", sin_permiso: (n) => n + " dejó de ser contacto",
};
function historiaDeMascota(m) {
  if (!Array.isArray(m.historia) || !m.historia.length) return null;
  const caja = document.createElement("details");
  caja.className = "cobertura-historia";
  const titulo = document.createElement("summary"), lista = document.createElement("ol");
  titulo.textContent = "Historial de " + m.nombre;
  const aceptaron = new Set();
  m.historia.forEach((h) => {
    const li = document.createElement("li"), hora = document.createElement("time"), otraVez = h.accion === "acepta" && aceptaron.has(h.contacto);
    if (h.accion === "acepta") aceptaron.add(h.contacto);
    hora.dateTime = h.creado_en;
    hora.textContent = new Date(h.creado_en).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    const texto = document.createElement("span");
    texto.textContent = (PASO_HISTORIA[otraVez ? "acepta_otra_vez" : h.accion] || ((n) => n))(h.contacto);
    li.append(hora, texto);
    lista.append(li);
  });
  caja.append(titulo, lista);
  return caja;
}
function pintarCoberturaAviso(cobertura) {
  // Se repinta cada pocos segundos: no cerrar el historial que se está leyendo
  const abiertas = [...document.querySelectorAll("#alerta-cobertura-lista .cobertura-historia[open] > summary")].map((s) => s.textContent);
  const panel = document.getElementById("alerta-cobertura");
  panel.hidden = !coberturaIndividualDisponible;
  if (panel.hidden) return;
  const lista = document.getElementById("alerta-cobertura-lista");
  lista.replaceChildren();
  const resumen = resumirCoberturaAviso(cobertura);
  const vencida = ventanaAyudaVencida(alertaActiva);
  document.getElementById("alerta-cobertura-resumen").textContent = !resumen
    ? "No podemos mostrar ahora la ayuda de cada mascota. Consulta abajo las respuestas de tus contactos."
    : resumen.revision ? (vencida ? "Se ha perdido una confirmación y ha terminado la búsqueda automática de ayuda." : "Se ha perdido una confirmación. El sistema revisará las autorizaciones y buscará alternativas.")
    : !resumen.total ? (cobertura.eliminadas ? "Las fichas de las mascotas de este aviso se han eliminado. No se busca más ayuda para ellas. El aviso personal sigue abierto." : "No había mascotas registradas al iniciar el aviso.")
    : resumen.confirmadas + " de " + resumen.total + " mascotas con ayuda aceptada."
      + (resumen.completa ? " El aviso sigue abierto hasta que lo cierres." : vencida ? " Ha terminado la búsqueda automática de ayuda." : esperandoRepregunta(alertaActiva) ? " No quedan contactos nuevos a quienes avisar. Hemos vuelto a preguntar a quien todavía puede ayudar." : cobertura.agotada ? " Quedan mascotas sin ayuda y no hay más contactos a quienes avisar." : " Buscando ayuda para las restantes.");
  if (!resumen) return;
  if (resumen.total && cobertura.eliminadas) {
    document.getElementById("alerta-cobertura-resumen").textContent += " Las fichas eliminadas no se incluyen.";
  }
  cobertura.mascotas.forEach(m => {
    const li = document.createElement("li");
    li.className = "cobertura-fila";
    const nombre = document.createElement("strong");
    nombre.textContent = m.nombre;
    const estado = document.createElement("span");
    estado.className = "cobertura-estado";
    estado.dataset.estado = ((cobertura.agotada && !esperandoRepregunta(alertaActiva)) || vencida) && !["confirmada","revision"].includes(m.estado) ? "sin-ayuda" : m.estado;
    estado.textContent = m.estado === "confirmada" ? "Aceptada por " + m.cuidador : m.estado === "revision" ? "Confirmación perdida" : vencida ? "Ayuda no confirmada" : esperandoRepregunta(alertaActiva) ? "Buscando nueva ayuda" : cobertura.agotada ? "Sin ayuda disponible" : m.estado === "reactivada" ? "Buscando nueva ayuda" : "Ayuda pendiente";
    li.append(nombre,estado);
    const historia = historiaDeMascota(m);
    if (historia) { historia.open = abiertas.includes(historia.firstChild.textContent); li.append(historia); }
    lista.append(li);
  });
}
function pintarAlertaActiva() {
  const caja = document.getElementById("alerta-activa");
  caja.hidden = !alertaActiva;
  if (!alertaActiva) return;
  insertarResumenEntregas(document.getElementById("alerta-resumen-entregas"),alertaActiva.id);
  const prueba = !!alertaActiva.es_prueba;
  caja.classList.toggle("alerta-activa--prueba", prueba);
  const lista = document.getElementById("alerta-activa-cadena");
  lista.innerHTML = "";
  const pasos = (alertaActiva.avisos_cadena || []).sort((a, b) => a.paso - b.paso);
  pintarCoberturaAviso(alertaActiva.cobertura);
  const resumen = resumirCoberturaAviso(alertaActiva.cobertura);
  const encargado = pasos.find((p) => p.respuesta === "me_encargo");
  document.getElementById("alerta-activa-etiqueta").textContent = prueba ? "Simulacro en marcha" : "Alerta activa";
  document.getElementById("alerta-otras-abiertas").hidden = !alertaActiva.otrosAbiertos;
  document.getElementById("alerta-otras-abiertas").textContent = "Hay otros avisos abiertos. Al cerrar este, podrás revisar el siguiente.";
  document.getElementById("alerta-ventana-vencida").hidden = !ventanaAyudaVencida(alertaActiva);
  document.getElementById("alerta-activa-cuando").textContent = prueba
    ? "Has empezado el simulacro " + haceCuanto(alertaActiva.creado_en) + ". Tus contactos lo reciben como una emergencia, marcado como simulacro."
    : "Alguien ha avisado de que te ha pasado algo, " + haceCuanto(alertaActiva.creado_en) + ".";
  document.getElementById("alerta-activa-titulo").textContent = prueba
    ? (resumen ? resumen.completa ? "Todas las mascotas tienen ayuda aceptada" : resumen.revision ? "Se ha perdido una confirmación" : "Ayuda pendiente para tus mascotas" : encargado ? "Simulacro: " + encargado.nombre + " ha respondido" : "Simulacro en marcha")
    : resumen ? (resumen.completa ? "Todas las mascotas tienen ayuda aceptada" : alertaActiva.cobertura.agotada&&!resumen.revision&&!esperandoRepregunta(alertaActiva) ? "Quedan mascotas sin ayuda disponible" : "Buscando ayuda para tus mascotas") : encargado ? "Hay respuestas registradas"
    : "Se ha usado tu tarjeta de emergencia";
  if (resumen?.total === 0) {
    document.getElementById("alerta-activa-titulo").textContent = "Aviso abierto · Sin mascotas asociadas";
  } else if (ventanaAyudaVencida(alertaActiva) && !resumen?.completa) {
    document.getElementById("alerta-activa-titulo").textContent = "Aviso abierto · Búsqueda automática finalizada";
  }
  document.getElementById("boton-estoy-bien").textContent = prueba ? "Finalizar el simulacro" : "Estoy bien, yo me ocupo";
  document.getElementById("alerta-activa-nota").textContent = prueba
    ? "Finaliza el simulacro cuando quieras. Avisaremos a tus contactos de que ha terminado."
    : encargado
    ? "Cuando estés bien, pulsa el botón: cerraremos la alerta y avisaremos a los contactos correspondientes."
    : "Si ha sido un error o ya estás bien, pulsa el botón. Avisaremos a quien haya recibido la alerta de que ya no hace falta que haga nada.";
  if (!pasos.length) {
    const li = document.createElement("li");
    li.textContent = "No hay pasos de contacto registrados para este aviso.";
    lista.append(li);
  }
  // Una persona puede salir dos veces (segunda pregunta): los botones, solo en su última línea
  const ultimo = new Map(pasos.filter(p => p.ronda === alertaActiva.ronda_cadena).map(p => [p.persona_id, p]));
  const hacenFalta = !(resumen ? !resumen.total || resumen.completa : alertaActiva.resuelto_en);
  pasos.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = lineaDeContacto(p, encargado, prueba);
    li.classList.toggle("alerta-activa__encargado", p.respuesta === "me_encargo");
    const botones = hacenFalta && !p.respuesta && ultimo.get(p.persona_id) === p && botonesContactar(p.persona_id, prueba   // js/confianza.js
      ? "Estoy haciendo un simulacro de emergencia en AlertaPatas y falta tu respuesta. ¿Te ha llegado el aviso? No ha pasado nada."
      : "Te hemos enviado un aviso urgente de AlertaPatas. ¿Puedes abrirlo y decir si puedes encargarte de mis mascotas?");
    if (botones) li.append(botones);
    lista.append(li);
  });
}

async function vigilarAlertaActiva() {
  await cargarAlertaActiva();
  // Cada minuto; durante una prueba, cada 20 segundos para verla en directo
  let vuelta = 0;
  setInterval(() => {
    vuelta++;
    if (document.hidden) return;
    if (alertaActiva || vuelta % 3 === 0) cargarAlertaActiva();
  }, 20000);
}

document.getElementById("boton-estoy-bien").addEventListener("click", async (e) => {
  if (!alertaActiva || e.currentTarget.disabled) return;
  const alertaCerrando = alertaActiva;
  const boton = e.currentTarget;
  boton.disabled = true;
  try { await bd.rpc("estoy_bien", { p_aviso: alertaCerrando.id }); } catch (e) { /* verificar el estado igualmente */ }
  const id = alertaCerrando.id;
  // Confirmar el estado persistido, incluso si se perdió la respuesta HTTP.
  ++revisionAlerta;
  let comprobacion;
  try { comprobacion = await bd.from("avisos").select("id, terminado_en").eq("id", id).maybeSingle(); }
  catch (e) { comprobacion = { error: true }; }
  if (comprobacion.error || !comprobacion.data?.terminado_en) {
    boton.disabled = false;
    await cargarAlertaActiva();
    return mostrarAviso(aviso, "No hemos podido confirmar el cierre. Revisa el estado y vuelve a intentarlo.", "error");
  }
  const eraPrueba = alertaCerrando.es_prueba;
  if (avisoEnSeguimiento === id) avisoEnSeguimiento = null;
  await cargarAlertaActiva();
  boton.disabled = false;
  if (typeof cargarAvisos === "function") await cargarAvisos();
  if (eraPrueba) {
    mostrarAviso(aviso, "Simulacro terminado. Avisamos a tus contactos. Abajo tienes el resultado.");
    if (typeof cargarPruebas === "function") await cargarPruebas();   // js/probar-plan.js
    if (!alertaActiva) document.getElementById("probar-plan").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  mostrarAviso(aviso, "Alerta cerrada. Avisamos a tus contactos de que estás bien.");
});
