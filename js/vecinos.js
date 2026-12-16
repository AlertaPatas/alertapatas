/*
  vecinos.js: la RED DE VECINOS de AlertaPatas (en mi-cuenta.html).

  1. El bloque "🤝 Red de vecinos": quien quiera ayudar marca su zona en el mapa,
     elige hasta qué distancia (1-20 km) y cómo enterarse (email y/o móvil).
  2. La ventana "Activar modo búsqueda": el dueño marca dónde se perdió su mascota
     y decide si avisar a los vecinos de la zona (marcado por defecto).

  Las alertas las manda la función alertar-vecinos de Supabase, sola, al activar
  el modo búsqueda (ver supabase/10-red-de-vecinos.sql).
  Usa Leaflet (cargarLeaflet está en js/avisos.js) y los mapas de OpenStreetMap.
*/

// Clave PÚBLICA de las notificaciones (es normal que esté aquí; la privada está en Supabase)
const VAPID_PUBLICA = "";   // PENDIENTE: la pega Jon (la misma que el secreto VAPID_PUBLIC_KEY)
const CENTRO_ESPANA = [40.4168, -3.7038];

let zonaVecino = null;   // la fila de vecinos_alertas de esta persona (o null)

function nuevoMapa(lienzo, centro, zoom) {
  const mapa = L.map(lienzo, { scrollWheelZoom: false }).setView(centro, zoom);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  return mapa;
}

// Un punto que se puede arrastrar o mover tocando el mapa
function puntoMovible(mapa, sitio, alMover) {
  const punto = L.marker(sitio, {
    draggable: true, autoPan: true,
    icon: L.divIcon({ html: '<span class="pin-vecinos">📍</span>', className: "", iconSize: [36, 36], iconAnchor: [18, 34] }),
  }).addTo(mapa);
  punto.on("dragend", () => alMover(punto.getLatLng()));
  mapa.on("click", (e) => { punto.setLatLng(e.latlng); alMover(e.latlng); });
  return punto;
}

// ---------- 1. RED DE VECINOS ----------
const formVecinos = document.getElementById("form-vecinos");
let mapaVecinos = null, puntoVecinos = null, circuloVecinos = null;

async function cargarVecinos() {
  const { data } = await bd.from("vecinos_alertas").select("*").maybeSingle();
  zonaVecino = data;
  const activo = !!(data && data.activo);
  formVecinos.activo.checked = activo;
  formVecinos.radio_km.value = data ? data.radio_km : 5;
  formVecinos.por_email.checked = data ? data.por_email : true;
  formVecinos.por_movil.checked = data ? data.por_movil : false;
  formVecinos.max_al_dia.value = String(data ? data.max_al_dia : 5);
  pintarRadio();
  document.getElementById("vecinos-opciones").hidden = !activo;
  document.getElementById("vecinos-estado").textContent = activo
    ? "✅ Estás en la red. ¡Gracias por echar una pata!" : "";
  if (activo) prepararMapaVecinos();
  if (!("PushManager" in window)) {
    // Sin notificaciones en este navegador (en iPhone: hay que instalar la app primero)
    document.getElementById("vecinos-movil-nota").hidden = false;
  }
}

function pintarRadio() {
  const km = Number(formVecinos.radio_km.value);
  document.getElementById("vecinos-radio-texto").textContent = km + " km";
  if (circuloVecinos) {
    circuloVecinos.setRadius(km * 1000);
    mapaVecinos.fitBounds(circuloVecinos.getBounds(), { padding: [10, 10] });
  }
}

async function prepararMapaVecinos() {
  if (mapaVecinos) { mapaVecinos.invalidateSize(); return; }
  try { await cargarLeaflet(); } catch { return; }
  const sitio = zonaVecino ? [zonaVecino.latitud, zonaVecino.longitud] : CENTRO_ESPANA;
  mapaVecinos = nuevoMapa(document.getElementById("vecinos-mapa"), sitio, zonaVecino ? 12 : 5);
  puntoVecinos = puntoMovible(mapaVecinos, sitio, (p) => circuloVecinos.setLatLng(p));
  circuloVecinos = L.circle(sitio, { radius: Number(formVecinos.radio_km.value) * 1000,
    color: "#5a3fe0", fillColor: "#ffd23f", fillOpacity: 0.25, weight: 2 }).addTo(mapaVecinos);
  if (zonaVecino) pintarRadio();
  else usarMiUbicacionVecinos(true);
}

async function usarMiUbicacionVecinos(silencioso = false) {
  const u = await pedirUbicacion();   // está en js/conexion.js
  if (!u) {
    if (!silencioso) mostrarAviso(aviso, "No hemos podido saber dónde estás. Mueve el punto en el mapa hasta tu barrio.", "error");
    return;
  }
  const sitio = [u.latitud, u.longitud];
  puntoVecinos.setLatLng(sitio);
  circuloVecinos.setLatLng(sitio);
  pintarRadio();
}

