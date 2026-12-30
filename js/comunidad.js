/*
  comunidad.js: la COMUNIDAD ALERTAPATAS (en mi-cuenta.html).
  «Hoy por ti, mañana por mí».

  1. El bloque "Comunidad AlertaPatas": quien quiera ser miembro marca sus zonas
     (casa, parque, monte…; hasta 5) con su distancia (1-20 km), cómo enterarse
     (email y/o móvil) y cuántas alertas al día como mucho.
  2. La ventana "Vamos a buscar a…": el dueño marca dónde se vio por última vez
     y decide si avisar a la comunidad de la zona (marcado por defecto). También
     sirve para cambiar ese sitio más tarde (moverBusqueda).
  3. "Buscar por aquí": mueve la búsqueda al sitio de un aviso (js/avisos.js).

  Las alertas las manda la función alertar-comunidad de Supabase, sola, al activar
  el modo búsqueda o mover su punto (ver supabase/10-comunidad-alertapatas.sql).
  Usa Leaflet (cargarLeaflet está en js/avisos.js) y los mapas de OpenStreetMap.
*/

// Clave PÚBLICA de las notificaciones (es normal que esté aquí; la privada está en Supabase)
const VAPID_PUBLICA = AP_CONFIG.vapid;
const CENTRO_ESPANA = [40.4168, -3.7038];
let MAX_ZONAS = 5;          // se cambia desde el panel de administración (tabla "ajustes")
let RADIO_MAX_KM = 20;
let RADIO_DEFECTO_KM = 5;
// Lee los límites de la Comunidad que pone la administración (si falla, se quedan los de arriba)
bd.from("ajustes").select("clave, valor").like("clave", "comunidad_%").then(({ data }) => {
  (data || []).forEach(({ clave, valor }) => {
    if (clave === "comunidad_zonas_max") MAX_ZONAS = Number(valor);
    if (clave === "comunidad_radio_max_km") RADIO_MAX_KM = Number(valor);
    if (clave === "comunidad_radio_defecto_km") RADIO_DEFECTO_KM = Number(valor);
  });
});
const NOMBRES_ZONA = ["Casa", "Parque", "Trabajo", "Monte", "Otra zona"];

let miembro = null;     // fila de comunidad_miembros de esta persona (o null)
let zonas = [];         // sus zonas: { id?, nombre, latitud, longitud, radio_km, _punto, _circulo }
let guardandoComunidad = false;
let zonaElegida = 0;    // la zona que se mueve al tocar el mapa

function nuevoMapa(lienzo, centro, zoom) {
  const mapa = L.map(lienzo, { scrollWheelZoom: false }).setView(centro, zoom);
  capaDelMapa().addTo(mapa);
  return mapa;
}

function iconoPin(texto) {
  const caja = document.createElement("div");
  caja.className = "pin-zona";
  const pin = document.createElement("span");
  pin.className = "pin-vecinos i i-solo i-ubicacion";
  caja.append(pin);
  if (texto) {
    const nombre = document.createElement("span");
    nombre.className = "pin-zona__nombre";
    nombre.textContent = texto;
    caja.append(nombre);
  }
  return L.divIcon({ html: caja, className: "", iconSize: [36, 36], iconAnchor: [18, 34] });
}

const redondear = (x) => Math.round(x * 1e5) / 1e5;

// ---------- 1. COMUNIDAD ALERTAPATAS ----------
const formComunidad = document.getElementById("form-comunidad");
const listaZonas = document.getElementById("lista-zonas");
let mapaComunidad = null;

// «Buscar dirección» (js/buscar-direccion.js), para la zona elegida. La zona no se mueve hasta confirmarlo:
// mientras, un punto con «¿Aquí?» enseña lo encontrado.
let puntoPorConfirmar = null;
const buscadorComunidad = ponerBuscadorDireccion(document.getElementById("comunidad-mapa"), {
  valeUnaZona: true,   // con el barrio basta
  listo: () => !!(mapaComunidad && zonas[zonaElegida] && !guardandoComunidad),
  alEncontrar(sitio, zoom) {
    const zona = zonas[zonaElegida];
    zona._revision = (zona._revision || 0) + 1;   // un GPS que llegue tarde ya no la mueve
    mapaComunidad.setView(sitio, zoom);
    puntoPorConfirmar?.remove();
    puntoPorConfirmar = L.marker(sitio, { interactive: false, icon: iconoPin("¿Aquí?") }).addTo(mapaComunidad);
  },
  alConfirmar([lat, lng]) { moverZona(zonas[zonaElegida], { lat, lng }); encuadrar(); },
  alLimpiar() { puntoPorConfirmar?.remove(); puntoPorConfirmar = null; },
});

