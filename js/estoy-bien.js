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

function haceCuanto(fecha) {
  const min = Math.round((Date.now() - new Date(fecha)) / 60000);
  if (min < 1) return "ahora mismo";
  if (min < 60) return "hace " + min + " min";
  const h = Math.round(min / 60);
  return "hace " + h + (h === 1 ? " hora" : " horas");
}

async function cargarAlertaActiva() {
  if (!usuarioId) return;   // js/mi-cuenta.js
  const desde = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
  const { data, error } = await bd.from("avisos")
    .select("id, creado_en, resuelto_en, resuelto_por, cadena_agotada_en, es_prueba, avisos_cadena(nombre, paso, respuesta, avisado_en, respondido_en)")
    .eq("propietario_id", usuarioId).eq("tipo", "accidente").is("terminado_en", null).gt("creado_en", desde)
    .order("creado_en", { ascending: false }).limit(1);
  if (error) return;   // si falla, no molestamos: la alerta llega igual por email
  alertaActiva = (data && data[0]) || null;
  pintarAlertaActiva();
}

// Qué ha hecho cada contacto avisado (textos neutros: «le avisamos», no «avisado/a»)
function lineaDeContacto(p, encargado, prueba) {
  const tarda = p.respondido_en && p.avisado_en ? " (" + Math.max(1, Math.round((new Date(p.respondido_en) - new Date(p.avisado_en)) / 60000)) + " min)" : "";
  if (p.respuesta === "me_encargo") return p.nombre + (prueba ? ": se encargaría de tus mascotas" + tarda : ": se encarga de tus mascotas");
  if (p.respuesta === "no_puedo") return p.nombre + (prueba ? ": no podría" + tarda : ": no puede");
  if (encargado) return p.nombre + ": ya no hace falta que haga nada";
  if (alertaActiva.cadena_agotada_en) return p.nombre + ": le avisamos otra vez, sin respuesta";
  return p.nombre + ": aún no ha respondido";
}

function pintarAlertaActiva() {
  const caja = document.getElementById("alerta-activa");
  caja.hidden = !alertaActiva;
  if (!alertaActiva) return;
  const prueba = !!alertaActiva.es_prueba;   // «Probar tu plan» (SQL 30, js/probar-plan.js)
  caja.classList.toggle("alerta-activa--prueba", prueba);
  const lista = document.getElementById("alerta-activa-cadena");
  lista.innerHTML = "";
  const pasos = (alertaActiva.avisos_cadena || []).sort((a, b) => a.paso - b.paso);
  const encargado = pasos.find((p) => p.respuesta === "me_encargo");
  document.getElementById("alerta-activa-etiqueta").textContent = prueba ? "Prueba en marcha" : "Alerta activa";
  document.getElementById("alerta-activa-cuando").textContent = prueba
    ? "Has empezado la prueba " + haceCuanto(alertaActiva.creado_en) + ". Tus contactos la reciben como una emergencia, marcada como prueba."
    : "Alguien ha avisado de que te ha pasado algo, " + haceCuanto(alertaActiva.creado_en) + ".";
  document.getElementById("alerta-activa-titulo").textContent = prueba
    ? (encargado ? "Prueba: " + encargado.nombre + " se encargaría" : "Probando tu plan")
    : encargado ? encargado.nombre + " se encarga de tus mascotas"
    : "Se ha usado tu tarjeta de emergencia";
  document.getElementById("boton-estoy-bien").textContent = prueba ? "Terminar la prueba" : "Estoy bien, yo me ocupo";
  document.getElementById("alerta-activa-nota").textContent = prueba
    ? "Si alguien no responde a tiempo, avisamos al siguiente, como de verdad. Termínala cuando quieras: así compruebas también que la emergencia se puede cerrar."
    : encargado
    ? "Cuando estés bien, pulsa el botón: cerraremos la alerta y avisaremos a " + encargado.nombre + "."
    : "Si ha sido un error o ya estás bien, pulsa el botón. Avisaremos a quien haya recibido la alerta de que ya no hace falta que haga nada.";
  if (!pasos.length) {
    const li = document.createElement("li");
    li.textContent = "No tienes contactos de confianza que hayan aceptado: la alerta solo te ha llegado a ti.";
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
    if ((alertaActiva && alertaActiva.es_prueba) || vuelta % 3 === 0) cargarAlertaActiva();
  }, 20000);
}

document.getElementById("boton-estoy-bien").addEventListener("click", async (e) => {
  if (!alertaActiva) return;
  const boton = e.currentTarget;
  boton.disabled = true;
  const { error } = await bd.rpc("estoy_bien", { p_aviso: alertaActiva.id });
  boton.disabled = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  const eraPrueba = alertaActiva.es_prueba;
  alertaActiva = null;
  pintarAlertaActiva();
  if (eraPrueba) {
    mostrarAviso(aviso, "Prueba terminada. Hemos avisado a tus contactos. Abajo tienes el resultado.");
    if (typeof cargarPruebas === "function") await cargarPruebas();   // js/probar-plan.js
    document.getElementById("probar-plan").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  mostrarAviso(aviso, "Nos alegra que estés bien. Hemos avisado a quien recibió la alerta.");
});
