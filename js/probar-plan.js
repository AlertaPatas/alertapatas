/*
  probar-plan.js: «Haz un simulacro», dentro del recuadro «Tu plan» de Mi cuenta (solo con el plan listo).

  Un simulacro de la tarjeta de emergencia (SQL 30, probar_plan): tus contactos reciben el aviso
  en cadena como en una emergencia de verdad, con tu tiempo de espera, pero marcado como prueba.
  Mientras dura, el recuadro de arriba (js/estoy-bien.js) la enseña en directo con
  «Finalizar el simulacro». Al terminar, aquí sale el resultado: quién respondió y en cuánto tiempo.
  Comprueba así que:
    · tus contactos reciben los avisos
    · saben cómo responder
    · el escalado automático funciona (si alguien no responde, se avisa al siguiente)
    · la emergencia se puede dar por terminada
  Una prueba cada 7 días. Si ha fallado, se puede repetir antes, dos veces como mucho: lo decide la
  base de datos (estado_prueba_v2, SQL 71). Te lo recordamos si han pasado más de 6 meses.
*/
const DIAS_ENTRE_PRUEBAS = 7;
const DIAS_RECORDAR_PRUEBA = 182;
let turnoPrueba = null;       // { puede, aviso, fallos, quedan, desde } o null si no se sabe
let ultimaPrueba = null;      // la última prueba (abierta o terminada), con su cadena

function minutosEntre(a, b) { return Math.max(1, Math.round((new Date(b) - new Date(a)) / 60000)); }
function diasDesde(fecha) { return Math.floor((Date.now() - new Date(fecha)) / 86400000); }

async function cargarPruebas() {
  if (!usuarioId) return;   // js/mi-cuenta.js
  const { data, error } = await bd.from("avisos")
    .select("id, creado_en, terminado_en, cadena_agotada_en, avisos_cadena(persona_id, nombre, paso, respuesta, avisado_en, respondido_en, repregunta)")
    .eq("propietario_id", usuarioId).eq("tipo", "accidente").eq("es_prueba", true).is("solicitud_publica",null)
    .order("creado_en", { ascending: false }).limit(1);
  if (error) return;   // sin la columna (SQL 30 aún sin aplicar) o sin conexión: no se enseña
  ultimaPrueba = (data && data[0]) || null;
  if (ultimaPrueba && coberturaIndividualDisponible) {
    try { const c = await bd.rpc("estado_cobertura_aviso",{p_aviso:ultimaPrueba.id}); if (!c.error) ultimaPrueba.cobertura = c.data; } catch {}
  }
  turnoPrueba = null;
  try { const t = await bd.rpc("estado_prueba_v2"); if (!t.error) turnoPrueba = t.data; } catch {}
  pintarProbarPlan();
}

// Por qué ha fallado, en palabras
const FALLOS_PRUEBA = {
  sin_ayuda: "alguna mascota se quedó sin nadie que se encargara",
  sin_respuesta: "un contacto avisado no respondió a tiempo",
  sin_envio: "un email no pudo salir",
};
function motivosDelFallo() {
  if (!turnoPrueba || turnoPrueba.aviso !== ultimaPrueba?.id) return [];
  return (turnoPrueba.fallos || []).map((f) => FALLOS_PRUEBA[f]).filter(Boolean);
}

// Para cada contacto avisado: qué hizo y cuánto tardó
function resultadoDeContacto(p) {
  if (p.repregunta) p = { ...p, nombre: p.nombre + " (segunda pregunta)" };
  if (p.respuesta === "me_encargo") return p.nombre + ": respondió en " + minutosEntre(p.avisado_en, p.respondido_en) + " min y se encargaría";
  if (p.respuesta === "no_puedo") return p.nombre + ": respondió en " + minutosEntre(p.avisado_en, p.respondido_en) + " min que no podría";
  return p.nombre + ": no respondió";
}

// El último simulacro terminó y alguna mascota se quedó sin quien la cuidase
function simulacroSinAyuda() {
  if (typeof ultimaPrueba === "undefined" || !ultimaPrueba?.terminado_en) return false;
  const r = resumirCoberturaAviso(ultimaPrueba.cobertura);   // js/estoy-bien.js
  return r ? r.total > 0 && !r.completa : !(ultimaPrueba.avisos_cadena || []).some((p) => p.respuesta === "me_encargo");
}
// Preparado no es lo mismo que probado: se dicen las dos cosas. Si en el simulacro faltó ayuda, sin la marca verde
function pintarPlanProbado() {
  if (!planListo) return;   // js/plan.js
  const completa = !!ultimaPrueba?.terminado_en && !!resumirCoberturaAviso(ultimaPrueba.cobertura)?.completa;   // js/estoy-bien.js
  document.getElementById("estado-plan-sub").textContent = completa
    ? "Preparado. Último simulacro, el " + new Date(ultimaPrueba.creado_en).toLocaleDateString("es-ES", { day: "numeric", month: "long" }) + "."
    : simulacroSinAyuda() ? "Completo, pero en el último simulacro faltó ayuda." : "Preparado. Falta hacer un simulacro.";
  document.getElementById("estado-plan-marca").hidden = simulacroSinAyuda();
}