let revisionComunidad = 0;
async function cargarComunidad() {
  const revision = ++revisionComunidad;
  const errorCarga = document.getElementById("comunidad-error-carga");
  const boton = document.getElementById("comunidad-reintentar");
  boton.disabled = true;
  let resultado;
  try {
    resultado = await Promise.all([
      bd.from("comunidad_miembros").select("*").maybeSingle(),
      bd.from("comunidad_zonas").select("*").order("creado_en"),
    ]);
    if (resultado.some(r => r.error) || !Array.isArray(resultado[1].data)) throw Error();
  } catch {
    if (revision !== revisionComunidad) return false;
    comunidadCargada = false;
    formComunidad.hidden = true;
    invitarComunidad.hidden = true;
    errorCarga.hidden = false;
    boton.disabled = false;
    return false;
  }
  if (revision !== revisionComunidad) return false;
  const [{ data: m }, { data: z }] = resultado;
  errorCarga.hidden = true;
  formComunidad.hidden = false;
  boton.disabled = false;
  miembro = m;
  zonas.forEach((zona) => quitarDelMapa(zona));
  buscadorComunidad.vaciar();
  zonas = (z || []).map((zona) => ({ ...zona, _confirmada: true }));
  zonaElegida = 0;
  const activo = !!(m && m.activo);
  formComunidad.activo.checked = activo;
  formComunidad.por_email.checked = m ? m.por_email : true;
  formComunidad.por_movil.checked = m ? m.por_movil : puedeRecibirNotificaciones();
  formComunidad.max_al_dia.value = String(m ? m.max_al_dia : 5);
  cambiosGuardados(formComunidad);   // recién cargado de la base de datos: sin cambios (js/app.js)
  document.getElementById("comunidad-opciones").hidden = !activo;
  document.getElementById("comunidad-estado").textContent = activo
    ? "Eres miembro de la Comunidad AlertaPatas. ¡Gracias por echar una pata!" : "";
  // Notificaciones en el móvil: solo si este navegador puede recibirlas. En iPhone solo se puede
  // con AlertaPatas añadida a la pantalla de inicio: mientras, en vez de la casilla, explicamos cómo.
  const sinNotificaciones = !puedeRecibirNotificaciones();
  formComunidad.por_movil.closest("label").hidden = sinNotificaciones;
  document.getElementById("comunidad-movil-iphone").hidden = !(sinNotificaciones && esIphone());   // esIphone: js/app.js
  document.getElementById("comunidad-movil-nota").hidden = !(sinNotificaciones && !esIphone());
  comunidadCargada = true;
  mostrarInvitacionComunidad();
  if (typeof pintarResumenAjustes === "function") pintarResumenAjustes();   // js/resumen-cuenta.js
  prepararInstalarAndroid();
  if (activo) prepararMapaComunidad();
  else abrirComunidadSiLaPide();
  return true;
}
document.getElementById("comunidad-reintentar").addEventListener("click",()=>cargarComunidad());

// Botón «Instalar AlertaPatas»: solo en Android, cuando Chrome deja instalarla con un toque
// (avisoInstalar, instalarApp y appYaInstalada están en js/app.js)
const botonInstalarComunidad = document.getElementById("comunidad-instalar");
function prepararInstalarAndroid() {
  botonInstalarComunidad.hidden = !(/android/i.test(navigator.userAgent) && avisoInstalar && !appYaInstalada());
}
document.addEventListener("app-instalable", prepararInstalarAndroid);
botonInstalarComunidad.addEventListener("click", async () => {
  if (await instalarApp()) mostrarAviso(aviso, "Solicitud de instalación aceptada. Comprueba el icono en tu dispositivo");
  prepararInstalarAndroid();
});

// ¿Puede este navegador recibir notificaciones aunque la web esté cerrada?
function puedeRecibirNotificaciones() {
  return !!VAPID_PUBLICA && "PushManager" in window && "serviceWorker" in navigator && "Notification" in window;
}

function quitarDelMapa(zona) {
  if (zona._punto) zona._punto.remove();
  if (zona._circulo) zona._circulo.remove();
  zona._punto = zona._circulo = null;
}

function ponerEnElMapa(zona, i) {
  quitarDelMapa(zona);
  if (!zona._confirmada) return;
  const sitio = [zona.latitud, zona.longitud];
  zona._circulo = L.circle(sitio, { radius: zona.radio_km * 1000,
    color: "#ff7a1a", fillColor: "#ffc069", fillOpacity: i === zonaElegida ? 0.3 : 0.12,
    weight: i === zonaElegida ? 3 : 1.5 }).addTo(mapaComunidad);
  zona._punto = L.marker(sitio, { draggable: true, autoPan: true, alt: "Ubicación de " + zona.nombre, icon: iconoPin(zona.nombre) }).addTo(mapaComunidad);
  zona._punto.on("dragstart", () => elegirZona(zonas.indexOf(zona), false));
  zona._punto.on("drag", (e) => zona._circulo.setLatLng(e.target.getLatLng()));
  zona._punto.on("dragend", (e) => moverZona(zona, e.target.getLatLng()));
}

function moverZona(zona, p) {
  if (guardandoComunidad || !zonas.includes(zona) || !Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat)>90) return;
  p = {lat:p.lat,lng:((p.lng + 180)%360 + 360)%360 - 180};
  const nueva = !zona._confirmada;
  marcarCambios(formComunidad);
  zona._confirmada = true;
  zona._revision = (zona._revision || 0) + 1;
  buscadorComunidad.limpiar();
  zona.latitud = redondear(p.lat);
  zona.longitud = redondear(p.lng);
  if (nueva) pintarZonas();
  else {
    zona._punto?.setLatLng(p);
    zona._circulo?.setLatLng(p);
  }
}

function encuadrar() {
  if (!mapaComunidad) return;
  const circulos = zonas.map((z) => z._circulo).filter(Boolean);
  if (circulos.length === 0) return;
  const limites = circulos[0].getBounds();
  circulos.slice(1).forEach((c) => limites.extend(c.getBounds()));
  mapaComunidad.fitBounds(limites, { padding: [10, 10] });
}

