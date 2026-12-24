/*
  config.js: a qué base de datos se conecta la web.

  · alertapatas.es usa la base de datos real.
  · Cualquier otra dirección (copias de Cloudflare Pages) usa la base de datos de ensayo, para
    que probar un cambio nunca toque las cuentas reales. Lleva una franja que lo avisa.
  · En el ordenador (localhost) usa un servidor local.

  Las claves son PÚBLICAS: es normal que estén aquí. La seguridad la ponen las políticas de
  la base de datos. NUNCA pongas aquí la clave "service_role" o "secret".
*/
const AP_CONFIG = (() => {
  const sitio = location.hostname;
  if (["localhost", "127.0.0.1", "[::1]"].includes(sitio))
    return Object.freeze({ url: location.origin + "/__mock", clave: "clave-ficticia", vapid: "", web: location.origin, copia: false });
  if (["alertapatas.es", "www.alertapatas.es", "alertapatas.pages.dev"].includes(sitio))
    return Object.freeze({
      url: "https://upioadobazfwtvhiyegp.supabase.co",
      clave: "sb_publishable_y5MUb9E-G7GFDnnA2HlaKw_kzDBowGo",
      vapid: "BMdmCesl7KsZ8dgPXNFZZmV80wPMuzJfichYqeOtemgQyRIIc-MD4rC7Hd5FiRHm1hILyme2ZNSkds7wQPKfqFM",
      web: "https://alertapatas.es",   // a dónde llevan los QR y los enlaces
      copia: false,
    });
  return Object.freeze({
    url: "https://cvuveafeczdcgclzkqoy.supabase.co",
    clave: "sb_publishable_52-6oOS3Y_9nE6QPx7D9vw_yWHsp9GT",
    vapid: "",   // sin notificaciones hasta que la base de ensayo tenga sus propias claves
    web: location.origin,
    copia: true,
  });
})();

// El servicio de mapas de TODA la web. Para cambiarlo, basta con tocar esto (y privacidad.html).
// OpenStreetMap es gratis pero sin garantías: antes de abrir al público, pasar a uno de pago.
function capaDelMapa() {
  return L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
}

// Solo en las copias: que nadie confunda una copia con la web de verdad
if (AP_CONFIG.copia) document.addEventListener("DOMContentLoaded", () => {
  const franja = document.createElement("div");
  franja.className = "banda-copia";
  franja.textContent = "Copia de la web. No avisa en emergencias reales: usa alertapatas.es.";
  franja.setAttribute("role", "note");
  document.body.prepend(franja);
}, { once: true });