formVecinos.activo.addEventListener("change", async () => {
  const activo = formVecinos.activo.checked;
  document.getElementById("vecinos-opciones").hidden = !activo;
  if (activo) prepararMapaVecinos();
  else if (zonaVecino && zonaVecino.activo) {
    // Darse de baja se guarda al momento
    const { error } = await bd.from("vecinos_alertas").update({ activo: false }).eq("usuario_id", usuarioId);
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    mostrarAviso(aviso, "Has salido de la red de vecinos. ¡Gracias por tu ayuda! Puedes volver cuando quieras.");
    cargarVecinos();
  }
});
formVecinos.radio_km.addEventListener("input", pintarRadio);
document.getElementById("vecinos-ubicacion").addEventListener("click", () => usarMiUbicacionVecinos());

formVecinos.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!puntoVecinos) return;
  if (!formVecinos.por_email.checked && !formVecinos.por_movil.checked) {
    return mostrarAviso(aviso, "Elige al menos una forma de recibir las alertas: email o móvil.", "error");
  }
  const boton = formVecinos.querySelector("button[type=submit]");
  boton.disabled = true;
  let porMovil = formVecinos.por_movil.checked;
  if (porMovil && !(await activarNotificacionesMovil())) {
    porMovil = false;
    formVecinos.por_movil.checked = false;
  }
  const p = puntoVecinos.getLatLng();
  const { error } = await bd.from("vecinos_alertas").upsert({
    usuario_id: usuarioId, activo: true,
    latitud: Math.round(p.lat * 1e5) / 1e5, longitud: Math.round(p.lng * 1e5) / 1e5,
    radio_km: Number(formVecinos.radio_km.value),
    por_email: formVecinos.por_email.checked, por_movil: porMovil,
    max_al_dia: Number(formVecinos.max_al_dia.value),
  });
  boton.disabled = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarAviso(aviso, "🤝 ¡Gracias! Ya estás en la red de vecinos. Te avisaremos si se pierde una mascota cerca de ti.");
  cargarVecinos();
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


// ---------- 2. "¿DÓNDE SE HA PERDIDO?" (al activar el modo búsqueda) ----------
// Devuelve { latitud, longitud, avisar } o null si se cancela.
const ventanaBusqueda = document.getElementById("ventana-busqueda");
let mapaBusqueda = null, puntoBusqueda = null;

function preguntarDondeSePerdio(m) {
  return new Promise(async (resolver) => {
    const form = document.getElementById("form-busqueda");
    document.querySelectorAll(".busqueda-nombre").forEach((el) => (el.textContent = m.nombre));
    form.avisar_vecinos.checked = m.avisar_vecinos !== false;
    form.sin_lugar.checked = false;
    ventanaBusqueda.showModal();

    try { await cargarLeaflet(); } catch { /* sin mapa: se puede activar igual */ }
    if (window.L) {
      const sitio = m.busqueda_latitud != null ? [m.busqueda_latitud, m.busqueda_longitud]
        : zonaVecino ? [zonaVecino.latitud, zonaVecino.longitud] : CENTRO_ESPANA;
      const zoom = m.busqueda_latitud != null || zonaVecino ? 15 : 5;
      if (!mapaBusqueda) {
        mapaBusqueda = nuevoMapa(document.getElementById("busqueda-mapa"), sitio, zoom);
        puntoBusqueda = puntoMovible(mapaBusqueda, sitio, () => {});
      } else {
        mapaBusqueda.setView(sitio, zoom);
        puntoBusqueda.setLatLng(sitio);
      }
      setTimeout(() => mapaBusqueda.invalidateSize(), 50);
      if (m.busqueda_latitud == null && !zonaVecino) ponerEnMiUbicacion(true);
    }

    const terminar = (resultado) => {
      form.onsubmit = null;
      ventanaBusqueda.onclose = null;
      document.getElementById("busqueda-cancelar").onclick = null;
      if (ventanaBusqueda.open) ventanaBusqueda.close();
      resolver(resultado);
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      const sinLugar = form.sin_lugar.checked || !puntoBusqueda;
      const p = sinLugar ? null : puntoBusqueda.getLatLng();
      terminar({
        latitud: p ? Math.round(p.lat * 1e5) / 1e5 : null,
        longitud: p ? Math.round(p.lng * 1e5) / 1e5 : null,
        avisar: form.avisar_vecinos.checked && !sinLugar,
      });
    };
    document.getElementById("busqueda-cancelar").onclick = () => terminar(null);
    ventanaBusqueda.onclose = () => terminar(null);   // tecla Esc
  });
}

async function ponerEnMiUbicacion(silencioso = false) {
  const u = await pedirUbicacion();
  if (!u || !mapaBusqueda) {
    if (!silencioso) alert("No hemos podido saber dónde estás. Mueve el punto en el mapa.");
    return;
  }
  const sitio = [u.latitud, u.longitud];
  mapaBusqueda.setView(sitio, 16);
  puntoBusqueda.setLatLng(sitio);
}
document.getElementById("busqueda-ubicacion").addEventListener("click", () => ponerEnMiUbicacion());
