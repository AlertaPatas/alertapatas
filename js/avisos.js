/*
  avisos.js: la lista de "Alertas" en mi-cuenta.html
    · Alguien ha encontrado a tu mascota (desde su placa)
    · Alguien ha escaneado su placa mientras estaba en modo perdida
    · Le ha pasado algo a una persona de la que eres "de confianza" (desde su tarjeta)
    · Un contacto de confianza ya no puede cuidar de una mascota tuya (SQL 11)
  (usa "bd", "usuarioId", "aviso" y "crear", de conexion.js, mi-cuenta.js y confianza.js)
*/
let avisos = [];
let revisionAvisos = 0, limiteAvisos = 30, cargandoAvisos = false;

// Si el aviso es de una mascota de otra persona (eres de confianza), se dice de quién es
const deQuien = (a) => a.propietario_id === usuarioId || !a.propietarios ? "" : " (de " + a.propietarios.nombre + ")";
// Icono de línea de cada tipo de alerta (estilos.css, «ICONOS DE LÍNEA»)
const ICONO_AVISO = { encontrada: "ubicacion", escaneo: "ojo", accidente: "ambulancia", confianza_baja: "personas", casa: "casa", perdida: "sirena",
  en_casa: "casa", busqueda_quitada: "sirena", objeto_encontrado: "llave", traspaso_mascota: "personas" };
const esEmergenciaAbierta = (a) => a.tipo === "accidente" && !a.terminado_en;
const puedeApartarAviso = (a) => !esEmergenciaAbierta(a);
const TEXTO_AVISO = {
  traspaso_mascota: a => a.propietario_id === usuarioId
    ? "Ahora gestionas la ficha de " + (a.mascotas?.nombre || "tu mascota")
    : "Ha cambiado la persona que gestiona la ficha de " + (a.mascotas?.nombre || "la mascota"),
  objeto_encontrado: () => "Han encontrado un objeto tuyo",
  encontrada: (a) => "Han visto o encontrado a " + (a.mascotas ? a.mascotas.nombre : "tu mascota") + deQuien(a),
  escaneo: (a) => "Han escaneado la placa de " + (a.mascotas ? a.mascotas.nombre : "tu mascota") + deQuien(a),
  accidente: (a) => a.terminado_en && !a.es_prueba ? "Aviso de emergencia cerrado" : a.es_prueba   // «Probar tu plan» (SQL 30)
    ? (a.propietario_id === usuarioId ? "Has probado tu plan de emergencia"
      : "Prueba: " + (a.propietarios ? a.propietarios.nombre : "Alguien") + " ha probado su plan de emergencia. No ha pasado nada")
    : a.propietario_id === usuarioId
    ? "Alguien ha usado tu tarjeta de emergencia: estamos avisando a tus contactos de confianza"
    : (a.propietarios ? a.propietarios.nombre : "Alguien") + " necesita tu ayuda con sus mascotas",
  perdida: (a) => (a.creado_por === usuarioId
    ? "Has activado el modo búsqueda de " + (a.mascotas ? a.mascotas.nombre : "tu mascota")
    : (a.mascotas ? a.mascotas.nombre : "Una mascota") + " se ha perdido" + deQuien(a)),
  // Fin del modo búsqueda (SQL 33)
  en_casa: (a) => (a.creado_por === usuarioId
    ? (a.mascotas ? a.mascotas.nombre : "Tu mascota") + " ya está en casa"
    : "¡" + (a.mascotas ? a.mascotas.nombre : "La mascota") + " ya está en casa!" + deQuien(a)),
  busqueda_quitada: (a) => (a.creado_por === usuarioId
    ? "Has desactivado el modo búsqueda de " + (a.mascotas ? a.mascotas.nombre : "tu mascota")
    : "Ya no se busca a " + (a.mascotas ? a.mascotas.nombre : "la mascota") + deQuien(a)),
  casa: (a) => a.propietario_id === usuarioId
    ? "Alguien ha avisado con tu cartel de emergencia: puede pasar algo en casa"
    : "Puede pasar algo en casa de " + (a.propietarios ? a.propietarios.nombre : "alguien que confía en ti"),
  // En "mensaje" va el nombre del contacto de confianza. Si cuidaba de varias mascotas
  // hay un solo aviso, sin mascota, y sus nombres van en "lugar" (SQL 67)
  confianza_baja: (a) => (a.mensaje || "Un contacto de confianza") + " ya no puede cuidar de " +
    (a.mascotas ? a.mascotas.nombre : a.lugar || "tus mascotas") + ". Elige a otra persona",
};

