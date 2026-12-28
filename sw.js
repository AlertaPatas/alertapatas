/*
  sw.js: el "service worker" de AlertaPatas.
  Es un pequeño programa que el móvil guarda al instalar la app. Sirve para:
    1. Que la web se pueda instalar como una app (icono en la pantalla de inicio).
    2. Recibir NOTIFICACIONES aunque la app esté cerrada (lo activaremos con la
       red de alertas: "Se ha perdido un perro a 2 km de ti").
  No guarda páginas sin conexión: siempre carga la versión más nueva de la web.
*/
const VERSION = "2.10";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Pasa las peticiones tal cual a internet (hace falta tenerlo para poder instalar la app)
self.addEventListener("fetch", () => {});

// ---------- Notificaciones ----------
// Llega una notificación desde el servidor → la enseñamos.
// Las de una misma alerta se reemplazan. Si una anterior llega tarde (la apertura después del
// cierre), no tapa a la última: se vuelve a enseñar la última, sin sonido.
const MEMORIA_DIAS = 3;
function abrirMemoria() {
  return new Promise((ok, fallo) => {
    const p = indexedDB.open("alertapatas-notificaciones", 1);
    p.onupgradeneeded = () => p.result.createObjectStore("ultimas", { keyPath: "etiqueta" });
    p.onsuccess = () => ok(p.result);
    p.onerror = p.onblocked = () => fallo(p.error);
  });
}
// Devuelve la que hay que enseñar. Leer y guardar van en una sola operación: dos a la vez no se cruzan.
async function laUltima(datos) {
  const bd = await abrirMemoria();
  try {
    return await new Promise((ok, fallo) => {
      const op = bd.transaction("ultimas", "readwrite"), caja = op.objectStore("ultimas");
      let salida = datos;
      caja.get(datos.etiqueta).onsuccess = (e) => {
        const guardada = e.target.result;
        if (guardada && guardada.version > datos.version) salida = { ...guardada, atrasada: true };
        else if (guardada && guardada.version === datos.version && guardada.titulo === datos.titulo && guardada.cuerpo === datos.cuerpo) salida = { ...datos, atrasada: true };   // la misma otra vez: sin volver a sonar
        else caja.put({ ...datos, guardada: Date.now() });
      };
      caja.openCursor().onsuccess = (e) => {   // lo de hace días ya no hace falta
        const c = e.target.result;
        if (!c) return;
        if (Date.now() - c.value.guardada > MEMORIA_DIAS * 86400000) c.delete();
        c.continue();
      };
      op.oncomplete = () => ok(salida);
      op.onerror = op.onabort = () => fallo(op.error);
    });
  } finally { bd.close(); }
}
let turno = Promise.resolve();   // se enseñan en el orden en que se han decidido
async function ensenar(datos) {
  let d = datos;
  // Sin memoria (navegación privada, sin espacio) se enseña tal cual: nunca se esconde una alerta
  if (datos.etiqueta && Number.isFinite(datos.version)) { try { d = await laUltima(datos); } catch { d = datos; } }
  await self.registration.showNotification(d.titulo || "AlertaPatas", {
    body: d.cuerpo || "",
    icon: d.imagen || "/iconos/icono-192.png?v=5",
    badge: "/iconos/insignia-96.png",
    data: { url: d.url || "/mi-cuenta.html" },
    tag: d.etiqueta,          // notificaciones con la misma etiqueta se reemplazan
    renotify: !d.atrasada && d.repetir !== false && !!d.etiqueta,
    silent: !!d.atrasada,
  });
}
function ponerEnCola(datos) { return turno = turno.catch(() => {}).then(() => ensenar(datos || {})); }
self.addEventListener("push", (event) => {
  let datos = {};
  try { datos = event.data ? event.data.json() : {}; } catch { datos = { cuerpo: event.data && event.data.text() }; }
  event.waitUntil(ponerEnCola(datos));
});
// Las que pide la web abierta en otra pestaña (js/avisos.js) pasan por el mismo sitio. Se contesta para que sepa que ya está.
self.addEventListener("message", (event) => {
  if (event.data?.tipo !== "notificacion") return;
  event.waitUntil(ponerEnCola(event.data.datos).then(() => event.ports[0]?.postMessage(true)));
});

// Al tocar la notificación → abrimos la página que corresponda
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  let url = new URL("/mi-cuenta.html#alertas", self.location.origin).href;
  try {
    const destino = new URL(event.notification.data?.url || url, self.location.origin);
    if (destino.origin === self.location.origin) url = destino.href;
  } catch { /* destino predeterminado */ }
  event.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const v of ventanas) {
      if (v.url === url && "focus" in v) return v.focus();
    }
    return self.clients.openWindow(url);
  })());
});