function pintarZonas() {
  listaZonas.replaceChildren();
  zonas.forEach((zona, i) => {
    if (mapaComunidad) ponerEnElMapa(zona, i);
    const fila = document.createElement("div");
    fila.className = "zona" + (i === zonaElegida ? " zona--elegida" : "");
    fila.addEventListener("click", (e) => { if (e.target === fila) elegirZona(i); });

    const nombre = document.createElement("input");
    nombre.type = "text";
    nombre.maxLength = 40;
    nombre.placeholder = "Nombre (ej.: Casa, Parque)";
    nombre.value = zona.nombre;
    nombre.addEventListener("focus", () => elegirZona(i, false));
    nombre.addEventListener("change", () => { zona.nombre = nombre.value.trim(); if (zona._punto) zona._punto.setIcon(iconoPin(zona.nombre)); });

    const radio = document.createElement("label");
    radio.className = "zona__radio";
    const texto = document.createElement("span");
    texto.textContent = "Avísame a menos de " + zona.radio_km + " km";
    const barra = document.createElement("input");
    barra.type = "range"; barra.min = 1; barra.max = RADIO_MAX_KM; barra.step = 1; barra.value = zona.radio_km;
    barra.addEventListener("input", () => {
      zona.radio_km = Number(barra.value);
      texto.textContent = "Avísame a menos de " + zona.radio_km + " km";
      if (zona._circulo) zona._circulo.setRadius(zona.radio_km * 1000);
    });
    barra.addEventListener("change", encuadrar);
    barra.addEventListener("focus", () => elegirZona(i, false));
    radio.append(texto, barra);

    const quitar = document.createElement("button");
    quitar.type = "button";
    quitar.className = "enlace enlace--peligro";
    quitar.textContent = "Eliminar esta zona";
    quitar.addEventListener("click", async () => {
      if (guardandoComunidad || listaZonas.inert) return;
      marcarCambios(formComunidad);
      quitarDelMapa(zona);
      zonas.splice(i, 1);
      zonaElegida = Math.max(0, Math.min(zonaElegida, zonas.length - 1));
      buscadorComunidad.limpiar();
      listaZonas.inert = true;   // las demás cambian de número: no se tocan hasta volver a pintarlas
      await plegarAlBorrar(fila);   // js/conexion.js
      listaZonas.inert = false;
      pintarZonas();
    });

    const ubicacion = document.createElement("p");
    ubicacion.className = "grupo__nota zona__ubicacion";
    ubicacion.textContent = zona._confirmada ? "Ubicación seleccionada" : "Falta elegir el lugar en el mapa.";
    fila.append(nombre, ubicacion, radio, quitar);
    listaZonas.append(fila);
  });
  document.getElementById("boton-anadir-zona").hidden = zonas.length >= MAX_ZONAS;
}

function elegirZona(i, repintar = true) {
  if (i < 0 || i === zonaElegida) return;
  zonaElegida = i;
  buscadorComunidad.limpiar();   // lo encontrado era para la otra zona
  if (repintar) pintarZonas();
  else {
    [...listaZonas.children].forEach((f, j) => f.classList.toggle("zona--elegida", j === i));
    zonas.forEach((z, j) => z._circulo && z._circulo.setStyle({ fillOpacity: j === i ? 0.3 : 0.12, weight: j === i ? 3 : 1.5 }));
  }
}

// Dibuja el mapa de zonas. Solo se puede con el apartado «Comunidad» a la vista: si está
// escondido, el mapa cree que mide 0 y sale gris. Por eso también se llama al abrir el
// apartado (elegirPestana, en js/mi-cuenta.js).
async function prepararMapaComunidad() {
  const lienzo = document.getElementById("comunidad-mapa");
  if (lienzo.offsetParent === null) return;   // escondido: ya se dibujará al abrir el apartado
  if (mapaComunidad) {
    mapaComunidad.invalidateSize();
    pintarZonas();   // las zonas pueden haberse recargado (p. ej. después de «Guardar»)
    encuadrar();
    return;
  }
  try { await cargarLeaflet(); } catch {
    document.getElementById("comunidad-estado-mapa").textContent = "No hemos podido cargar el mapa. Vuelve a abrir este apartado.";
    return;
  }
  if (mapaComunidad || lienzo.offsetParent === null) return;   // otra llamada lo ha creado mientras se cargaba el mapa
  mapaComunidad = nuevoMapa(lienzo, CENTRO_ESPANA, 5);
  document.getElementById("comunidad-estado-mapa").textContent = "Toca el mapa para elegir el lugar de la zona seleccionada.";
  mapaComunidad.on("click", (e) => { if (zonas[zonaElegida]) moverZona(zonas[zonaElegida], e.latlng); });
  if (zonas.length === 0) await anadirZona();
  else { pintarZonas(); encuadrar(); }
}

function anadirZona() {
  if (guardandoComunidad || zonas.length >= MAX_ZONAS) return;
  const usados = zonas.map(z => z.nombre);
  zonas.push({ id: crypto.randomUUID(), nombre: NOMBRES_ZONA.find(n => !usados.includes(n)) || "",
    latitud: null, longitud: null, radio_km: Math.min(RADIO_DEFECTO_KM, RADIO_MAX_KM), _confirmada: false });
  zonaElegida = zonas.length - 1;
  buscadorComunidad.vaciar();
  marcarCambios(formComunidad);
  pintarZonas();
}
async function usarMiUbicacionComunidad() {
  const zona = zonas[zonaElegida];
  if (!zona || guardandoComunidad) return;
  const revision = zona._revision || 0;
  const boton = document.getElementById("comunidad-ubicacion");
  if (boton.disabled) return;
  boton.disabled = true;
  try {
    const u = await pedirUbicacion();
    if (!zonas.includes(zona) || zonas[zonaElegida] !== zona || (zona._revision || 0) !== revision || guardandoComunidad) return;
    if (!u) throw Error();
    moverZona(zona, {lat:u.latitud,lng:u.longitud});
    encuadrar();
  } catch {
    mostrarAviso(aviso, "No hemos podido saber dónde estás. Mueve el punto en el mapa hasta tu barrio.", "error");
  } finally { boton.disabled = false; }
}

// Ventana «¿Dejar la Comunidad AlertaPatas?». Devuelve null si se queda,
// o { borrarZonas } si de verdad quiere dejarla (con la casilla «Borrar también mis zonas»)
function confirmarDejarComunidad() {
  const ventana = document.getElementById("ventana-dejar-comunidad");
  const casilla = ventana.querySelector("[name=borrar_zonas]");
  casilla.checked = false;   // por defecto las zonas se guardan
  return new Promise((resolver) => {
    ventana.returnValue = "";
    ventana.addEventListener("close", () =>
      resolver(ventana.returnValue === "dejar" ? { borrarZonas: casilla.checked } : null), { once: true });   // Esc = seguir
    ventana.showModal();
  });
}

