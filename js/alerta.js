/*
  alerta.js: la página alerta.html (responder a una alerta de la tarjeta de emergencia).
  Funciona SIN cuenta: el enlace personal ?c=TOKEN que llega por email es la llave.
  Usa ver_alerta y responder_alerta (SQL 19).
  Quien ya cuida ve primero a quién llamar y cómo recogerla, luego los cuidados y la carta; lo demás, al final.
*/
const aviso = document.getElementById("aviso");
let token = new URLSearchParams(location.search).get("c") || "";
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

// Está cuidando de alguna mascota y la emergencia (o la prueba) sigue abierta
const estaCuidando = () => alerta?.respuesta === "me_encargo" && !alerta.terminado_en && !!nombresAceptadas();

// Quien avisó marcó «Iba con alguna mascota» (js/tarjeta.js lo pone al principio del mensaje)
const ibaConMascota = () => !alerta.es_prueba && [alerta, ...(alerta.aportaciones || [])].some(x => (x.mensaje || "").startsWith("Iba con alguna mascota."));

function ordenar() {
  const contenido = document.getElementById("contenido"), cuidando = estaCuidando();
  // Si iba con ella, dónde está la mascota hace falta para ir a recogerla: sigue abierto y arriba
  const iba = ibaConMascota();
  (cuidando && iba ? ["ahora", "que-ha-pasado", "cuidados", "cartas", "rectificar-ayuda", "renunciar-ayuda"]
    : cuidando ? ["ahora", "cuidados", "cartas", "que-ha-pasado", "rectificar-ayuda", "renunciar-ayuda"]
    : ["que-ha-pasado", "ahora", "responder", "rectificar-ayuda", "estado-alerta"])
    .forEach(id => contenido.append(document.getElementById(id)));
  contenido.append(contenido.querySelector(".emergencia"));
  if (!cuidando) ["cuidados", "cartas", "renunciar-ayuda"].forEach(id => contenido.append(document.getElementById(id)));
  contenido.append(document.getElementById("invitar-cuenta"));
  document.getElementById("que-ha-pasado").open = !cuidando || iba;
  // Quien avisa no sabe qué mascota es: puede ser otra, y la suya seguir sola en casa
  const suyas = alerta.mascotas || [], nota = document.getElementById("queda-en-casa");
  const enCasa = alerta.propietario ? "en casa de " + alerta.propietario : "en su casa";
  nota.hidden = !iba || !suyas.length;
  nota.textContent = nota.hidden ? "" : suyas.length === 1
    ? "Comprueba que es " + suyas[0].nombre + ". Si no lo es, puede que te espere " + enCasa + "."
    : "Comprueba cuáles son. Las demás puede que te esperen " + enCasa + ".";
}

// Llamar es lo primero. En una prueba, solo después de responder.
function pintarLlamadas() {
  const caja = document.getElementById("ahora-llamar"), cuidando = estaCuidando(), vistos = new Set();
  caja.replaceChildren();
  const llamar = (telefono, texto) => {
    const numero = (telefono || "").replace(/[^\d+]/g, "");
    if (!numero || vistos.has(numero)) return;
    vistos.add(numero);
    crearEn(caja, "a", "boton i i-telefono" + (cuidando && !caja.children.length ? "" : " boton--secundario"), texto).href = "tel:" + numero;
  };
  if (!sinAccionPersonal(alerta) && !alerta.terminado_en && (!alerta.es_prueba || cuidando)) {
    llamar(alerta.propietario_telefono, "Llamar a " + (alerta.propietario || "quien tiene la emergencia"));
    llamar(alerta.telefono, "Llamar a quien ha avisado");
    (alerta.aportaciones || []).forEach(x => llamar(x.telefono, "Llamar a quien ha añadido información"));
  }
  document.getElementById("ahora-titulo").hidden = !cuidando;
  ajustarAhora();
}

// Lo privado (cómo recogerla y la carta) solo está en pantalla, y en memoria, mientras el servidor lo siga dando.
// Si una comprobación dice que ya no cuida de una mascota, lo suyo se quita en el momento, sin esperar a leer el resto.
const privado = {
  recogidas: { leer: "leer_recogidas_v2", pintar: () => pintarRecogidas(), datos: [], turno: 0 },
  cartas: { leer: "leer_cartas_v2", pintar: () => pintarCartas(), datos: [], turno: 0 },
};
const idsAceptadas = () => !estaCuidando() || alerta.es_prueba ? []
  : (alerta.mascotas || []).filter(m => !alerta.cobertura_individual || m.aceptada === true).map(m => m.id);
