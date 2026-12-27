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
// Llega una notificación desde el servidor → la enseñamos
self.addEventListener("push", (event) => {
  let datos = {};
  try { datos = event.data ? event.data.json() : {}; } catch { datos = { cuerpo: event.data && event.data.text() }; }
  event.waitUntil(self.registration.showNotification(datos.titulo || "AlertaPatas", {
    body: datos.cuerpo || "",
    icon: datos.imagen || "/iconos/icono-192.png?v=5",
    badge: "/iconos/insignia-96.png",
    data: { url: datos.url || "/mi-cuenta.html" },
    tag: datos.etiqueta,          // notificaciones con la misma etiqueta se reemplazan
    renotify: datos.repetir !== false && !!datos.etiqueta,
  }));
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