formComunidad.activo.addEventListener("change", async () => {
  if (guardandoComunidad) return;
  const activo = formComunidad.activo.checked;
  document.getElementById("comunidad-opciones").hidden = !activo;
  if (activo) prepararMapaComunidad();
  else if (miembro && miembro.activo) {
    // Antes de darse de baja, recordamos lo que implica
    const respuesta = await confirmarDejarComunidad();
    if (!respuesta) {
      formComunidad.activo.checked = true;
      document.getElementById("comunidad-opciones").hidden = false;
      revisarCambios(formComunidad);   // sigue como estaba (js/app.js)
      return;
    }
    const error = await guardarEstadoComunidad(false, respuesta.borrarZonas ? [] : null);
    if (error) {
      formComunidad.activo.checked = true;
      document.getElementById("comunidad-opciones").hidden = false;
      return mostrarAviso(aviso, mensajeErrorComunidad(error), "error");
    }
    mostrarAviso(aviso, respuesta.borrarZonas
      ? "Has dejado la Comunidad AlertaPatas y hemos eliminado tus zonas. ¡Gracias por tu ayuda! Puedes volver cuando quieras."
      : "Has dejado la Comunidad AlertaPatas. ¡Gracias por tu ayuda! Puedes volver cuando quieras.");
    await cargarComunidad();
  }
});
document.getElementById("boton-anadir-zona").addEventListener("click", anadirZona);
document.getElementById("comunidad-ubicacion").addEventListener("click", usarMiUbicacionComunidad);

let movilRecienElegido = false;
formComunidad.por_movil.addEventListener("change", () => { movilRecienElegido = formComunidad.por_movil.checked; });
formComunidad.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (guardandoComunidad || !formComunidad.activo.checked || formComunidad.querySelector("button[type=submit]").disabled) return;
  if (zonas.length === 0) return mostrarAviso(aviso, "Añade al menos una zona.", "error");
  if (buscadorComunidad.porConfirmar()) return mostrarAviso(aviso, "Falta confirmar la dirección que has buscado: pulsa «Sí, es aquí», toca el mapa o borra la dirección.", "error");
  const pendiente = zonas.findIndex(z => !z._confirmada);
  if (pendiente !== -1) {
    elegirZona(pendiente);
    return mostrarAviso(aviso, "Elige una ubicación para cada zona antes de guardar.", "error");
  }
  if (!formComunidad.por_email.checked && !formComunidad.por_movil.checked) {
    return mostrarAviso(aviso, "Elige al menos una forma de recibir las alertas: email o móvil.", "error");
  }
  const boton = formComunidad.querySelector("button[type=submit]");
  boton.disabled = true;
  const yaEraMiembro = !!(miembro && miembro.activo);   // para no dar la bienvenida cada vez que guarda
  // Si aquí no se pueden recibir notificaciones (casilla escondida), se deja como estaba:
  // quizá las tiene activadas en otro móvil.
  let porMovil = puedeRecibirNotificaciones() ? formComunidad.por_movil.checked : !!(miembro && miembro.por_movil);
  // El permiso de este aparato solo se pide al encenderlas aquí, no al cambiar una zona (quizá las recibe en otro móvil).
  if (puedeRecibirNotificaciones() && porMovil && (movilRecienElegido || !yaEraMiembro || !miembro.por_movil) && !(await activarNotificacionesMovil())) {
    // No se han podido activar: no guardamos nada, para que el mensaje rojo no lo tape uno verde.
    // La persona lo lee, y si quiere guarda otra vez solo con el email.
    formComunidad.por_movil.checked = false;
    boton.disabled = false;
    return;
  }
  const error = await guardarMiembro({
    por_email: formComunidad.por_email.checked, por_movil: porMovil,
    max_al_dia: Number(formComunidad.max_al_dia.value),
  });
  if (error) {
    boton.disabled = false;
    return mostrarAviso(aviso, mensajeErrorComunidad(error), "error");
  }
  movilRecienElegido = false;
  mostrarAviso(aviso, yaEraMiembro ? "Cambios guardados"
    : "¡Gracias! Ya eres miembro de la Comunidad AlertaPatas. Te avisaremos si se pierde una mascota cerca de tus zonas.");
  await cargarComunidad();
  boton.disabled = false;
});

// Una única transacción. Los identificadores se conservan incluso si se pierde la respuesta.
function mensajeErrorComunidad(error) {
  return error?.message === "COMUNIDAD_CAMBIO"
    ? "Tus ajustes han cambiado en otro dispositivo. Vuelve a cargar la Comunidad antes de guardarlos."
    : "No hemos podido confirmar tus ajustes de la Comunidad. Inténtalo de nuevo.";
}
async function guardarEstadoComunidad(activo, seleccion, ajustes = {}) {
  if (!comunidadCargada || guardandoComunidad) return Error("COMUNIDAD_NO_DISPONIBLE");
  if (activo && (!seleccion?.length || seleccion.some(z => !z._confirmada))) return Error("COMUNIDAD_ZONAS_NO_VALIDAS");
  guardandoComunidad = true;
  formComunidad.inert = true;
  try {
    const datos = seleccion === null ? null : seleccion.map(z => ({
      id: z.id ||= crypto.randomUUID(), nombre: (z.nombre || "").slice(0,40),
      latitud: z.latitud, longitud: z.longitud, radio_km: z.radio_km
    }));
    const {error} = await bd.rpc("guardar_comunidad_v2", {
      p_activo: activo, p_zonas: datos, p_revision: miembro?.actualizado_en || null,
      p_por_email: ajustes.por_email ?? null, p_por_movil: ajustes.por_movil ?? null,
      p_max_al_dia: ajustes.max_al_dia ?? null,
    });
    return error || null;
  } catch (error) { return error; }
  finally { guardandoComunidad = false; formComunidad.inert = false; }
}
async function guardarMiembro(ajustes) {
  return guardarEstadoComunidad(true, zonas, ajustes);
}