function quitarNoAutorizado() {
  const ids = idsAceptadas();
  for (const p of Object.values(privado)) {
    p.turno++;   // lo que se hubiera pedido antes ya no vale
    const quedan = p.datos.filter(d => ids.includes(d.id));
    if (quedan.length !== p.datos.length) { p.datos = quedan; p.pintar(); }
  }
}
// true = leído; false = no se ha podido, y sigue lo que ya había y estaba autorizado; undefined = la ha adelantado otra petición.
async function leerPrivado(p) {
  const turno = ++p.turno;
  let datos = [];
  if (idsAceptadas().length || (!alerta && p === privado.cartas)) {   // pasados tres días solo se puede leer la carta
    try {
      const { data, error } = await bd.rpc(p.leer, { p_token: token });
      if (error || !Array.isArray(data)) throw error;
      datos = data;
    } catch { return turno === p.turno ? false : undefined; }
  }
  if (turno !== p.turno) return undefined;
  if (JSON.stringify(datos) !== JSON.stringify(p.datos)) { p.datos = datos; p.pintar(); }   // sin cambios, no se repinta mientras alguien lee
  return true;
}

// Quién tiene llaves, dónde está el transportín…
function pintarRecogidas() {
  const { datos } = privado.recogidas, caja = document.getElementById("ahora-recoger");
  caja.replaceChildren();
  caja.hidden = !datos.length;
  // Si es lo mismo para varias, se dice una vez
  [...new Set(datos.map(d => d.texto))].forEach(texto => {
    crearEn(caja, "h3", "", "Cómo recoger a " + juntarNombres(datos.filter(d => d.texto === texto).map(d => d.nombre)));
    crearEn(caja, "p", "alerta-recoger", texto).setAttribute("data-sin-traducir", "");
  });
  ajustarAhora();
}
function ajustarAhora() {
  document.getElementById("ahora").hidden = !document.getElementById("ahora-llamar").children.length && !privado.recogidas.datos.length;
}

function pintarDatos() {
  const dl = document.getElementById("alerta-datos"), panel = document.getElementById("que-ha-pasado");
  dl.innerHTML = "";
  panel.hidden = sinAccionPersonal(alerta) || !!alerta.terminado_en;
  document.getElementById("que-ha-pasado-resumen").textContent = hace(alerta.creado_en);
  if(sinAccionPersonal(alerta))return;
  const fila = (etiqueta, valor) => {
    if (!valor) return;
    crearEn(dl, "dt", "", etiqueta);
    const dd = crearEn(dl, "dd", "");
    if (valor instanceof Node) dd.append(valor); else dd.textContent = valor;
  };
  if (!alerta.es_prueba) fila("Mensaje", alerta.mensaje);   // en una prueba ya lo dice la cabecera
  fila("Dónde está", alerta.lugar);
  fila("Teléfono de quien avisa", alerta.telefono);
  if (alerta.latitud != null && alerta.longitud != null) {
    const a = document.createElement("a");
    a.href = "https://www.google.com/maps/search/?api=1&query=" + alerta.latitud + "," + alerta.longitud;
    a.target = "_blank"; a.rel = "noopener";
    a.textContent = "Ver en el mapa";
    fila("Ubicación", a);
  }
  fila("Cuándo", hace(alerta.creado_en));
  for (const x of alerta.aportaciones || []) {
    fila("Información adicional", hace(x.creado_en));
    fila("Mensaje", x.mensaje);
    fila("Lugar", x.lugar);
    fila("Teléfono de quien avisa", x.telefono);
    if (Number.isFinite(x.latitud) && Number.isFinite(x.longitud)) {
      const a = document.createElement("a");
      a.href = "https://www.google.com/maps/search/?api=1&query=" + x.latitud + "," + x.longitud;
      a.target = "_blank"; a.rel = "noopener"; a.textContent = "Ver en el mapa";
      fila("Ubicación",a);
    }
  }
}

const NOTA_HOJA = "Lleva el teléfono de su responsable. Dásela solo a quien te ayude con los cuidados.";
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
    fila("Veterinario", m.veterinario_nombre);
    if (m.veterinario_telefono) {
      crearEn(dl, "dt", "", "Teléfono del veterinario");
      const a = crearEn(crearEn(dl, "dd", ""), "a", "boton boton--secundario boton--pequeno i i-telefono", "Llamar al " + m.veterinario_telefono);
      a.href = "tel:" + m.veterinario_telefono.replace(/[^\d+]/g, "");
    }
    (m.campos_extra || []).forEach((d) => fila(d.nombre, d.valor));
    if (!dl.children.length) crearEn(tarjeta, "p", "texto-suave", "Su ficha aún no tiene cuidados apuntados.");
  });
  document.getElementById("hoja-cuidados").hidden = !estaCuidando();
  document.getElementById("hoja-cuidados-nota").textContent = NOTA_HOJA;
}

