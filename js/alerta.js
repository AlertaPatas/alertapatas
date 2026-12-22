/*
  alerta.js: la página alerta.html (responder a una alerta de la tarjeta de emergencia).
  Funciona SIN cuenta: el enlace personal ?c=TOKEN que llega por email es la llave.
  Usa ver_alerta y responder_alerta (SQL 19).
*/
const aviso = document.getElementById("aviso");
const token = new URLSearchParams(location.search).get("c") || "";
let alerta = null;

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
  document.getElementById("alerta-titulo").textContent = alerta.respuesta === "me_encargo" ? "Gracias, " + alerta.contacto
    : terminada ? "Prueba terminada"
    : dueno + " está probando su plan de emergencia";
  document.getElementById("alerta-intro").textContent = alerta.respuesta === "me_encargo"
    ? dueno + " ya sabe que puede contar contigo. En una emergencia de verdad, aquí tendrías todo lo que necesitan sus mascotas."
    : terminada || resuelta ? "No hace falta que hagas nada. ¡Gracias por estar ahí!"
    : "Esto es una prueba. " + dueno + " quiere comprobar que, si algún día le pasa algo, te llega el aviso y sabes qué hacer. Responde como lo harías de verdad.";
  const puedeResponder = !resuelta && !terminada && !alerta.respuesta;
  document.getElementById("responder").hidden = !puedeResponder;
  document.getElementById("responder-pregunta").textContent = "Si fuera de verdad, ¿podrías encargarte de sus mascotas?";
  const estado = document.getElementById("estado-alerta");
  estado.hidden = alerta.respuesta !== "no_puedo";
  if (alerta.respuesta === "no_puedo") estado.textContent = "Has dicho que no podrías. Como en una emergencia de verdad, avisamos a otra persona.";
  document.getElementById("invitar-cuenta").hidden = puedeResponder;
}

function pintarEstado() {
  if (alerta.es_prueba) return pintarPrueba();
  const dueno = alerta.propietario || "Esta persona";
  const resuelta = !!alerta.resuelto_en;
  // SQL 29: la dueña puede decir «Estoy bien» después de que alguien se encargue
  const porDueno = !!alerta.terminado_en || alerta.resuelto_por === "propietario";
  const yoMeEncargo = alerta.respuesta === "me_encargo";
  document.getElementById("alerta-titulo").textContent = porDueno ? dueno + " está bien"
    : yoMeEncargo ? "Gracias, " + alerta.contacto
    : resuelta ? alerta.resuelto_por + " se encarga"
    : dueno + " necesita tu ayuda";
  document.getElementById("alerta-etiqueta").textContent = resuelta || yoMeEncargo ? "Todo en orden" : "Alerta urgente";
  document.querySelector(".alerta-cabecera").classList.toggle("alerta-cabecera--resuelta", resuelta || yoMeEncargo);
  document.getElementById("alerta-intro").textContent = porDueno && yoMeEncargo
    ? dueno + " nos ha confirmado que está bien y la emergencia ha terminado. Poneos de acuerdo para que sus mascotas vuelvan a casa. ¡Gracias por encargarte!"
    : porDueno
    ? dueno + " nos ha confirmado que está bien. Ya no hace falta que hagas nada. ¡Gracias por estar ahí!"
    : yoMeEncargo
    ? "Te encargas de sus mascotas. Hemos avisado a " + dueno + " y a sus otros contactos. Abajo tienes todo lo que necesitan."
    : resuelta
    ? "Ya no hace falta que hagas nada. ¡Gracias por estar ahí!"
    : "Alguien ha usado la tarjeta de emergencia de " + dueno + " para avisar de que le ha pasado algo. Te eligió para cuidar de sus mascotas.";

  const puedeResponder = !resuelta && !alerta.respuesta;
  document.getElementById("responder").hidden = !puedeResponder;
  document.getElementById("responder-pregunta").textContent = "¿Puedes encargarte de sus mascotas?";
  const estado = document.getElementById("estado-alerta");
  estado.hidden = alerta.respuesta !== "no_puedo" || resuelta;
  if (alerta.respuesta === "no_puedo") estado.textContent = "Has dicho que no puedes. Ya estamos avisando a otra persona.";
  // Primero ayuda, luego cuenta: la invitación sale después de responder
  document.getElementById("invitar-cuenta").hidden = puedeResponder;
}

async function cargar() {
  const { data, error } = await bd.rpc("ver_alerta", { p_token: token });
  document.getElementById("cargando").hidden = true;
  if (error || !data) {
    document.getElementById("no-existe").hidden = false;
    return;
  }
  alerta = data;
  document.getElementById("contenido").hidden = false;
  pintarEstado();
  pintarDatos();
  pintarCuidados();
}

async function responder(respuesta, boton) {
  boton.disabled = true;
  const { error } = await bd.rpc("responder_alerta", { p_token: token, p_respuesta: respuesta });
  boton.disabled = false;
  if (error) {
    mostrarAviso(aviso, traducirError(error), "error");
    return cargar();
  }
  alerta.respuesta = respuesta;
  if (respuesta === "me_encargo") {
    alerta.resuelto_en = new Date().toISOString();
    alerta.resuelto_por = alerta.contacto;
  }
  pintarEstado();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.getElementById("boton-me-encargo").addEventListener("click", (e) => responder("me_encargo", e.currentTarget));
document.getElementById("boton-no-puedo").addEventListener("click", (e) => responder("no_puedo", e.currentTarget));

cargar();
