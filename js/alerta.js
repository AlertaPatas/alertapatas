/*
  alerta.js: la página alerta.html (responder a una alerta de la tarjeta de emergencia).
  Funciona SIN cuenta: el enlace personal ?c=TOKEN que llega por email es la llave.
  Usa ver_alerta y responder_alerta (SQL 19).
*/
const aviso = document.getElementById("aviso");
const token = new URLSearchParams(location.search).get("c") || "";
let alerta = null;
let respuestaEnCurso = false;

function crearEn(padre, etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto != null) el.textContent = texto;
  padre.append(el);
  return el;
}

function hace(fecha) {
  const min = Math.round((Date.now() - new Date(fecha)) / 60000);
  if (min < 1) return "ahora mismo";
  if (min < 60) return "hace " + min + " min";
  const h = Math.round(min / 60);
  if (h < 24) return "hace " + h + (h === 1 ? " hora" : " horas");
  return new Date(fecha).toLocaleString("es-ES", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
}

function pintarDatos() {
  const dl = document.getElementById("alerta-datos");
  dl.innerHTML = "";
  const fila = (etiqueta, valor) => {
    if (!valor) return;
    crearEn(dl, "dt", "", etiqueta);
    const dd = crearEn(dl, "dd", "");
    if (valor instanceof Node) dd.append(valor); else dd.textContent = valor;
  };
  if (!alerta.es_prueba) fila("Qué ha pasado", alerta.mensaje);   // en una prueba ya lo dice la cabecera
  fila("Dónde está", alerta.lugar);
  if (alerta.telefono) {
    const a = document.createElement("a");
    a.href = "tel:" + alerta.telefono.replace(/[^\d+]/g, "");
    a.textContent = alerta.telefono;
    fila("Teléfono de quien avisa", a);
  }
  if (alerta.latitud != null && alerta.longitud != null) {
    const a = document.createElement("a");
    a.href = "https://www.google.com/maps/search/?api=1&query=" + alerta.latitud + "," + alerta.longitud;
    a.target = "_blank"; a.rel = "noopener";
    a.textContent = "Ver en el mapa";
    fila("Ubicación", a);
  }
  fila("Cuándo", hace(alerta.creado_en));
}

function pintarCuidados() {
  const lista = document.getElementById("lista-cuidados");
  lista.innerHTML = "";
  const mascotas = alerta.mascotas || [];
  document.getElementById("cuidados").hidden = mascotas.length === 0;
  document.getElementById("cuidados-titulo").textContent = mascotas.length === 1
    ? "Lo que necesita " + mascotas[0].nombre : "Lo que necesitan sus mascotas";
  mascotas.forEach((m) => {
    const tarjeta = crearEn(lista, "article", "bloque alerta-mascota");
    crearEn(tarjeta, "h3", "", m.nombre + " · " + nombreDeEspecie(m.especie));   // js/especies.js
    const dl = crearEn(tarjeta, "dl", "alerta-datos");
    const fila = (etiqueta, valor) => { if (valor) { crearEn(dl, "dt", "", etiqueta); crearEn(dl, "dd", "", valor); } };
    fila("Comida", m.dieta);
    fila("Medicación", m.medicacion);
    fila("Alergias", m.alergias);
    fila("Cuidados", m.cuidados);
    fila("Veterinario", [m.veterinario_nombre, m.veterinario_telefono].filter(Boolean).join(" · "));
    (m.campos_extra || []).forEach((d) => fila(d.nombre, d.valor));
    if (!dl.children.length) crearEn(tarjeta, "p", "texto-suave", "Su ficha aún no tiene cuidados apuntados.");
  });
}

// «Probar tu plan» (SQL 30): la misma página, pero que se vea a la primera que no ha pasado nada
function pintarPrueba() {
  const dueno = alerta.propietario || "Esta persona";
  const terminada = !!alerta.terminado_en;
  const resuelta = !!alerta.resuelto_en;
  document.querySelector(".alerta-cabecera").classList.add("alerta-cabecera--prueba");
  document.querySelector(".emergencia").hidden = true;
  document.getElementById("alerta-etiqueta").textContent = "Prueba · No ha pasado nada";
  document.getElementById("alerta-titulo").textContent = terminada ? "Prueba terminada"
    : alerta.respuesta === "me_encargo" ? "Gracias, " + alerta.contacto
    : dueno + " está probando su plan de emergencia";
  document.getElementById("alerta-intro").textContent = terminada ? "El simulacro ha terminado. No hace falta que hagas nada."
    : alerta.respuesta === "me_encargo" ? "Tu respuesta se ha registrado. Abajo aparecen las mascotas que has aceptado."
    : resuelta ? "No hace falta que hagas nada. ¡Gracias por estar ahí!"
    : "Esto es un simulacro interno. Responde como lo harías de verdad; no se envían notificaciones externas.";
  const puedeResponder = !resuelta && !terminada && !alerta.respuesta && (!alerta.cobertura_individual || (alerta.mascotas || []).length > 0);
  document.getElementById("responder").hidden = !puedeResponder;
  document.getElementById("responder-pregunta").textContent = "Si fuera de verdad, ¿podrías cuidar las mascotas que tienes asignadas?";
  const estado = document.getElementById("estado-alerta");
  if (!puedeResponder && !terminada && !resuelta && !alerta.respuesta && alerta.cobertura_individual) {
    estado.hidden = false; estado.textContent = "No hay mascotas pendientes asignadas a este enlace.";
    document.getElementById("invitar-cuenta").hidden = true; return;
  }
  estado.hidden = terminada || resuelta || alerta.respuesta !== "no_puedo";
  if (alerta.respuesta === "no_puedo") estado.textContent = "Has dicho que no podrías. La respuesta se ha registrado.";
  document.getElementById("invitar-cuenta").hidden = !resuelta && !alerta.terminado_en;
}

function pintarEstado() {
  if (AP_CONFIG.modoPruebas || alerta.es_prueba) return pintarPrueba();
  const dueno = alerta.propietario || "Esta persona";
  const resuelta = !!alerta.resuelto_en;
  // SQL 29: la dueña puede decir «Estoy bien» después de que alguien se encargue
  const porDueno = !!alerta.terminado_en || alerta.resuelto_por === "propietario";
  const yoMeEncargo = alerta.respuesta === "me_encargo";
  document.getElementById("alerta-titulo").textContent = porDueno ? dueno + " está bien"
    : yoMeEncargo ? "Gracias, " + alerta.contacto
    : resuelta ? "Hay ayuda aceptada para las mascotas"
    : dueno + " necesita tu ayuda";
  document.getElementById("alerta-etiqueta").textContent = resuelta ? "Respuestas registradas" : yoMeEncargo ? "Respuesta registrada" : "Alerta urgente";
  document.querySelector(".alerta-cabecera").classList.toggle("alerta-cabecera--resuelta", resuelta);
  document.getElementById("alerta-intro").textContent = porDueno && yoMeEncargo
    ? dueno + " nos ha confirmado que está bien y la emergencia ha terminado. Poneos de acuerdo para que sus mascotas vuelvan a casa. ¡Gracias por encargarte!"
    : porDueno
    ? dueno + " nos ha confirmado que está bien. Ya no hace falta que hagas nada. ¡Gracias por estar ahí!"
    : yoMeEncargo
    ? "Tu respuesta se ha registrado. Abajo tienes las mascotas que has aceptado cuidar."
    : resuelta
    ? "Ya no hace falta que hagas nada. ¡Gracias por estar ahí!"
    : "Alguien ha usado la tarjeta de emergencia de " + dueno + " para avisar de que le ha pasado algo. Te eligió para cuidar de sus mascotas.";

  const puedeResponder = !resuelta && !alerta.terminado_en && !alerta.respuesta && (!alerta.cobertura_individual || (alerta.mascotas || []).length > 0);
  document.getElementById("responder").hidden = !puedeResponder;
  document.getElementById("responder-pregunta").textContent = "¿Puedes encargarte de las mascotas indicadas?";
  const estado = document.getElementById("estado-alerta");
  estado.hidden = alerta.respuesta !== "no_puedo" || resuelta;
  if (alerta.respuesta === "no_puedo") estado.textContent = "Has dicho que no puedes. Ya estamos avisando a otra persona.";
  // Primero ayuda, luego cuenta: la invitación sale después de responder
  document.getElementById("invitar-cuenta").hidden = !resuelta && !alerta.terminado_en;
}

async function cargar() {
  const errorConsulta = document.getElementById("error-consulta");
  try {
    const { data, error } = await bd.rpc("ver_alerta", { p_token: token });
    if (error) throw error;
    if (!data) {
      alerta = null;
      document.getElementById("contenido").hidden = true;
      errorConsulta.hidden = true;
      document.getElementById("no-existe").hidden = false;
      return false;
    }
    alerta = data;
    document.getElementById("no-existe").hidden = true;
    errorConsulta.hidden = true;
    document.getElementById("contenido").hidden = false;
    pintarEstado();
    pintarSeleccionMascotas();
    pintarDatos();
    pintarCuidados();
    return true;
  } catch {
    alerta = null;
    mostrarErrorConsultaPublica();
    return false;
  } finally { document.getElementById("cargando").hidden = true; }
}

function pintarSeleccionMascotas() {
  const campo = document.getElementById("mascotas-aceptar");
  const lista = document.getElementById("mascotas-aceptar-lista");
  campo.hidden = !alerta.cobertura_individual || document.getElementById("responder").hidden;
  lista.replaceChildren();
  if (campo.hidden) return;
  alerta.mascotas.forEach(m => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox"; input.value = m.id; input.checked = true;
    label.append(input,document.createTextNode(m.nombre));
    lista.append(label);
  });
}
async function responder(respuesta) {
  if (respuestaEnCurso || !alerta || document.getElementById("responder").hidden) return;
  respuestaEnCurso = true;
  const botones = ["boton-me-encargo", "boton-no-puedo"].map(id => document.getElementById(id));
  botones.forEach(b => b.disabled = true);
  const campo = document.getElementById("mascotas-aceptar");
  const botonActual = botones[respuesta === "me_encargo" ? 0 : 1];
  const textoOriginal = botonActual.textContent;
  botonActual.textContent = "Registrando…";
  campo.disabled = true;
  try {
    const seleccion = alerta.cobertura_individual && respuesta === "me_encargo"
      ? [...document.querySelectorAll("#mascotas-aceptar-lista input:checked")].map(e => e.value) : [];
    if (alerta.cobertura_individual && respuesta === "me_encargo" && !seleccion.length) {
      mostrarAviso(aviso,"Selecciona al menos una mascota o pulsa No puedo.","error"); return;
    }
    const { error } = alerta.cobertura_individual
      ? await bd.rpc("responder_alerta_mascotas", {p_token: token,p_respuesta: respuesta,p_mascotas: seleccion})
      : await bd.rpc("responder_alerta", {p_token: token,p_respuesta: respuesta});
    // Leer el resultado persistido; no inventar una resolución global a partir de una respuesta.
    if (!(await cargar())) return;
    if (error && alerta?.respuesta !== respuesta) mostrarAviso(aviso, traducirError(error), "error");
    else if (alerta?.respuesta !== respuesta) mostrarAviso(aviso, "No hemos podido confirmar tu respuesta. Revisa el estado.", "error");
    else {
      const titulo = document.getElementById("alerta-titulo");
      titulo.tabIndex = -1; titulo.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "auto" });
    }
  } catch (e) {
    // Si se perdió la respuesta HTTP, comprobar el estado antes de permitir otro envío.
    if (await cargar()) {
      if (alerta?.respuesta !== respuesta) estadoPublico(aviso, "No hemos podido confirmar tu respuesta. Revisa el estado.", "error");
    }
  } finally {
    respuestaEnCurso = false;
    botones.forEach(b => b.disabled = false);
    campo.disabled = false;
    botonActual.textContent = textoOriginal;
  }
}

document.getElementById("boton-me-encargo").addEventListener("click", (e) => responder("me_encargo", e.currentTarget));
document.getElementById("boton-no-puedo").addEventListener("click", (e) => responder("no_puedo", e.currentTarget));

cargar();