// «Hacer un simulacro» (SQL 30): la misma página, pero que se vea a la primera que no ha pasado nada
function pintarPrueba() {
  const dueno = alerta.propietario || "Esta persona";
  const terminada = !!alerta.terminado_en;
  const resuelta = !!alerta.resuelto_en;
  document.querySelector(".alerta-cabecera").classList.add("alerta-cabecera--prueba");
  document.querySelector(".emergencia").hidden = true;
  document.getElementById("alerta-etiqueta").textContent = "Simulacro · No ha pasado nada";
  document.getElementById("alerta-titulo").textContent = terminada ? "Simulacro terminado"
    : alerta.respuesta === "me_encargo" ? (nombresAceptadas() ? "En este simulacro te encargas de " + nombresAceptadas() : "Gracias, " + alerta.contacto)
    : dueno + " está haciendo un simulacro de emergencia";
  document.getElementById("alerta-intro").textContent = terminada ? "El simulacro ha terminado. No hace falta que hagas nada."
    : alerta.respuesta === "me_encargo" ? (alerta.renunciadas?.length ? "Tu cambio se ha registrado. Consulta las mascotas de las que sigues encargándote." : "Así lo verías en una emergencia real, hasta que " + dueno + " termine el simulacro. Si tienes cuenta, también aparece en «Plan».")
    : resuelta ? "No hace falta que hagas nada. ¡Gracias por estar ahí!"
    : textoRepregunta() ? textoRepregunta() + " Esto es un simulacro: no ha pasado nada."
    : "Esto es un simulacro. Responde como lo harías en una emergencia real.";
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
  invitarACuenta(resuelta || !!alerta.terminado_en);
}