// Viene de la portada ("Quiero ayudar"): abrimos la comunidad directamente
function abrirComunidadSiLaPide() {
  const pide = new URLSearchParams(location.search).has("comunidad") || localStorage.getItem("quiere_comunidad");
  localStorage.removeItem("quiere_comunidad");
  if (!pide || (miembro && miembro.activo)) return;
  formComunidad.activo.checked = true;
  abrirAjuste("ajustes-comunidad", { enfocar: false });   // js/resumen-cuenta.js
  formComunidad.activo.dispatchEvent(new Event("change"));
}

// Recuadro «Únete a la Comunidad» (en «Tu plan», cuando el plan ya está listo).
// Sale a quien no es miembro, hasta que se une o toca «Ahora no» (guardamos cuándo, en este
// dispositivo). Si después se une y deja la Comunidad, vuelve a salir: la baja (actualizado_en de su fila,
// lo pone la base de datos) es posterior a aquel «no». Así funciona aunque se dé de baja desde otro aparato.
const invitarComunidad = document.getElementById("invitar-comunidad");
const claveNoUnirme = () => "alertapatas-no-unirme-comunidad-" + usuarioId;   // usuarioId: js/mi-cuenta.js
let comunidadCargada = false;   // hasta saber si es miembro, no se enseña
function mostrarInvitacionComunidad() {
  if (!comunidadCargada) return;
  let dijoQueNo = 0;
  try { dijoQueNo = Number(localStorage.getItem(claveNoUnirme())) || 0; } catch (e) { /* sin guardar, se sigue viendo */ }
  const dejoLaComunidad = miembro && !miembro.activo ? new Date(miembro.actualizado_en).getTime() : 0;
  const ocultar = (miembro && miembro.activo) || (dijoQueNo > 0 && dijoQueNo > dejoLaComunidad);
  // Solo en «Tu plan» y cuando el plan ya está listo (planListo: js/plan.js): antes, lo primero es el plan
  invitarComunidad.hidden = !!ocultar || pestanaActual !== "plan" || !planListo;   // pestanaActual: js/mi-cuenta.js
}
document.getElementById("invitar-comunidad-si").addEventListener("click", () => {
  abrirAjuste("ajustes-comunidad", { enfocar: false });   // js/resumen-cuenta.js
  formComunidad.activo.checked = true;
  formComunidad.activo.dispatchEvent(new Event("change"));
  formComunidad.scrollIntoView({ behavior: "smooth", block: "start" });
});
document.getElementById("invitar-comunidad-no").addEventListener("click", () => {
  try { localStorage.setItem(claveNoUnirme(), String(Date.now())); } catch (e) { /* sin guardar, no pasa nada */ }
  plegarAlBorrar(invitarComunidad, { quitar: false });   // js/conexion.js
  mostrarAviso(aviso, "De acuerdo. Si un día quieres unirte, ve a Ajustes, en la barra de abajo, y enciende «Quiero ser miembro».");
});

// Pide permiso y apunta este móvil para recibir notificaciones aunque la app esté cerrada
async function activarNotificacionesMovil() {
  try {
    if (!VAPID_PUBLICA || !("PushManager" in window) || !navigator.serviceWorker) {
      mostrarAviso(aviso, esIphone()   // esIphone está en js/app.js
        ? "En iPhone, primero instala AlertaPatas en tu pantalla de inicio y ábrela desde ahí. Mientras, te avisamos por email."
        : "Este navegador no permite notificaciones. Te avisaremos por email.", "error");
      return false;
    }
    const permiso = await Notification.requestPermission();
    if (permiso !== "granted") {
      mostrarAviso(aviso, "Sin permiso para notificaciones no podemos avisarte en el móvil. Puedes activarlo en los ajustes del navegador.", "error");
      return false;
    }
    const registro = await navigator.serviceWorker.ready;
    let sub = await registro.pushManager.getSubscription();
    if (!sub) {
      sub = await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveEnBytes(VAPID_PUBLICA) });
    }
    const datos = sub.toJSON();
    const { error } = await bd.rpc("guardar_suscripcion_push", {
      p_endpoint: datos.endpoint, p_p256dh: datos.keys.p256dh, p_auth: datos.keys.auth });
    if (error) throw error;
    return true;
  } catch (e) {
    mostrarAviso(aviso, "No se han podido activar las notificaciones en este móvil. Te avisaremos por email.", "error");
    return false;
  }
}