function pintarProbarPlan() {
  pintarPlanProbado();
  const caja = document.getElementById("probar-plan");
  caja.hidden = !planProbable;   // js/plan.js
  if (!planProbable) return;
  const estado = document.getElementById("probar-plan-estado"), detalle = document.getElementById("probar-plan-detalle");
  caja.classList.remove("probar-plan--bien");
  detalle.hidden = true;
  const lista = document.getElementById("probar-plan-resultado");
  const consejo = document.getElementById("probar-plan-consejo");
  const boton = document.getElementById("probar-plan-boton");
  lista.innerHTML = "";
  lista.hidden = true;
  consejo.hidden = true;
  const cobertura = document.getElementById("probar-plan-cobertura");
  cobertura.hidden = true;
  const entregas=document.getElementById("probar-plan-entregas");
  entregas.hidden=true;
  boton.hidden = !document.getElementById("probar-plan-confirmar").hidden;
  boton.className = "boton boton--secundario";
  boton.textContent = "Hacer un simulacro";
  const fallo = document.getElementById("probar-plan-fallo");
  fallo.hidden = true;
  document.getElementById("probar-plan-titulo").textContent = "Haz un simulacro";

  if (!ultimaPrueba) {
    estado.textContent = "Comprueba que tus contactos reciben el aviso y saben qué hacer. Te recomendamos hacerlo cada 6 meses.";
    return;
  }
  if (!ultimaPrueba.terminado_en) {
    estado.textContent = "Tienes un simulacro en marcha: lo ves arriba del todo.";
    boton.hidden = true;
    return;
  }
  detalle.hidden = entregas.hidden = false;
  insertarResumenEntregas(entregas,ultimaPrueba.id);
  const dias = diasDesde(ultimaPrueba.creado_en);
  estado.textContent = dias === 0 ? "Tu último simulacro fue hoy." : dias === 1 ? "Tu último simulacro fue ayer." : "Tu último simulacro fue hace " + dias + " días.";
  const pasos = (ultimaPrueba.avisos_cadena || []).sort((a, b) => a.paso - b.paso);
  const ultimo = new Map(pasos.map((p) => [p.persona_id, p]));
  pasos.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = resultadoDeContacto(p);
    li.className = p.respuesta === "me_encargo" ? "bien" : p.respuesta ? "" : "mal";
    const botones = !p.respuesta && ultimo.get(p.persona_id) === p && botonesContactar(p.persona_id,   // js/confianza.js
      "He hecho un simulacro de emergencia en AlertaPatas y no hay respuesta tuya. ¿Te llegó el aviso?");
    if (botones) li.append(botones);
    lista.append(li);
  });
  lista.hidden = !pasos.length;
  const callados = [...new Set(pasos.filter((p) => !p.respuesta).map((p) => p.nombre))];
  const alguienSeEncarga = pasos.some((p) => p.respuesta === "me_encargo");
  const resumenCobertura = resumirCoberturaAviso(ultimaPrueba.cobertura);
  if (resumenCobertura) {
    cobertura.hidden = false;
    cobertura.textContent = resumenCobertura.total === 0 ? "No quedan mascotas asociadas a este simulacro." : resumenCobertura.confirmadas + " de " + resumenCobertura.total + " mascotas con ayuda aceptada."
      + (resumenCobertura.revision ? " Alguna confirmación requiere revisión." : "")
      + (ultimaPrueba.cobertura.mascotas.length ? " Es el resultado de aquel día." : "");
    ultimaPrueba.cobertura.mascotas.map(historiaDeMascota).filter(Boolean).forEach((h) => cobertura.append(h));   // js/estoy-bien.js
  }
  const sinContestar = !!turnoPrueba && turnoPrueba.aviso === ultimaPrueba.id && (turnoPrueba.fallos || []).includes("sin_respuesta");
  if (resumenCobertura?.completa && sinContestar && callados.length) {
    consejo.hidden = false;
    consejo.textContent = "No hay respuesta de " + listaConY(callados) + ". Habla con esa persona y comprueba que su email es correcto.";
  } else if (resumenCobertura ? !resumenCobertura.completa : callados.length || !alguienSeEncarga) {
    consejo.hidden = false;
    consejo.textContent = resumenCobertura ? (resumenCobertura.total === 0 ? "Cuando tengas mascotas registradas, podrás hacer otro simulacro." : "Habla con tus contactos o añade a alguien más para las mascotas sin ayuda.") : callados.length
      ? "No hay respuesta de " + listaConY(callados) + ". Habla con esa persona y comprueba que su email es correcto."
      : "Nadie dijo que se encargaría. Habla con tus contactos o añade a alguien más.";
  }
  const motivos = motivosDelFallo();
  if (motivos.length) {
    fallo.hidden = false;
    // Hubo ayuda para todas, pero alguien tardó o un email no salió: no es lo mismo que quedarse sin nadie
    fallo.textContent = resumenCobertura?.completa ? "Todas tus mascotas tuvieron ayuda, pero " + listaConY(motivos) + "." : "El simulacro ha fallado: " + listaConY(motivos) + ".";   // js/plan.js
  }
  if (dias < DIAS_ENTRE_PRUEBAS && motivos.length && turnoPrueba.puede) {
    document.getElementById("probar-plan-titulo").textContent = "Resultado de tu simulacro";
    estado.textContent += turnoPrueba.quedan === 1 ? " Corrígelo y repítelo cuando quieras. Te queda 1 repetición esta semana."
      : " Corrígelo y repítelo cuando quieras. Te quedan " + turnoPrueba.quedan + " repeticiones esta semana.";
    boton.textContent = "Repetir el simulacro";
    boton.className = "boton";
  } else if (dias < DIAS_ENTRE_PRUEBAS) {
    const proxima = turnoPrueba?.desde ? new Date(turnoPrueba.desde)
      : new Date(new Date(ultimaPrueba.creado_en).getTime() + DIAS_ENTRE_PRUEBAS * 86400000);
    boton.hidden = true;   // sin botón apagado ni invitación a probar: solo la fecha
    document.getElementById("probar-plan-titulo").textContent = "Resultado de tu simulacro";
    // Falló, pero ya no quedan repeticiones: se dice por qué hay que esperar
    if (motivos.length) estado.textContent = "Has llegado al máximo de simulacros de esta semana, para no saturar a tus contactos.";
    estado.textContent += " Podrás repetirlo el " + proxima.toLocaleDateString("es-ES", { day: "numeric", month: "long" }) + ".";
  } else if (dias >= DIAS_RECORDAR_PRUEBA) {
    estado.textContent += " Toca hacer otro.";
    boton.className = "boton";
  }
  // Si salió bien, basta una línea; el resultado queda plegado. Si no, todo a la vista
  const salioBien = !motivos.length && consejo.hidden, bien = salioBien && dias < DIAS_RECORDAR_PRUEBA;
  caja.classList.toggle("probar-plan--bien", bien);
  // Uno antiguo que salió bien también va plegado: lo que toca es hacer otro
  if (detalle.dataset.aviso !== ultimaPrueba.id + salioBien) { detalle.dataset.aviso = ultimaPrueba.id + salioBien; detalle.open = !salioBien; }
  if (bien) {
    boton.textContent = "Hacer otro simulacro";
    estado.textContent = estado.textContent.replace(/^.*? (?=Podrás)|^.*$/, "");   // cuándo fue ya lo dice la línea de arriba
  }
}

document.getElementById("probar-plan-boton").addEventListener("click", () => {
  document.getElementById("probar-plan-confirmar").hidden = false;
  document.getElementById("probar-plan-boton").hidden = true;
});
document.getElementById("probar-plan-cancelar").addEventListener("click", () => {
  document.getElementById("probar-plan-confirmar").hidden = true;
  document.getElementById("probar-plan-boton").hidden = false;
});
document.getElementById("probar-plan-empezar").addEventListener("click", async (e) => {
  const boton = e.currentTarget;
  boton.disabled = true;
  const { error } = await bd.rpc("probar_plan");
  boton.disabled = false;
  document.getElementById("probar-plan-confirmar").hidden = true;
  document.getElementById("probar-plan-boton").hidden = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarAviso(aviso, "Simulacro en marcha. Aquí verás lo que responde cada contacto.");
  await Promise.all([cargarAlertaActiva(), cargarPruebas()]);   // js/estoy-bien.js
  document.getElementById("alerta-activa").scrollIntoView({ behavior: "smooth", block: "start" });
});