// Una emergencia puede seguir abierta para otras mascotas sin requerir acción de este contacto.
function sinAccionPersonal(a){
  return !!a?.cobertura_individual && !a.terminado_en && !a.respuesta &&
    (a.solicitud_sustituida || !(a.mascotas||[]).length);
}
function pintarSinAccion(){
  const prueba=!!alerta.es_prueba;
  const atendidas=Array.isArray(alerta.ofrecidas_atendidas)?alerta.ofrecidas_atendidas:[];
  document.querySelector(".alerta-cabecera").classList.toggle("alerta-cabecera--prueba",prueba);
  document.querySelector(".alerta-cabecera").classList.toggle("alerta-cabecera--resuelta",!prueba);
  document.querySelector(".emergencia").hidden=prueba;
  document.getElementById("alerta-etiqueta").textContent=prueba?"Simulacro · No ha pasado nada":"Sin acciones pendientes";
  document.getElementById("alerta-titulo").textContent=alerta.solicitud_sustituida?"Solicitud sustituida":"No necesitas hacer nada ahora";
  document.getElementById("alerta-intro").textContent=atendidas.length
    ? atendidas.join(", ")+(atendidas.length===1?" ya tiene ayuda aceptada.":" ya tienen ayuda aceptada.")+" No tienes tareas pendientes en esta alerta."
    : alerta.solicitud_sustituida?"Esta solicitud ya no está activa. Si vuelven a necesitar tu ayuda, consulta el nuevo aviso."
    : "No tienes mascotas pendientes de ayuda en esta solicitud. La emergencia puede seguir abierta.";
  document.getElementById("responder").hidden=true;
  document.getElementById("estado-alerta").hidden=true;
  document.getElementById("invitar-cuenta").hidden=true;
}
const juntarNombres = n => n.length < 2 ? n.join("") : n.slice(0, -1).join(", ") + " y " + n[n.length - 1];
// «Luna y Toby»: las que has aceptado cuidar y a las que no has renunciado
function nombresAceptadas() {
  return juntarNombres((alerta.mascotas || []).filter(m => !alerta.cobertura_individual || m.aceptada === true).map(m => m.nombre));
}
// Las mascotas para las que ahora mismo no hay ningún otro contacto disponible (SQL 68)
function nombresSinAlternativa(ids) {
  return juntarNombres((alerta.mascotas || []).filter(m => m.sin_alternativa === true && (!ids || ids.includes(m.id))).map(m => m.nombre));
}
function pintarUltimaOpcion() {
  const p = document.getElementById("ultima-opcion"), solas = nombresSinAlternativa();
  p.hidden = !solas || document.getElementById("responder").hidden;
  p.textContent = p.hidden ? "" : "Ahora mismo no hay ningún otro contacto disponible para " + solas + ". Si tampoco puedes, dínoslo: así se verá que hace falta buscar otra ayuda.";
}
// Ya respondiste, pero la situación ha cambiado y nadie cuida de estas mascotas
function textoRepregunta() {
  return alerta.repregunta && !alerta.respuesta && !alerta.resuelto_en && !alerta.terminado_en
    ? "Volvemos a preguntarte porque la situación ha cambiado y nadie cuida ahora de " + juntarNombres((alerta.mascotas || []).map(m => m.nombre)) + "." : "";
}
function pintarEstado() {
  if(sinAccionPersonal(alerta))return pintarSinAccion();
  if (alerta.es_prueba) return pintarPrueba();
  const dueno = alerta.propietario || "Esta persona";
  const resuelta = !!alerta.resuelto_en;
  // SQL 29: la dueña puede decir «Estoy bien» después de que alguien se encargue
  const porDueno = !!alerta.terminado_en || alerta.resuelto_por === "propietario";
  const yoMeEncargo = alerta.respuesta === "me_encargo";
  const aceptadas = nombresAceptadas(), cuidando = estaCuidando();
  document.getElementById("alerta-titulo").textContent = porDueno ? dueno + " está bien"
    : yoMeEncargo ? (aceptadas ? "Cuidas de " + aceptadas : "Gracias, " + alerta.contacto)
    : resuelta ? "Hay ayuda aceptada para las mascotas"
    : dueno + " necesita tu ayuda";
  document.getElementById("alerta-etiqueta").textContent = cuidando ? "Lo tienes tú" : resuelta ? "Respuestas registradas" : yoMeEncargo ? "Respuesta registrada" : "Alerta urgente";
  document.querySelector(".alerta-cabecera").classList.toggle("alerta-cabecera--resuelta", (resuelta || porDueno) && !cuidando);
  document.querySelector(".emergencia").hidden = !!alerta.terminado_en;
  document.querySelector(".alerta-cabecera").classList.toggle("alerta-cabecera--cuidando", cuidando);
  document.getElementById("alerta-intro").textContent = porDueno && yoMeEncargo
    ? dueno + " nos ha confirmado que está bien y la emergencia ha terminado. Poneos de acuerdo para que sus mascotas vuelvan a casa. ¡Gracias por encargarte!"
    : porDueno
    ? dueno + " nos ha confirmado que está bien. Ya no hace falta que hagas nada. ¡Gracias por estar ahí!"
    : yoMeEncargo
    ? (alerta.renunciadas?.length ? "Tu cambio se ha registrado. Consulta las mascotas de las que sigues encargándote." : "Hasta que " + dueno + " diga que está bien. Para volver aquí, abre otra vez el email.")
    : resuelta
    ? "Ya no hace falta que hagas nada. ¡Gracias por estar ahí!"
    : textoRepregunta() ? textoRepregunta()
    : "Alguien ha usado la tarjeta de emergencia de " + dueno + " para avisar de que le ha pasado algo. Te eligió para cuidar de sus mascotas.";

  const puedeResponder = !resuelta && !alerta.terminado_en && !alerta.respuesta && (!alerta.cobertura_individual || (alerta.mascotas || []).length > 0);
  document.getElementById("responder").hidden = !puedeResponder;
  document.getElementById("responder-pregunta").textContent = "¿Puedes cuidar de " + (juntarNombres((alerta.mascotas || []).map(m => m.nombre)) || "sus mascotas") + "?";
  const estado = document.getElementById("estado-alerta");
  estado.hidden = alerta.respuesta !== "no_puedo" || resuelta;
  if (alerta.respuesta === "no_puedo") estado.textContent = "Has dicho que no puedes. Buscaremos otras opciones si quedan contactos disponibles.";
  // Primero ayuda, luego cuenta: la invitación sale después de responder
  invitarACuenta(resuelta || !!alerta.terminado_en);
}

// Crear una cuenta solo se propone a quien no ha entrado en la suya
async function invitarACuenta(mostrar) {
  const caja = document.getElementById("invitar-cuenta");
  caja.hidden = true;
  if (!mostrar) return;
  try { const { data } = await bd.auth.getSession(); caja.hidden = !!data.session; } catch { caja.hidden = false; }
}