function claveEnBytes(base64) {
  const relleno = "=".repeat((4 - (base64.length % 4)) % 4);
  const texto = atob((base64 + relleno).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(texto, (c) => c.charCodeAt(0));
}


// ---------- 2. "¿DÓNDE LE VISTE POR ÚLTIMA VEZ?" ----------
// Devuelve { latitud, longitud, avisar, mensaje } o null si se cancela.
// Si quien la pierde es un contacto que la cuidaba (contacto = { titular, telefono }), también { telefono, titularAtiende }: SQL 91.
// (Al activar se escribe también el mensaje para quien encuentre a la mascota; en «Nuevo avistamiento», no.)
const ventanaBusqueda = document.getElementById("ventana-busqueda");
const formBusqueda = document.getElementById("form-busqueda");
let mapaBusqueda = null, puntoBusqueda = null;
let sesionBusqueda = null;

function estadoMapaBusqueda(texto) {
  document.getElementById("busqueda-estado-mapa").textContent = texto;
}
function confirmarPuntoBusqueda() {
  if (!sesionBusqueda?.mapaListo || !ventanaBusqueda.open) return;
  sesionBusqueda.puntoElegido = true;
  sesionBusqueda.revisionPunto++;
  buscadorBusqueda.limpiar();
  estadoMapaBusqueda("Zona seleccionada. Puedes cambiarla antes de guardar.");
}

// Tocar el mapa o arrastrar el punto: solo vale de cerca (puntoPreciso, en js/conexion.js)
function marcarPuntoBusqueda() {
  if (!sesionBusqueda?.mapaListo || !ventanaBusqueda.open) return;
  if (puntoPreciso(mapaBusqueda, puntoBusqueda.getLatLng())) return confirmarPuntoBusqueda();
  sesionBusqueda.puntoElegido = false;
  sesionBusqueda.revisionPunto++;
  buscadorBusqueda.limpiar();
  estadoMapaBusqueda(ACERCANDO_MAPA);
  document.getElementById("busqueda-estado-mapa").scrollIntoView({ block: "nearest" });   // que no lo tape el pie
}
// «Buscar dirección» (js/buscar-direccion.js): lleva el punto a esa calle, pero hay que confirmarlo
const buscadorBusqueda = ponerBuscadorDireccion(document.getElementById("busqueda-mapa"), {
  listo: () => !!(sesionBusqueda?.mapaListo && !sesionBusqueda.guardando && ventanaBusqueda.open && !formBusqueda.sin_lugar.checked),
  alEncontrar(sitio, zoom) {
    sesionBusqueda.revisionPunto++;
    sesionBusqueda.puntoElegido = false;
    mapaBusqueda.setView(sitio, zoom);
    puntoBusqueda.setLatLng(sitio);
    estadoMapaBusqueda("");
  },
  alConfirmar: confirmarPuntoBusqueda,
});

function preguntarDondeSePerdio(m, moviendo = false, contacto = null) {
  if (sesionBusqueda || ventanaBusqueda.open) return Promise.resolve(null);
  return new Promise((resolver) => {
    const form = formBusqueda;
    const sesion = { eleccion: moviendo ? "mapa" : "", mapaListo: false, puntoElegido: false, guardando: false, revisionPunto: 0 };
    sesionBusqueda = sesion;
    const guardar = form.querySelector("button[type=submit]");
    const cancelar = document.getElementById("busqueda-cancelar");
    const ubicar = document.getElementById("busqueda-ubicacion");
    document.querySelectorAll(".busqueda-nombre").forEach((el) => (el.textContent = m.nombre));
    document.getElementById("busqueda-titulo-activar").hidden = moviendo;
    document.getElementById("busqueda-titulo-mover").hidden = !moviendo;
    cerrarInfo("busqueda-intro");
    cerrarInfo("nota-avisar-comunidad");
    // Al cambiar de sitio, el mapa ya está abierto
    document.getElementById("busqueda-en-mapa").hidden = document.getElementById("busqueda-no-lo-se").hidden = moviendo;
    document.getElementById("busqueda-lugar-error").hidden = true;
    document.getElementById("busqueda-mensaje").hidden = moviendo;
    document.getElementById("busqueda-mas").open = false;
    form.mensaje.value = "";
    guardar.textContent = moviendo ? "Guardar el nuevo sitio" : "Empezar la búsqueda";
    const cajaContacto = document.getElementById("busqueda-contacto"), sinTelefono = document.getElementById("busqueda-sin-telefono");
    const errorTelefono = document.getElementById("busqueda-contacto-error");
    cajaContacto.hidden = cajaContacto.disabled = sinTelefono.hidden = !contacto;
    errorTelefono.hidden = true;
    sinTelefono.disabled = false;
    document.getElementById("busqueda-intro").textContent = contacto
      ? "Avisaremos ahora mismo a " + contacto.titular + " y a sus demás contactos de confianza. Tú llevarás la búsqueda."
      : "Quien escanee su placa verá que se está buscando, y tus contactos de confianza también.";
    if (contacto) {
      document.getElementById("busqueda-intro").hidden = false;
      document.getElementById("busqueda-contacto-porque").textContent = contacto.titular + " puede no estar en condiciones de contestar, y tú cuidas de " + m.nombre + ".";
      document.getElementById("busqueda-titular-atiende").textContent = contacto.titular + " sí puede atender llamadas: mostrar también su teléfono";
      form.telefono_contacto.value = contacto.telefono || "";
      form.titular_atiende.checked = false;
      guardar.textContent = "Empezar y mostrar mi teléfono";
    }
    guardar.disabled = false;
    cancelar.disabled = false;
    ubicar.disabled = true;
    form.avisar_comunidad.checked = m.avisar_comunidad !== false;
    form.sin_lugar.checked = false;
    form.unirme.checked = false;
    mostrarSinLugar(false, moviendo);
    buscadorBusqueda.vaciar();
    estadoMapaBusqueda("Cargando mapa…");

    // Registrar salida y submit ANTES de cargar el mapa: cancelar nunca depende de la red.
    const terminar = (resultado) => {
      if (sesionBusqueda !== sesion) return;
      sesionBusqueda = null;
      form.onsubmit = null;
      ventanaBusqueda.onclose = null;
      ventanaBusqueda.oncancel = null;
      cancelar.onclick = null;
      if (ventanaBusqueda.open) ventanaBusqueda.close();
      resolver(resultado);
    };
    ventanaBusqueda.onclose = () => terminar(null);
    ventanaBusqueda.oncancel = (e) => { if (sesion.guardando) e.preventDefault(); };
    cancelar.onclick = () => { if (!sesion.guardando) terminar(null); };
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (sesion.guardando || sesionBusqueda !== sesion) return;
      const sinLugar = !moviendo && form.sin_lugar.checked;
      if (!sinLugar && !sesion.eleccion) {
        const error = document.getElementById("busqueda-lugar-error");
        mostrarAviso(error, FALTA_LUGAR, "error");   // js/buscar-direccion.js
        error.scrollIntoView({ block: "center" });
        return;
      }
      if (!sinLugar && (!sesion.mapaListo || !sesion.puntoElegido)) {
        estadoMapaBusqueda(sesion.mapaListo
          ? "Marca el lugar en el mapa o pulsa «Estoy ahí ahora» antes de guardar."
          : "El mapa no está disponible todavía. " + (moviendo ? "Cancela y vuelve a intentarlo." : "Puedes elegir «No lo sé»."));
        // El botón está siempre a la vista: llevar hasta el mensaje a quien lo pulse sin haber bajado
        document.getElementById("busqueda-estado-mapa").scrollIntoView({ block: "center" });
        return;
      }
      const mostrar = contacto && e.submitter !== sinTelefono;
      const telefono = mostrar ? form.telefono_contacto.value.trim() : null;
      if (mostrar && !telefonoParaWhatsApp(telefono)) {   // js/conexion.js
        mostrarAviso(errorTelefono, telefono ? AVISO_TELEFONO : "Escribe tu teléfono o pulsa «Empezar sin mostrarlo».", "error");
        return form.telefono_contacto.focus();
      }
      const p = sinLugar ? null : puntoBusqueda.getLatLng();
      const resultado = {
        latitud: p ? redondear(p.lat) : null,
        longitud: p ? redondear(p.lng) : null,
        avisar: form.avisar_comunidad.checked && !sinLugar,
        mensaje: moviendo ? undefined : form.mensaje.value.trim() || null,
        ...(contacto ? { telefono, titularAtiende: form.titular_atiende.checked } : {}),
      };
      sesion.guardando = true;
      guardar.disabled = sinTelefono.disabled = true;
      cancelar.disabled = true;
      ubicar.disabled = true;
      try {
        if (form.unirme.checked && p && !(miembro && miembro.activo)) {
          if (zonas.length === 0) zonas.push({ nombre: "Mi zona", latitud: resultado.latitud, longitud: resultado.longitud, radio_km: Math.min(RADIO_DEFECTO_KM, RADIO_MAX_KM), _confirmada: true });
          const error = await guardarMiembro({ por_email: true });
          if (error) resultado.falloComunidad = true;
          // Si no se confirma, conservar el borrador para reintentar.
          if (!error) cargarComunidad().catch(() => {});
        }
      } catch {
        resultado.falloComunidad = true;
      }
      terminar(resultado);
    };
    ventanaBusqueda.showModal();

    // Un centro sugerido (tu zona o España) nunca equivale a una ubicación confirmada.
    (async () => {
      try {
        await cargarLeaflet();
        if (sesionBusqueda !== sesion || !ventanaBusqueda.open) return;
        if (!window.L) throw new Error("Mapa no disponible");
        const primera = zonas.find(z => z._confirmada);
        const conocido = m.busqueda_latitud != null && m.busqueda_longitud != null;
        const sitio = conocido ? [m.busqueda_latitud, m.busqueda_longitud] : primera ? [primera.latitud, primera.longitud] : CENTRO_ESPANA;
        const zoom = conocido || primera ? 15 : 5;
        if (!mapaBusqueda) {
          mapaBusqueda = nuevoMapa(document.getElementById("busqueda-mapa"), sitio, zoom);
          puntoBusqueda = L.marker(sitio, { draggable: true, autoPan: true, icon: iconoPin() }).addTo(mapaBusqueda);
          mapaBusqueda.on("click", (e) => { puntoBusqueda.setLatLng(e.latlng); marcarPuntoBusqueda(); });
          puntoBusqueda.on("dragend", marcarPuntoBusqueda);
        } else {
          mapaBusqueda.setView(sitio, zoom);
          puntoBusqueda.setLatLng(sitio);
        }
        sesion.mapaListo = true;
        if (!sesion.guardando) ubicar.disabled = false;
        estadoMapaBusqueda("Elige el lugar aproximado en el mapa. No se usará tu ubicación sin que pulses el botón.");
        setTimeout(() => { if (sesionBusqueda === sesion) mapaBusqueda.invalidateSize(); }, 50);
      } catch {
        if (sesionBusqueda !== sesion) return;
        sesion.eleccion ||= "mapa";   // que se lea el mensaje
        pintarEleccionLugar("busqueda", sesion.eleccion);
        estadoMapaBusqueda(moviendo ? "No hemos podido cargar el mapa. Cancela y vuelve a intentarlo." : "No hemos podido cargar el mapa. Puedes continuar eligiendo «No lo sé».");
      }
    })();
  });
}