async function cargarAvisos() {
  const revision = ++revisionAvisos;
  const mas = document.getElementById("avisos-mas"), reintentar = document.getElementById("avisos-reintentar");
  cargandoAvisos = true; mas.disabled = true; reintentar.disabled = true;
  try {
    const campos = "*, mascotas(nombre, especie, fotos), propietarios(nombre), avisos_personales(leido, oculto), aportaciones_emergencia_v2(creado_en,mensaje,lugar,telefono,latitud,longitud)";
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
    avisos = [...porId.values()].map(a=>{
      const mio=(a.avisos_personales||[])[0]||{};
      a.leido=!!mio.leido||(a.propietario_id===usuarioId&&!!a.leido);
      a.oculto=puedeApartarAviso(a)&&(!!mio.oculto||(a.propietario_id===usuarioId&&!!a.oculto));
      return a;
    }).filter(a=>!a.oculto);
    // Las emergencias abiertas visibles encabezan la bandeja, aunque sean anteriores.
    avisos.sort((a,b)=>Number(esEmergenciaAbierta(b))-Number(esEmergenciaAbierta(a)) || (new Date(b.creado_en)-new Date(a.creado_en)));
    document.getElementById("avisos-limite-abiertas").hidden = (abiertas.data||[]).length < 100;
    document.getElementById("avisos-error-carga").hidden = reintentar.hidden = true;
    mas.hidden = (data||[]).length < limiteAvisos;
    pintarAvisos();
  } catch {
    if (revision !== revisionAvisos) return;
    document.getElementById("avisos-error-carga").hidden = reintentar.hidden = false;
    document.getElementById("sin-avisos").hidden = true;
  } finally { if (revision===revisionAvisos) { cargandoAvisos=false; mas.disabled=false; reintentar.disabled=false; } }
}
document.getElementById("avisos-mas").addEventListener("click",()=>{
  if (cargandoAvisos) return;
  limiteAvisos+=30; cargarAvisos();
});
document.getElementById("avisos-reintentar").addEventListener("click",()=>cargarAvisos());

// Guarda el estado personal (leído u oculto) de un aviso de una mascota que te confían
function guardarEstadoPersonal(a, cambios) {
  return bd.from("avisos_personales")
    .upsert({ aviso_id: a.id, usuario_id: usuarioId, ...cambios }, { onConflict: "aviso_id,usuario_id" });
}

function pintarAvisos() {
  const lista = document.getElementById("lista-avisos");
  document.getElementById("sin-avisos").hidden = avisos.length > 0 || !document.getElementById("avisos-mas").hidden;
  lista.innerHTML = "";
  document.getElementById("boton-borrar-avisos").hidden = !avisos.some(puedeApartarAviso);

  const abiertas = document.getElementById("lista-avisos-abiertos");
  abiertas.replaceChildren();
  document.getElementById("avisos-abiertos").hidden = !avisos.some(esEmergenciaAbierta);
  document.getElementById("avisos-historial-titulo").hidden = !avisos.some(puedeApartarAviso);
  avisos.forEach(a => (esEmergenciaAbierta(a) ? abiertas : lista).append(tarjetaDeAviso(a)));
  pintarBusquedasEnAlertas();

  // Número rojo en «Alertas» de la barra de abajo (js/mi-cuenta.js).
  // Si se llega desde el enlace de un email, la página se abre directamente en «Alertas».
  actualizarContadorAlertas();
}