// Solo vale la última: una respuesta atrasada no devuelve a la pantalla lo que ya se había quitado.
let turnoAlerta = 0;
async function cargar(leida) {
  const turno = ++turnoAlerta, errorConsulta = document.getElementById("error-consulta");
  try {
    const { data, error } = leida || await bd.rpc("ver_alerta", { p_token: token });
    if (turno !== turnoAlerta) return false;
    if (error) throw error;
    alerta = data || null;
    retirado = false;
    quitarNoAutorizado();
    if (!data) {
      document.getElementById("contenido").hidden = true;
      errorConsulta.hidden = true;
      document.getElementById("contenido").after(document.getElementById("cartas"));   // que se vea aunque lo demás se oculte
      vaciarDatos();
      await leerSoloCarta(true);
      return false;
    }
    document.getElementById("alerta-antigua").hidden = true;
    document.getElementById("no-existe").hidden = true;
    errorConsulta.hidden = true;
    document.getElementById("contenido").hidden = false;
    ordenar();
    pintarEstado();
    pintarLlamadas();
    pintarUltimaOpcion();
    pintarSeleccionMascotas();
    pintarRectificar();
    pintarRenuncia();
    pintarDatos();
    pintarCuidados();
    leerPrivado(privado.recogidas);
    leerPrivado(privado.cartas);
    if (alerta.terminado_en && typeof quitarNotificaciones === "function") quitarNotificaciones(n => String(n.data?.url).includes(token));   // js/app.js
    return true;
  } catch {
    if (turno === turnoAlerta) retirarPrivado();
    return false;
  } finally { document.getElementById("cargando").hidden = true; }
}
// Pasados tres días la alerta ya no se enseña, pero su carta sí. exigir: si no se puede comprobar, no se enseña.
async function leerSoloCarta(exigir) {
  const turno = turnoAlerta, leida = await leerPrivado(privado.cartas);
  if (turno !== turnoAlerta) return undefined;
  if (leida === undefined || (!leida && !exigir)) return leida;
  if (!leida) return void retirarPrivado();   // no se puede decir que la alerta no exista
  const hay = privado.cartas.datos.length > 0;
  document.getElementById("alerta-antigua").hidden = !hay;
  document.getElementById("no-existe").hidden = hay;
  return true;
}

// La carta de quien ha tenido la emergencia. El servidor solo la da a quien ha aceptado cuidar de esa mascota.
let cartasHechas = new Map();   // la que no cambia conserva su sitio: se puede seguir leyendo
function pintarCartas() {
  const { datos } = privado.cartas, caja = document.getElementById("cartas"), antes = cartasHechas;
  cartasHechas = new Map(datos.map(c => [JSON.stringify(c), antes.get(JSON.stringify(c)) || hacerCarta(c)]));
  caja.replaceChildren(...cartasHechas.values());
  caja.hidden = !datos.length;
}
function hacerCarta(c) {
  const art = document.createElement("article");
  art.className = "bloque alerta-carta";
  crearEn(art, "h2", "", c.de ? c.de + " te ha escrito una carta" : "Una carta para ti");
  crearEn(art, "p", "grupo__nota nota-visible", "Para quien cuide de " + c.nombre);
  const plegada = crearEn(art, "details", "alerta-carta__abrir");
  plegada.open = !alerta;   // pasados tres días, la carta es lo único que queda
  crearEn(plegada, "summary", "boton boton--secundario", "Leer la carta");
  crearEn(plegada, "div", "alerta-carta__texto", c.texto).setAttribute("data-sin-traducir", "");
  const boton = crearEn(plegada, "button", "boton boton--secundario i i-documento", "Descargar la carta");
  boton.type = "button";
  const nota = crearEn(plegada, "p", "grupo__nota nota-visible", "Guárdala si la quieres conservar: dejará de verse aquí cuando termine la emergencia.");
  boton.addEventListener("click", () => guardarCartaPdf(boton, nota, JSON.stringify(c)));
  return art;
}
// Lo que hace falta para el PDF solo se carga al pedirlo, para que la alerta abra rápido
const VERSION_ARCHIVOS = document.currentScript?.src.split("?")[1] || "";
const cargarParaPdf = (archivo) => new Promise((ok, fallo) => {
  const s = document.createElement("script");
  s.src = "/js/" + archivo + "?" + VERSION_ARCHIVOS; s.onload = ok; s.onerror = fallo;
  document.head.append(s);
});
async function guardarCartaPdf(boton, nota, clave) {
  // Si el servidor ya no la da, desaparece; sin conexión sigue siendo la que se está leyendo.
  // Se pregunta al pulsar y otra vez con el PDF hecho. Si otra lectura se adelanta, su respuesta aún no ha llegado: se repite.
  const cartaVigente = async () => {
    for (let i = 0; i < 3; i++) {
      const leida = await (alerta ? leerPrivado(privado.cartas) : leerSoloCarta(false));
      if (leida !== undefined) return privado.cartas.datos.find(c => JSON.stringify(c) === clave);
    }
  };
  boton.disabled = true;
  try {
    if (typeof cargarLibrerias !== "function") await cargarParaPdf("pdfs.js");
    if (typeof pdfCarta !== "function") await cargarParaPdf("pdf-plan.js");
    const c = await cartaVigente();
    if (!c) throw new Error("La carta ya no está disponible");
    await pdfCarta({ mascota: { nombre: c.nombre, especie: c.especie, fotos: [] }, texto: c.texto, fecha: c.actualizada_en, firma: c.de, sigue: cartaVigente });
  } catch { nota.setAttribute("role", "status"); nota.textContent = "No hemos podido generar el PDF. Inténtalo de nuevo."; }
  finally { boton.disabled = false; }
}

