/*
  mapa-perdidas.js: el mapa «Se buscan ahora» de la portada (SQL 27).
  Solo salen las mascotas cuya familia marcó «Avisar a la Comunidad», en su zona
  aproximada (nunca el sitio exacto), sin teléfonos, y solo las perdidas en los últimos 30 días.
  Si no hay ninguna, la sección no aparece. Si no se ha podido comprobar, se dice: no es lo mismo que cero.
  Lo mismo que hay en el mapa se puede leer en una lista, para quien no usa el mapa o si no carga.
  Como lista-espera.js, no carga la librería de Supabase: habla con la base de datos con «fetch».
  Leaflet (el mapa) solo se descarga si hay alguna mascota y la sección está cerca de verse.
*/
(function () {
  const seccion = document.getElementById("se-buscan");
  if (!seccion) return;
  const SUPABASE_URL = AP_CONFIG.url;
  const CLAVE_PUBLICA = AP_CONFIG.clave;
  const cabeceras = { apikey: CLAVE_PUBLICA, "Content-Type": "application/json" };

  function crear(etiqueta, clase, texto) {
    const el = document.createElement(etiqueta);
    if (clase) el.className = clase;
    if (texto) el.textContent = texto;
    return el;
  }

  function hace(fecha) {
    const dias = Math.floor((Date.now() - new Date(fecha)) / 86400000);
    if (dias <= 0) return "Se busca desde hoy";
    if (dias === 1) return "Se busca desde ayer";
    return "Se busca desde hace " + dias + " días";
  }

  function cargar(src, css) {
    return new Promise((ok, fallo) => {
      if (css) {
        const l = document.createElement("link");
        l.rel = "stylesheet"; l.href = src; l.onload = ok; l.onerror = fallo;
        document.head.append(l);
      } else {
        const s = document.createElement("script");
        s.src = src; s.onload = ok; s.onerror = fallo;
        document.head.append(s);
      }
    });
  }

  // Enlaces temporales a las fotos de perfil (son públicas, como en la página de su placa)
  async function enlacesDeFotos(rutas) {
    if (!rutas.length) return {};
    try {
      const r = await fetch(SUPABASE_URL + "/storage/v1/object/sign/fotos-mascotas", {
        method: "POST", headers: cabeceras, body: JSON.stringify({ expiresIn: 300, paths: rutas }),
      });
      const lista = r.ok ? await r.json() : [];
      const enlaces = {};
      lista.forEach((f) => { if (f.signedURL) enlaces[f.path] = SUPABASE_URL + "/storage/v1" + f.signedURL; });
      return enlaces;
    } catch { return {}; }
  }

  const el = (id) => document.getElementById("se-buscan-" + id);
  function pintarLista(mascotas, abierta) {
    el("lista").hidden = false;
    el("lista").open = abierta;
    el("lista").querySelector("ul").replaceChildren(...mascotas.map((m) => {
      const fila = crear("li"), ver = crear("a", "", m.nombre);
      ver.href = "/p/" + encodeURIComponent(m.codigo) + "?desde=mapa";
      ver.translate = false;
      fila.append(ver, " · ", crear("span", "", hace(m.desde)));
      return fila;
    }));
  }
  function sinComprobar() {
    seccion.hidden = false;
    el("mapa").hidden = el("nota").hidden = el("lista").hidden = true;
    el("reintentar").hidden = false;
    el("texto").textContent = "No hemos podido comprobar si hay mascotas en búsqueda.";
  }
  el("reintentar").addEventListener("click", async () => {
    el("reintentar").disabled = true;
    await empezar();
    el("reintentar").disabled = false;
  });

  async function pintar(mascotas) {
    const n = mascotas.length;
    el("texto").textContent = n === 1
      ? "Ahora mismo se busca 1 mascota. Si la reconoces, avisa a su familia desde su ficha."
      : "Ahora mismo se buscan " + n + " mascotas. Si reconoces alguna, avisa a su familia desde su ficha.";
    el("reintentar").hidden = true;
    try {
      await cargar("/js/leaflet/leaflet.css", true);
      await cargar("/js/leaflet/leaflet.js");
    } catch {   // sin mapa, queda la lista
      el("mapa").hidden = el("nota").hidden = true;
      pintarLista(mascotas, true);
      seccion.hidden = false;
      return;
    }
    el("mapa").hidden = el("nota").hidden = false;
    pintarLista(mascotas, false);
    seccion.hidden = false;
    const fotos = await enlacesDeFotos(mascotas.map((m) => m.foto).filter(Boolean));
    const mapa = L.map(document.getElementById("se-buscan-mapa"), { scrollWheelZoom: false });
    capaDelMapa().addTo(mapa);

    const puntos = [];
    for (const m of mascotas) {
      const sitio = [m.latitud, m.longitud];
      puntos.push(sitio);
      // Zona aproximada: un círculo, nunca un punto exacto
      L.circle(sitio, { radius: 500, color: "#e30613", weight: 2, fillOpacity: 0.12 }).addTo(mapa);

      const marcador = crear("div", "marcador marcador--zona");
      const circulo = crear("div", "marcador__foto" + (fotos[m.foto] ? "" : " i i-solo i-huella"));
      if (fotos[m.foto]) circulo.style.backgroundImage = "url('" + fotos[m.foto].replace(/'/g, "%27") + "')";
      marcador.append(crear("span", "marcador__nombre", m.nombre), circulo);

      const ficha = crear("div", "se-buscan__ficha");
      ficha.append(crear("strong", "", m.nombre), crear("span", "", hace(m.desde)));
      const ver = crear("a", "boton boton--pequeno", "Ver su ficha");
      ver.href = "/p/" + encodeURIComponent(m.codigo) + "?desde=mapa";
      ficha.append(ver);

      L.marker(sitio, { alt: m.nombre, icon: L.divIcon({ html: marcador, className: "", iconSize: [120, 81], iconAnchor: [60, 53] }) })   // la foto, en el centro de la zona
        .addTo(mapa).bindPopup(ficha);
    }
    if (puntos.length === 1) mapa.setView(puntos[0], 13);
    else mapa.fitBounds(puntos, { padding: [60, 60], maxZoom: 13 });
  }

  async function empezar() {
    try {
      const r = await fetch(SUPABASE_URL + "/rest/v1/rpc/mascotas_en_busqueda", { method: "POST", headers: cabeceras, body: "{}" });
      const mascotas = r.ok ? await r.json() : null;
      if (!Array.isArray(mascotas)) return sinComprobar();
      if (mascotas.length) await pintar(mascotas);
      else seccion.hidden = true;
    } catch { sinComprobar(); }
  }

  // No retrasa la carga de la portada: se pide cuando el visitante baja hacia la sección
  if ("IntersectionObserver" in window) {
    const vigia = new IntersectionObserver((entradas) => {
      if (entradas.some((e) => e.isIntersecting)) { vigia.disconnect(); empezar(); }
    }, { rootMargin: "800px" });
    vigia.observe(document.getElementById("se-buscan-ancla"));
  } else {
    empezar();
  }
})();
