/* AlertaPatas V2 — nunca conecta con el proyecto de producción. */
const AP_CONFIG = (() => {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  if (local) return Object.freeze({ url: location.origin + "/__mock", clave: "clave-ficticia", vapid: "", modoPruebas: true, web: location.origin });
  const staging = ["v2.alertapatas.es", "redesign-v2.alertapatas.pages.dev"].includes(location.hostname);
  if (!staging) throw new Error("V2: origen no autorizado");
  return Object.freeze({
    url: "https://cvuveafeczdcgclzkqoy.supabase.co",
    clave: "sb_publishable_52-6oOS3Y_9nE6QPx7D9vw_yWHsp9GT",
    modoPruebas: true,
    vapid: "", // push desactivado hasta configurar las claves exclusivas de pruebas
    web: location.origin
  });
})();

// Important: this is a preview, not a live protection service.
document.addEventListener("DOMContentLoaded", () => {
  const banda = document.createElement("div");
  banda.className = "banda-v2";
  banda.textContent = "V2.4 · Entorno de pruebas. No utilizar en emergencias reales.";
  banda.setAttribute("role", "note");
  document.body.prepend(banda);
}, { once: true });