// La hoja de cuidados, solo de las mascotas que ha aceptado. Se vuelve a preguntar al pulsar y con el PDF hecho, como en la carta.
document.getElementById("boton-hoja-cuidados").addEventListener("click", async (e) => {
  const boton = e.currentTarget, nota = document.getElementById("hoja-cuidados-nota");
  const suyas = a => (a?.respuesta === "me_encargo" && !a.terminado_en && a.mascotas || []).filter(m => !a.cobertura_individual || m.aceptada === true);
  const leer = async () => {
    const { data, error } = await bd.rpc("ver_alerta", { p_token: token });
    if (error) throw error;
    return data;
  };
  boton.disabled = true; nota.textContent = NOTA_HOJA;
  try {
    if (typeof cargarLibrerias !== "function") await cargarParaPdf("pdfs.js");
    if (typeof pdfHojaDeCuidados !== "function") await cargarParaPdf("pdf-plan.js");
    const datos = await leer(), mascotas = suyas(datos), ids = mascotas.map(m => m.id).join();
    if (!mascotas.length) return void await cargar({ data: datos });
    await pdfHojaDeCuidados({ mascotas: mascotas.map(m => ({ ...m, fotos: [], sinDatos: "Su ficha aún no tiene cuidados apuntados." })),
      nombre: datos.propietario, telefono: datos.propietario_telefono, cuida: datos.contacto,
      sigue: async () => suyas(await leer()).map(m => m.id).join() === ids });
  } catch { nota.textContent = "No hemos podido generar el PDF. Inténtalo de nuevo."; }
  finally { boton.disabled = false; }
});

function pintarSeleccionMascotas() {
  const campo = document.getElementById("mascotas-aceptar");
  const lista = document.getElementById("mascotas-aceptar-lista");
  const unica = alerta.cobertura_individual && !document.getElementById("responder").hidden && alerta.mascotas.length === 1 ? alerta.mascotas[0] : null;
  campo.hidden = !!unica || !alerta.cobertura_individual || document.getElementById("responder").hidden;
  lista.replaceChildren();
  const todas = document.getElementById("seleccionar-todas");
  const aceptar = document.getElementById("boton-me-encargo");
  const rechazar = document.getElementById("boton-no-puedo");
  aceptar.textContent = unica ? "Yo cuido de " + unica.nombre : campo.hidden ? "Me encargo yo" : "Cuidar las seleccionadas";
  rechazar.textContent = campo.hidden ? "No puedo" : "No puedo cuidar de ninguna";
  todas.hidden = campo.hidden || alerta.mascotas.length < 2;
  if (campo.hidden) return;
  alerta.mascotas.forEach(m => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox"; input.value = m.id; input.checked = false;
    label.append(input,document.createTextNode(m.nombre));
    lista.append(label);
  });
}
document.getElementById("seleccionar-todas").addEventListener("click", () => {
  if (respuestaEnCurso) return;
  document.querySelectorAll("#mascotas-aceptar-lista input").forEach(input => input.checked = true);
});
function respuestaCoincide(respuesta, seleccion) {
  if (alerta?.respuesta !== respuesta) return false;
  if (!alerta.cobertura_individual || respuesta !== "me_encargo") return true;
  const aceptadas = (alerta.mascotas || []).filter(m => m.aceptada === true).map(m => m.id);
  return aceptadas.length === seleccion.length && seleccion.every(id => aceptadas.includes(id));
}
function confirmarRespuesta(respuesta, seleccion, error) {
  if (respuestaCoincide(respuesta, seleccion)) {
    aviso.hidden = true;
    const titulo = document.getElementById("alerta-titulo");
    titulo.tabIndex = -1; titulo.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "auto" });
  } else if (alerta?.respuesta) {
    estadoPublico(aviso, "La respuesta registrada es distinta de la que acabas de elegir. Revisa las mascotas indicadas.", "error");
  } else {
    estadoPublico(aviso, error ? traducirError(error) : "No hemos podido confirmar tu respuesta. Revisa el estado.", "error");
  }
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
  const seleccion = alerta.cobertura_individual && respuesta === "me_encargo"
    ? (alerta.mascotas.length === 1 ? [alerta.mascotas[0].id] : [...document.querySelectorAll("#mascotas-aceptar-lista input:checked")].map(e => e.value)) : [];
  try {
    if (alerta.cobertura_individual && respuesta === "me_encargo" && !seleccion.length) {
      estadoPublico(aviso,"Selecciona al menos una mascota o indica que no puedes cuidar de ninguna.","error"); return;
    }
    const { error } = alerta.cobertura_individual
      ? await bd.rpc("responder_alerta_mascotas", {p_token: token,p_respuesta: respuesta,p_mascotas: seleccion})
      : await bd.rpc("responder_alerta", {p_token: token,p_respuesta: respuesta});
    // Leer el resultado persistido; no inventar una resolución global a partir de una respuesta.
    if (!(await cargar())) return;
    confirmarRespuesta(respuesta, seleccion, error);
  } catch (e) {
    // Si se perdió la respuesta HTTP, comprobar el estado antes de permitir otro envío.
    if (await cargar()) confirmarRespuesta(respuesta, seleccion, null);
  } finally {
    respuestaEnCurso = false;
    botones.forEach(b => b.disabled = false);
    campo.disabled = false;
    if (botonActual.textContent === "Registrando…") botonActual.textContent = textoOriginal;
  }
}

