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
let revisionAlerta = 0;

function haceCuanto(fecha) {
  const min = Math.round((Date.now() - new Date(fecha)) / 60000);
  if (min < 1) return "ahora mismo";
  if (min < 60) return "hace " + min + " min";
  const h = Math.round(min / 60);
  return "hace " + h + (h === 1 ? " hora" : " horas");
}

async function cargarAlertaActiva() {
  if (!usuarioId) return;   // js/mi-cuenta.js
  const revision = ++revisionAlerta;
  const desde = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
  let respuesta;
  try { respuesta = await bd.from("avisos")
    .select("id, creado_en, resuelto_en, resuelto_por, cadena_agotada_en, es_prueba, avisos_cadena(nombre, paso, respuesta, avisado_en, respondido_en)")
    .eq("propietario_id", usuarioId).eq("tipo", "accidente").is("terminado_en", null).gt("creado_en", desde)
    .order("creado_en", { ascending: false }).limit(1); }
  catch (e) { respuesta = { error: true }; }
  const { data, error } = respuesta;
  if (revision !== revisionAlerta) return;
  if (error) {
    document.getElementById("alerta-consulta-error").hidden = false;
    return;
  }
  document.getElementById("alerta-consulta-error").hidden = true;
  const activa = (data && data[0]) || null;
  if (activa && coberturaIndividualDisponible) {
    try {
      const consulta = await bd.rpc("estado_cobertura_aviso", {p_aviso: activa.id});
      if (!consulta.error) activa.cobertura = consulta.data;
    } catch { /* estado no verificable */ }
  }
  if (revision !== revisionAlerta) return;
  alertaActiva = activa;
  pintarAlertaActiva();
}

// Qué ha hecho cada contacto avisado (textos neutros: «le avisamos», no «avisado/a»)
function lineaDeContacto(p, encargado, prueba) {
  const tarda = p.respondido_en && p.avisado_en ? " (" + Math.max(1, Math.round((new Date(p.respondido_en) - new Date(p.avisado_en)) / 60000)) + " min)" : "";
  if (p.respuesta === "me_encargo") return p.nombre + (prueba ? ": acepta cuidar las mascotas asignadas" + tarda : ": se encarga de tus mascotas");
  if (p.respuesta === "no_puedo") return p.nombre + (prueba ? ": no podría" + tarda : ": no puede");
  if (alertaActiva.resuelto_en && (!alertaActiva.cobertura?.individual || resumirCoberturaAviso(alertaActiva.cobertura)?.completa)) return p.nombre + ": cadena detenida en la prueba";
  if (alertaActiva.cadena_agotada_en) return p.nombre + ": sin respuesta registrada";
  return p.nombre + ": aún no ha respondido";
}