function pintarBusquedasEnAlertas() {
  const panel = document.getElementById("avisos-busquedas");
  const lista = document.getElementById("avisos-busquedas-lista");
  if (!panel || !lista) return;
  const enBusqueda = mascotas.filter(m=>m.modo_perdida);
  panel.hidden = !enBusqueda.length;
  lista.replaceChildren(...enBusqueda.map(m=>{
    const li = crear("li","",m.nombre);
    return li;
  }));
}

// La tarjeta de un aviso (se usa en la lista de avisos y en la ficha de una mascota que cuidas)
function tarjetaDeAviso(a) {
  const tarjeta = crear("article", "aviso-item" + (a.leido ? "" : " aviso-item--nuevo") +
    (esEmergenciaAbierta(a) && !a.es_prueba ? " aviso-item--urgente" : ""));
  tarjeta.dataset.avisoId = a.id;
  // Cabecera: título, estado de lectura y acción de apartar.
  const cabecera = crear("div", "aviso-item__cabecera");
  cabecera.append(crear("h3", "i i-" + (ICONO_AVISO[a.tipo] || "campana"), TEXTO_AVISO[a.tipo] ? TEXTO_AVISO[a.tipo](a) : "Alerta"));
  // Quitar un aviso de la bandeja nunca borra el registro compartido.
  const derecha = crear("div", "aviso-item__iconos");
  if (!a.leido) {
    const nuevo = crear("button", "etiqueta-nuevo", "Sin leer");
    nuevo.type = "button";
    nuevo.title = "Marcar como leído";
    nuevo.setAttribute("aria-label", "Marcar como leído");
    derecha.append(nuevo);
    // Al tocar el aviso (o cualquier botón suyo) deja de ser nuevo
    tarjeta.addEventListener("click", () => marcarLeido(a, tarjeta));
  }
  if (puedeApartarAviso(a)) {
    const borrar = botonIcono("archivo", "Apartar de mi bandeja");
    borrar.addEventListener("click", async (e) => {
      e.stopPropagation();
      borrar.disabled = true;
      try {
        const { error } = await guardarEstadoPersonal(a, { oculto: true });
        if (error) throw error;
        await cargarAvisos();
      } catch { mostrarAviso(aviso, "No hemos podido confirmar que se haya apartado el aviso. Reintenta o recarga.", "error"); }
      finally { borrar.disabled = false; }
    });
    derecha.append(borrar);
  }
  cabecera.append(derecha);
  tarjeta.append(cabecera);
  if (esEmergenciaAbierta(a)) tarjeta.append(crear("p","aviso-item__estado", a.es_prueba ? "Prueba abierta" : "Emergencia abierta"));
  tarjeta.append(crear("p", "aviso-item__fecha", new Date(a.creado_en).toLocaleString("es-ES",
    { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })));

  if (a.mensaje && a.tipo !== "confianza_baja") tarjeta.append(crear("p", "aviso-item__mensaje",
    a.tipo === "traspaso_mascota" ? a.mensaje : "«" + a.mensaje + "»"));
  if (a.lugar && a.tipo !== "confianza_baja") tarjeta.append(crear("p", "i i-ubicacion", a.lugar));

  if (a.tipo === "objeto_encontrado") {
    tarjeta.append(crear("p", "objeto-aviso-nota", "Objeto perdido · No se ha activado el plan de emergencia."));
  }
  if (["encontrada","objeto_encontrado"].includes(a.tipo) && (a.telefono || a.email_contacto)) tarjeta.append(crear("p","grupo__nota","Comprueba la información antes de quedar. Nunca pagues por adelantado para recuperar tu mascota o un objeto."));
  const acciones = crear("div", "persona__acciones");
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
    const llamar = crear("a", "boton boton--pequeno i i-telefono", "Llamar al " + a.telefono);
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
  const mascotaSinPersona = (a.tipo === "confianza_baja" || a.tipo === "traspaso_mascota") &&
    a.propietario_id === usuarioId && mascotas.find((m) => m.id === a.mascota_id);
  if (mascotaSinPersona) {
    const elegir = crear("button", "boton boton--pequeno i i-personas", a.tipo === "traspaso_mascota" ? "Revisar ficha y contactos" : "Elegir a otra persona");
    elegir.type = "button";
    elegir.addEventListener("click", () => abrirFicha(mascotaSinPersona));
    acciones.append(elegir);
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
  if (acciones.children.length) tarjeta.append(acciones);
  if (cajaMapa) tarjeta.append(cajaMapa);
  if (a.propietario_id===usuarioId) {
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

// Quita la etiqueta NUEVO sin recargar la lista (así no se cierra el mapa si lo acabas de abrir)
async function marcarLeido(a, tarjeta) {
  if (a.leido || a.guardandoLeido) return;
  a.guardandoLeido = true;
  try {
    const { error } = await guardarEstadoPersonal(a, { leido: true });
    if (error) throw error;
  } catch { return mostrarAviso(aviso, "No hemos podido marcar el aviso como leído. Reintenta.", "error"); }
  finally { a.guardandoLeido = false; }
  a.leido = true;
  tarjeta.classList.remove("aviso-item--nuevo");
  const etiqueta = tarjeta.querySelector(".etiqueta-nuevo");
  if (etiqueta) etiqueta.remove();
  actualizarContadorAlertas();   // js/mi-cuenta.js

}

// Botón pequeño con solo un icono (el texto sale al pasar el ratón y lo leen los lectores de pantalla)
function botonIcono(icono, texto, clase = "") {
  const boton = crear("button", "icono i i-solo i-" + icono + " " + clase, "");
  boton.type = "button";
  boton.title = texto;
  boton.setAttribute("aria-label", texto);
  return boton;
}

// Apartar solo los avisos visibles que no son emergencias abiertas.
document.getElementById("boton-borrar-avisos").addEventListener("click", async () => {
  const boton = document.getElementById("boton-borrar-avisos");
  if (boton.disabled) return;
  const apartables = avisos.filter(puedeApartarAviso);
  if (!apartables.length) return;
  if (!confirm("¿Apartar " + apartables.length + " avisos de tu bandeja? Se conserva el historial y las emergencias abiertas.")) return;
  boton.disabled = true;
  try {
  const { error } = await bd.from("avisos_personales").upsert(
    apartables.map((a) => ({ aviso_id: a.id, usuario_id: usuarioId, oculto: true })),
    { onConflict: "aviso_id,usuario_id" });
  if (error) throw error;
  mostrarAviso(aviso, "Avisos apartados de tu bandeja.");
  await cargarAvisos();
  } catch { mostrarAviso(aviso, "No hemos podido confirmar que se hayan apartado los avisos. Reintenta o recarga.", "error"); }
  finally { boton.disabled = false; }
});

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
  const { data } = await bd.storage.from("fotos-mascotas").createSignedUrl(perfil.ruta, 3600);
  return data ? data.signedUrl : null;
}

// La lista incluye también las fichas que compartimos, no las que nos han confiado.
function mascotaPropiaParaBuscar(a) {
  return typeof mascotas !== "undefined" ? mascotas.find(m => m.id === a.mascota_id && m.modo_perdida) || null : null;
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
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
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

async function avisoNuevo(cambio) {
  if (avisosConocidos.has(cambio.new.id)) return;     // ya lo teníamos
  avisosConocidos.add(cambio.new.id);
  if (typeof cargarEncargos === "function") cargarEncargos();   // js/encargos.js
  await cargarAvisos();                               // trae el aviso con el nombre de la mascota
  const a = avisos.find((x) => x.id === cambio.new.id) || cambio.new;
  const texto = TEXTO_AVISO[a.tipo] ? TEXTO_AVISO[a.tipo](a) : "Tienes una alerta nueva";

  // 1. Mensaje destacado arriba y la tarjeta del aviso parpadea
  mostrarAviso(aviso, "Alerta nueva: " + texto);   // "aviso" está en mi-cuenta.js
  const tarjeta = [...document.querySelectorAll("#lista-avisos .aviso-item, #lista-avisos-abiertos .aviso-item")].find(el=>el.dataset.avisoId===a.id);
  if (tarjeta) tarjeta.classList.add("aviso-item--recien");

  // 2. Un "ding"
  sonarDing();

  // 3. Si la pestaña no está a la vista: (1) en el título y notificación del sistema
  if (document.visibilityState !== "visible") {
    avisosSinVer++;
    document.title = "(" + avisosSinVer + ") " + tituloOriginal;
    if ("Notification" in window && Notification.permission === "granted") {
      const registro = await navigator.serviceWorker?.getRegistration();
      const opciones = { body: a.mensaje || "Entra para ver los detalles", icon: "/iconos/icono-192.png?v=5",
        tag: "aviso-" + a.id, data: { url: "/mi-cuenta.html" } };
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
//   · iPhone sin añadir a la pantalla de inicio → los 3 pasos para hacerlo.
//   · Ya activadas, permiso denegado, ordenador sin notificaciones o «Ahora no» → nada.
const NO_PREGUNTAR = "alertapatas-notificaciones-ahora-no";
async function prepararBarraNotificaciones() {
  const barra = document.getElementById("barra-notificaciones");
  const iphone = document.getElementById("notificaciones-iphone");
  const boton = document.getElementById("boton-notificaciones");
  let mostrar = "nada";
  try {
    if (localStorage.getItem(NO_PREGUNTAR)) mostrar = "nada";
    else if (puedeRecibirNotificaciones()) {
      if (Notification.permission !== "denied") {
        const registro = await navigator.serviceWorker.getRegistration();
        const sub = registro && (await registro.pushManager.getSubscription());
        if (!sub || Notification.permission !== "granted") mostrar = "boton";
      }
    } else if (esIphone() && !appYaInstalada()) mostrar = "iphone";   // js/app.js
  } catch (e) { mostrar = "nada"; }

  barra.hidden = mostrar === "nada";
  iphone.hidden = mostrar !== "iphone";
  document.getElementById("notificaciones-pregunta").hidden = mostrar !== "boton";
  boton.hidden = mostrar !== "boton";

  boton.onclick = async () => {
    boton.disabled = true;
    const ok = await activarNotificacionesMovil();
    boton.disabled = false;
    if (!ok) return;   // activarNotificacionesMovil ya ha explicado qué ha pasado
    barra.hidden = true;
    mostrarAviso(aviso, "¡Hecho! Te llegarán las alertas a este dispositivo, aunque AlertaPatas esté cerrada.");
    prepararInterruptorNotificaciones();
  };
  document.getElementById("notificaciones-ahora-no").onclick = () => {
    try { localStorage.setItem(NO_PREGUNTAR, "1"); } catch (e) { /* sin guardar, no pasa nada */ }
    barra.hidden = true;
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
// para activarlas o quitarlas cuando se quiera, también después de tocar «Ahora no».
const interruptorNotificaciones = document.getElementById("notificaciones-aqui");
async function suscripcionDeEsteDispositivo() {
  const registro = await navigator.serviceWorker.getRegistration();
  return registro ? registro.pushManager.getSubscription() : null;
}
async function prepararInterruptorNotificaciones() {
  const bloque = document.getElementById("bloque-notificaciones");
  bloque.hidden = !puedeRecibirNotificaciones();   // js/comunidad.js
  if (bloque.hidden) return;
  try {
    interruptorNotificaciones.checked = Notification.permission === "granted" && !!(await suscripcionDeEsteDispositivo());
  } catch (e) { interruptorNotificaciones.checked = false; }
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
  prepararBarraNotificaciones();
});