document.getElementById("boton-me-encargo").addEventListener("click", (e) => responder("me_encargo", e.currentTarget));
document.getElementById("boton-no-puedo").addEventListener("click", (e) => responder("no_puedo", e.currentTarget));

function pintarRenuncia(){
  const panel=document.getElementById("renunciar-ayuda"),lista=document.getElementById("lista-renunciar-ayuda");
  const aceptadas=(alerta?.mascotas||[]).filter(m=>m.aceptada===true);
  panel.hidden=!alerta?.cobertura_individual||!Array.isArray(alerta.renunciadas)||!!alerta.terminado_en||!aceptadas.length;
  lista.replaceChildren();
  if(panel.hidden)return;
  aceptadas.forEach(m=>{
    const label=document.createElement("label"),input=document.createElement("input");
    input.type="checkbox";input.value=m.id;input.checked=aceptadas.length===1;
    label.append(input,document.createTextNode(m.nombre));lista.append(label);
  });
}
async function renunciarAyuda(){
  const boton=document.getElementById("boton-renunciar-ayuda"),panel=document.getElementById("renunciar-ayuda");
  if(respuestaEnCurso||panel.hidden||!alerta)return;
  const ids=[...document.querySelectorAll("#lista-renunciar-ayuda input:checked")].map(e=>e.value);
  if(!ids.length)return estadoPublico(aviso,"Selecciona las mascotas de las que ya no puedes encargarte.","error");
  const solas=nombresSinAlternativa(ids),varias=(alerta.mascotas||[]).filter(m=>m.sin_alternativa===true&&ids.includes(m.id)).length>1;
  if(!confirm(solas
    ?"Ahora mismo no hay ningún otro contacto disponible para "+solas+". Si continúas, "+(varias?"se quedarán":"se quedará")+" sin cuidador hasta que alguien acepte. Volveremos a preguntar a quien todavía pueda ayudar. ¿Seguro que ya no puedes encargarte?"
    :"¿Ya no puedes encargarte de las mascotas seleccionadas? Buscaremos otra persona si hay contactos disponibles. Esta acción no elimina tu autorización de la ficha."))return;
  respuestaEnCurso=true;boton.disabled=true;
  try{
    let resultado;
    try{resultado=await bd.rpc("renunciar_ayuda_v2",{p_token:token,p_mascotas:ids});}catch{}
    const verificado=await cargar();
    if(verificado&&ids.every(id=>alerta.renunciadas?.includes(id))){
      estadoPublico(aviso,"Cambio confirmado. Buscaremos otra ayuda si hay contactos disponibles.");
    }else{
      estadoPublico(aviso,resultado?.error?traducirError(resultado.error):"No hemos podido confirmar el cambio. Recarga y comprueba tus compromisos.","error");
    }
  }finally{respuestaEnCurso=false;boton.disabled=false;}
}
// Dijo que no, o renunció, y esas mascotas siguen sin ayuda: puede cambiar de idea (SQL 73)
function pintarRectificar(){
  const panel=document.getElementById("rectificar-ayuda"),lista=document.getElementById("lista-rectificar-ayuda");
  const libres=Array.isArray(alerta?.rectificables)?alerta.rectificables:[];
  panel.hidden=!libres.length||!!alerta.terminado_en;
  lista.replaceChildren();
  if(panel.hidden)return;
  libres.forEach(m=>{
    const label=document.createElement("label"),input=document.createElement("input");
    input.type="checkbox";input.value=m.id;input.checked=libres.length===1;
    label.append(input,document.createTextNode(m.nombre));lista.append(label);
  });
}
async function rectificarAyuda(){
  const boton=document.getElementById("boton-rectificar-ayuda");
  if(respuestaEnCurso||document.getElementById("rectificar-ayuda").hidden||!alerta)return;
  const ids=[...document.querySelectorAll("#lista-rectificar-ayuda input:checked")].map(e=>e.value);
  if(!ids.length)return estadoPublico(aviso,"Selecciona las mascotas que puedes cuidar.","error");
  respuestaEnCurso=true;boton.disabled=true;
  try{
    let resultado;
    try{resultado=await bd.rpc("rectificar_respuesta_v2",{p_token:token,p_mascotas:ids});}catch{}
    if(typeof resultado?.data==="string"&&/^[a-f0-9]{64}$/.test(resultado.data)&&resultado.data!==token){   // queda anotado en su última solicitud
      token=resultado.data;
      history.replaceState(null,"","?c="+token);
    }
    if(!(await cargar()))return;
    const mias=(alerta.mascotas||[]).filter(m=>m.aceptada===true).map(m=>m.id);
    if(ids.every(id=>mias.includes(id))){
      estadoPublico(aviso,"Gracias. Hemos registrado que te encargas de "+nombresAceptadas()+".");
      window.scrollTo({top:0,behavior:"auto"});
    }else estadoPublico(aviso,resultado?.error?traducirError(resultado.error):"No hemos podido confirmar el cambio. Comprueba el estado antes de repetirlo.","error");
  }finally{respuestaEnCurso=false;boton.disabled=false;}
}
document.getElementById("boton-rectificar-ayuda").addEventListener("click",rectificarAyuda);
document.getElementById("boton-renunciar-ayuda").addEventListener("click",renunciarAyuda);