function resumirCoberturaAviso(cobertura) {
  if (!cobertura?.individual || !Array.isArray(cobertura.mascotas)) return null;
  const total = cobertura.mascotas.length;
  const confirmadas = cobertura.mascotas.filter(m => m.estado === "confirmada").length;
  const revision = cobertura.mascotas.some(m => m.estado === "revision");
  return {total, confirmadas, revision, completa: total > 0 && total === confirmadas};
}
function pintarCoberturaAviso(cobertura) {
  const panel = document.getElementById("alerta-cobertura");
  panel.hidden = !coberturaIndividualDisponible;
  if (panel.hidden) return;
  const lista = document.getElementById("alerta-cobertura-lista");
  lista.replaceChildren();
  const resumen = resumirCoberturaAviso(cobertura);
  document.getElementById("alerta-cobertura-resumen").textContent = !resumen
    ? "Cobertura individual no disponible para este aviso."
    : resumen.revision ? "Hay una confirmación que requiere revisión. Comprueba quién puede cuidar a esa mascota."
    : !resumen.total ? "No había mascotas registradas al iniciar el aviso."
    : resumen.confirmadas + " de " + resumen.total + " mascotas con ayuda aceptada."
      + (resumen.completa ? " El aviso sigue abierto hasta que lo cierres." : cobertura.agotada ? " Quedan mascotas sin ayuda y no hay más contactos elegibles." : " Buscando ayuda para las restantes.");
  if (!resumen) return;
  cobertura.mascotas.forEach(m => {
    const li = document.createElement("li");
    li.className = "cobertura-fila";
    const nombre = document.createElement("strong");
    nombre.textContent = m.nombre;
    const estado = document.createElement("span");
    estado.className = "cobertura-estado";
    estado.dataset.estado = m.estado;
    estado.textContent = m.estado === "confirmada" ? "Aceptada por " + m.cuidador : m.estado === "revision" ? "Requiere revisión" : "Ayuda pendiente";
    li.append(nombre,estado);
    lista.append(li);
  });
}
function pintarAlertaActiva() {
  const caja = document.getElementById("alerta-activa");
  caja.hidden = !alertaActiva;
  if (!alertaActiva) return;
  const prueba = AP_CONFIG.modoPruebas || !!alertaActiva.es_prueba;
  caja.classList.toggle("alerta-activa--prueba", prueba);
  const lista = document.getElementById("alerta-activa-cadena");
  lista.innerHTML = "";
  const pasos = (alertaActiva.avisos_cadena || []).sort((a, b) => a.paso - b.paso);
  pintarCoberturaAviso(alertaActiva.cobertura);
  const resumen = resumirCoberturaAviso(alertaActiva.cobertura);
  const encargado = pasos.find((p) => p.respuesta === "me_encargo");
  document.getElementById("alerta-activa-etiqueta").textContent = prueba ? "Prueba en marcha" : "Alerta activa";
  document.getElementById("alerta-activa-cuando").textContent = prueba
    ? "Simulacro registrado " + haceCuanto(alertaActiva.creado_en) + ". No se envían notificaciones externas."
    : "Alguien ha avisado de que te ha pasado algo, " + haceCuanto(alertaActiva.creado_en) + ".";
  document.getElementById("alerta-activa-titulo").textContent = prueba
    ? (resumen ? resumen.completa ? "Todas las mascotas tienen ayuda aceptada" : resumen.revision ? "Hay que revisar la ayuda asignada" : "Ayuda pendiente para tus mascotas" : encargado ? "Prueba: " + encargado.nombre + " ha respondido" : "Probando tu plan")
    : encargado ? encargado.nombre + " se encarga de tus mascotas"
    : "Se ha usado tu tarjeta de emergencia";
  document.getElementById("boton-estoy-bien").textContent = prueba ? "Terminar la prueba" : "Estoy bien, yo me ocupo";
  document.getElementById("alerta-activa-nota").textContent = prueba
    ? "Termina el simulacro cuando quieras. Este entorno no permite verificar que los contactos reciban notificaciones."
    : encargado
    ? "Cuando estés bien, pulsa el botón: cerraremos la alerta y avisaremos a " + encargado.nombre + "."
    : "Si ha sido un error o ya estás bien, pulsa el botón. Avisaremos a quien haya recibido la alerta de que ya no hace falta que haga nada.";
  if (!pasos.length) {
    const li = document.createElement("li");
    li.textContent = "No hay pasos de contacto registrados para este aviso.";
    lista.append(li);
  }
  pasos.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = lineaDeContacto(p, encargado, prueba);
    li.classList.toggle("alerta-activa__encargado", p.respuesta === "me_encargo");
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
  await cargarAlertaActiva();
  boton.disabled = false;
  if (typeof cargarAvisos === "function") await cargarAvisos();
  if (eraPrueba) {
    mostrarAviso(aviso, "Prueba terminada y registrada. No se han enviado avisos externos.");
    if (typeof cargarPruebas === "function") await cargarPruebas();   // js/probar-plan.js
    document.getElementById("probar-plan").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  mostrarAviso(aviso, "Alerta de prueba cerrada. No se han enviado notificaciones externas.");
});