// «No lo sé»: se esconde el mapa, no se puede avisar a la Comunidad
// (no sabemos a quién) y una nota lo explica y anima a marcar al menos un sitio aproximado.
function mostrarSinLugar(sinLugar, moviendo = false) {
  pintarEleccionLugar("busqueda", sinLugar ? "no" : sesionBusqueda?.eleccion || "");   // js/buscar-direccion.js
  document.getElementById("nota-sin-lugar").hidden = !sinLugar;
  formBusqueda.avisar_comunidad.closest("label").hidden = sinLugar;
  if (sinLugar) cerrarInfo("nota-avisar-comunidad");
  const puedeUnirse = !sinLugar && !(miembro && miembro.activo);
  document.getElementById("busqueda-unirme").hidden = !puedeUnirse;
  // Lo opcional va plegado, para que lo urgente quepa en la pantalla
  document.getElementById("busqueda-mas").hidden = moviendo && !puedeUnirse;
  document.getElementById("busqueda-mas-titulo").textContent = moviendo ? "Unirme a la Comunidad (opcional)"
    : puedeUnirse ? "Mensaje y Comunidad (opcional)" : "Añadir un mensaje (opcional)";
  if (!sinLugar && mapaBusqueda) setTimeout(() => mapaBusqueda.invalidateSize(), 50);
}
function elegirLugarBusqueda(cual) {
  const sesion = sesionBusqueda;
  if (!sesion || sesion.guardando) return;
  const moviendo = document.getElementById("busqueda-no-lo-se").hidden;
  sesion.eleccion = cual;
  sesion.revisionPunto++;
  formBusqueda.sin_lugar.checked = cual === "no";
  document.getElementById("busqueda-lugar-error").hidden = true;
  mostrarSinLugar(cual === "no", moviendo);
  if (cual === "no" || !sesion.mapaListo) return;
  mapaBusqueda.invalidateSize();   // estaba escondido: medir el hueco antes de moverlo
  if (cual === "aqui") return ponerEnMiUbicacion();
  if (!sesion.puntoElegido) estadoMapaBusqueda("");
}
document.getElementById("busqueda-en-mapa").addEventListener("click", () => elegirLugarBusqueda("mapa"));
document.getElementById("busqueda-no-lo-se").addEventListener("click", () => elegirLugarBusqueda("no"));