// Los datos privados solo siguen en pantalla mientras el servidor los siga dando: al volver a la página, al recuperar la
// conexión y cada minuto con ella delante. Un PDF o una captura que ya se tenga no se puede retirar.
const seleccionando = () => [...document.querySelectorAll("#responder input, #renunciar-ayuda input, #rectificar-ayuda input")].some(i => i.checked !== i.defaultChecked);
const situacion = a => a && JSON.stringify([a.terminado_en, a.resuelto_en, a.respuesta, a.solicitud_sustituida, a.renunciadas,
  (a.mascotas || []).map(m => [m.id, m.aceptada]), (a.aportaciones || []).length, (a.rectificables || []).map(m => m.id)]);
let revisando = null;   // la comprobación en curso
let retirado = false;
function vaciarDatos() {
  ["lista-cuidados", "alerta-datos", "ahora-llamar"].forEach(id => document.getElementById(id).replaceChildren());
}
function retirarPrivado() {
  retirado = true; alerta = null; turnoAlerta++;
  quitarNoAutorizado();
  vaciarDatos();
  document.getElementById("alerta-antigua").hidden = true;
  mostrarErrorConsultaPublica();
}
async function revisar(volviendo) {
  const soloCarta = !alerta && privado.cartas.datos.length > 0;   // la alerta ya no se ve, pero su carta sí
  if (respuestaEnCurso || document.hidden || !token || !(alerta || soloCarta || retirado)) return;
  // Al volver se pregunta de nuevo aunque haya otra a medias; y una que se quedó colgada en segundo plano no bloquea las siguientes
  if (revisando && Date.now() - revisando.desde < 10000 && (revisando.volviendo || !volviendo)) return;
  const esta = revisando = { desde: Date.now(), volviendo: volviendo || !!revisando?.volviendo }, turno = turnoAlerta;
  try {
    if (retirado) return void await cargar();
    let data, error;
    try { ({ data, error } = await bd.rpc("ver_alerta", { p_token: token })); } catch (e) { error = e || true; }
    if (respuestaEnCurso || turno !== turnoAlerta || revisando !== esta) return;
    const exigir = esta.volviendo && navigator.onLine !== false;
    // Sin conexión y con la página delante se mantiene lo que ya se ve: puede ser lo que hace falta para cuidar.
    if (error) { if (exigir) retirarPrivado(); return; }
    if (situacion(data || null) === situacion(alerta)) {
      if (!alerta) await leerSoloCarta(exigir);
      else if (estaCuidando()) { leerPrivado(privado.recogidas); leerPrivado(privado.cartas); }
      return;
    }
    if (data && alerta && seleccionando() && !data.terminado_en && situacion({ ...data, aportaciones: [] }) === situacion({ ...alerta, aportaciones: [] })) return;   // solo hay más información: no perder lo marcado
    await cargar({ data });
  } finally { if (revisando === esta) revisando = null; }
}
document.addEventListener("visibilitychange", () => revisar(true));
window.addEventListener("pageshow", e => { if (e.persisted) revisar(true); });
window.addEventListener("online", () => revisar(true));
setInterval(() => revisar(false), 60000);

// Con la sesión abierta, un camino de vuelta
(async () => { try { document.getElementById("volver-cuenta").hidden = !(await bd.auth.getSession()).data.session; } catch { /* sin sesión */ } })();

cargar().then(ok => {   // desde «Ya no puedo encargarme» de Mi cuenta (js/encargos.js)
  const panel = document.getElementById("renunciar-ayuda");
  if (ok && location.hash === "#renunciar-ayuda" && !panel.hidden) { panel.open = true; panel.scrollIntoView({ block: "center" }); }
});