async function ponerEnMiUbicacion() {
  const sesion = sesionBusqueda;
  if (!sesion?.mapaListo || sesion.guardando) return;
  const revision = sesion.revisionPunto;
  const boton = document.getElementById("busqueda-ubicacion");
  boton.disabled = true;
  estadoMapaBusqueda("Buscando dónde estás…");
  try {
    const u = await pedirUbicacion();
    if (sesionBusqueda !== sesion || sesion.guardando || formBusqueda.sin_lugar.checked || sesion.revisionPunto !== revision) return;
    if (!u) {
      estadoMapaBusqueda("No hemos podido saber dónde estás. Marca el punto en el mapa.");
      return;
    }
    const sitio = [u.latitud, u.longitud];
    mapaBusqueda.setView(sitio, 16);
    puntoBusqueda.setLatLng(sitio);
    confirmarPuntoBusqueda();
  } catch {
    if (sesionBusqueda === sesion && sesion.revisionPunto === revision) estadoMapaBusqueda("No hemos podido saber dónde estás. Marca el punto en el mapa.");
  } finally {
    if (sesionBusqueda === sesion && !sesion.guardando) boton.disabled = false;
  }
}
document.getElementById("busqueda-ubicacion").addEventListener("click", () => elegirLugarBusqueda("aqui"));

// Cambia el sitio donde se vio por última vez (al momento: se avisa a los miembros de la nueva zona)
async function moverBusqueda(m) {
  const donde = await preguntarDondeSePerdio(m, true);
  if (!donde) return;
  await guardarNuevoSitio(m, donde.latitud, donde.longitud, donde.avisar, donde.falloComunidad);
}

// avisar: true o false si se acaba de elegir. Sin él, se conserva lo que ya hubiera guardado
// en la cuenta (también si lo cambió otro propietario): mover la zona nunca activa la difusión.
async function guardarNuevoSitio(m, latitud, longitud, avisar, falloComunidad = false) {
  const cambios = { busqueda_latitud: latitud, busqueda_longitud: longitud };
  if (typeof avisar === "boolean") cambios.avisar_comunidad = avisar;
  const { data, error } = m.llevoBusqueda ? await cambiarBusquedaContacto(m, { latitud, longitud, ...(typeof avisar === "boolean" ? { avisar } : {}) })   // js/confianza.js
    : await bd.from("mascotas").update(cambios).eq("id", m.id).select("avisar_comunidad").maybeSingle();
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  if (!data) return mostrarAviso(aviso, "No hemos podido confirmar el cambio. Recarga para consultar la zona de búsqueda.", "error");
  avisar = data.avisar_comunidad;
  if (m.llevoBusqueda) await cargarCuidadas(); else await cargarMascotas();   // js/confianza.js y js/mi-cuenta.js
  const revision = m.llevoBusqueda ? busquedasContacto.get(m.id)?.comunidad : solicitudes.get(m.id);
  mostrarAviso(aviso, "Hecho. Buscamos a " + m.nombre + " por la nueva zona" +
    (!avisar || revision === "rechazada" ? "." : revision === "pendiente" ? ". " + COMUNIDAD_PENDIENTE : ". Avisamos a la Comunidad de esa zona.") +
    (falloComunidad ? " No hemos podido confirmar tu alta en la Comunidad." : ""));
}

// ---------- 3. "BUSCAR POR AQUÍ" (desde un aviso con ubicación, js/avisos.js) ----------
// Conserva lo elegido sobre la Comunidad. Si no se la está avisando, hacerlo es un botón aparte.
async function buscarPorAqui(mascota, latitud, longitud) {
  const ventana = document.getElementById("ventana-buscar-aqui");
  if (ventana.open) return;
  const avisando = mascota.avisar_comunidad !== false;
  document.getElementById("buscar-aqui-nombre").textContent = mascota.nombre;
  document.getElementById("buscar-aqui-nota").textContent = avisando
    ? "Cambiaremos la zona de búsqueda y avisaremos a la Comunidad que esté cerca."
    : "Cambiaremos la zona de búsqueda. No avisaremos a la Comunidad, como elegiste.";
  document.getElementById("buscar-aqui-avisar").hidden = avisando || !!mascota.difusion_bloqueada_en;
  ventana.returnValue = "";
  const respuesta = await new Promise((resolver) => {
    ventana.addEventListener("close", () => resolver(ventana.returnValue), { once: true });   // Esc = cancelar
    ventana.showModal();
  });
  if (respuesta !== "mover" && respuesta !== "avisar") return;
  await guardarNuevoSitio(mascota, redondear(latitud), redondear(longitud), respuesta === "avisar" ? true : undefined);
}
