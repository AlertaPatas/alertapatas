/*
  buscar-direccion.js: la casilla «Buscar dirección» que va encima de los mapas donde se elige un punto:
    · perdida.html               «¿Dónde viste a tu mascota por última vez?»
    · mi-cuenta.html, ventana    «Se ha perdido» y cambiar la zona de búsqueda
    · mi-cuenta.html, Comunidad  las zonas de cada miembro
  La dirección solo acerca el mapa: el sitio no cuenta hasta que la persona lo confirma
  («Sí, es aquí») o toca el mapa.

  Usa CartoCiudad, el buscador oficial y gratuito de direcciones de España (Instituto Geográfico Nacional).
  Su licencia (CC BY 4.0) pide citarlo: por eso la línea «Direcciones de CartoCiudad» sale con los resultados.
  Busca al pulsar «Buscar» o Intro, no con cada letra: así solo sale de aquí lo que la persona decide buscar.
  Lo escrito no se guarda ni pasa por nuestra base de datos (explicado en privacidad.html).
  Al final: prepararZonaCartel(), que rellena la zona del cartel de búsqueda con el sitio ya marcado en el mapa.
*/
const CARTOCIUDAD = "https://www.cartociudad.es/geocoder/api/geocoder/";
// Cuánto se acerca el mapa según lo que se ha encontrado; lo demás (pueblos, códigos postales…) es una zona amplia
const ZOOM_DIRECCION = { portal: 17, callejero: 16 };
const ZOOM_ZONA = 14;

async function pedirCartoCiudad(ruta, datos) {
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), 8000);
  try {
    const r = await fetch(CARTOCIUDAD + ruta + "?" + new URLSearchParams(datos),
      { signal: corte.signal, credentials: "omit", referrerPolicy: "no-referrer" });
    if (!r.ok) throw Error("CartoCiudad " + r.status);
    return await r.json();
  } finally { clearTimeout(reloj); }
}

/*
  Pone la casilla justo encima de «lienzo» (el mapa).
    listo()                       ¿se puede mover el mapa ahora?
    alEncontrar(sitio, zoom)      acerca el mapa; sitio = [latitud, longitud]. Aún NO está elegido.
    alConfirmar(sitio)            la persona ha dicho «Sí, es aquí»
    alLimpiar()                   opcional: ya no hay ninguna dirección por confirmar
    valeUnaZona                   opcional: también se puede confirmar el centro de un pueblo o un barrio
  Devuelve { limpiar(), vaciar(), porConfirmar() }.
*/
let buscadoresCreados = 0;
// «¿Dónde viste a…?»: tres botones (perdida.html y «Se ha perdido» de Mi cuenta). eleccion: "aqui", "mapa", "no" o "" (aún nada).
// El mapa solo se ve con los dos primeros: compartir la ubicación es opcional.
const FALTA_LUGAR = "Elige dónde viste a tu mascota por última vez, o pulsa «No lo sé».";
function pintarEleccionLugar(prefijo, eleccion) {
  for (const [id, valor] of [["ubicacion", "aqui"], ["en-mapa", "mapa"], ["no-lo-se", "no"]])
    document.getElementById(prefijo + "-" + id).setAttribute("aria-pressed", String(eleccion === valor));
  document.getElementById(prefijo + "-donde").hidden = !eleccion || eleccion === "no";
}

function ponerBuscadorDireccion(lienzo, { listo, alEncontrar, alConfirmar, alLimpiar, valeUnaZona = false }) {
  const id = "buscar-direccion-" + ++buscadoresCreados;
  const nuevo = (etiqueta, clase, texto) => {
    const e = document.createElement(etiqueta);
    if (clase) e.className = clase;
    if (texto) e.textContent = texto;
    return e;
  };
  const boton = (clase, texto) => Object.assign(nuevo("button", clase, texto), { type: "button" });

  const caja = nuevo("div", "buscar-direccion");
  caja.setAttribute("data-sin-aviso", "");   // buscar no es un cambio por guardar (js/app.js)
  const rotulo = nuevo("label", "", "Buscar dirección");
  rotulo.htmlFor = id;
  const fila = nuevo("div", "buscar-direccion__fila");
  const campo = Object.assign(nuevo("input"), { type: "text", id, maxLength: 120, autocomplete: "off", enterKeyHint: "search",
    placeholder: "Calle y municipio" });
  campo.setAttribute("form", "");   // fuera del formulario: ni se envía ni cuenta como dato
  const buscar = boton("boton boton--secundario boton--pequeno i i-solo i-buscar");
  buscar.setAttribute("aria-label", "Buscar");
  fila.append(campo, buscar);
  const estado = nuevo("p", "buscar-direccion__estado");
  estado.setAttribute("role", "status");
  estado.hidden = true;
  const lista = nuevo("ul", "buscar-direccion__lista");
  lista.hidden = true;
  const confirmar = boton("boton boton--pequeno i i-ubicacion", "Sí, es aquí");
  confirmar.hidden = true;
  const fuente = nuevo("p", "buscar-direccion__fuente", "Direcciones de ");
  const enlace = Object.assign(nuevo("a", "", "CartoCiudad"), { href: "https://www.cartociudad.es", target: "_blank", rel: "noopener noreferrer" });
  fuente.append(enlace, " · CC BY 4.0 scne.es");
  fuente.hidden = true;
  caja.append(rotulo, fila, estado, lista, confirmar, fuente);
  lienzo.before(caja);

  let turno = 0;        // una respuesta que llega tarde no pisa a la última búsqueda
  let encontrado = null;
  const decir = (texto) => { estado.textContent = texto; estado.hidden = !texto; };
  function limpiar() {
    turno++;
    encontrado = null;
    lista.hidden = confirmar.hidden = fuente.hidden = true;
    lista.replaceChildren();
    decir("");
    buscar.disabled = false;
    alLimpiar?.();
  }

  async function hacerBusqueda() {
    const texto = campo.value.replace(/\s+/g, " ").trim();
    limpiar();
    if (texto.length < 3) { decir("Escribe la calle y el municipio."); return campo.focus(); }
    const este = turno;
    buscar.disabled = true;
    decir("Buscando…");
    try {
      const datos = await pedirCartoCiudad("candidates", { q: texto, limit: 6, no_process: "provincia,comunidad autonoma" });
      if (este !== turno) return;
      const sitios = ordenarDirecciones(texto, datos);
      if (!sitios.length) return decir("No hemos encontrado esa dirección en España. Prueba con la calle y el municipio, o toca el mapa.");
      // CartoCiudad también da direcciones parecidas: siempre se enseña cuál es, salvo si es el código postal escrito
      if (sitios.length === 1 && sitios[0].type === "Codpost") return await elegir(sitios[0]);
      decir("¿Cuál es?");
      lista.replaceChildren(...sitios.map((d) => {
        const linea = nuevo("li"), opcion = boton("");
        opcion.setAttribute("data-sin-traducir", "");
        opcion.append(nuevo("span", "", nombreDeDireccion(d)), nuevo("small", "", lugarDeDireccion(d)));
        opcion.addEventListener("click", () => elegir(d));
        linea.append(opcion);
        return linea;
      }));
      lista.hidden = fuente.hidden = false;
    } catch {
      if (este === turno) decir(FALLO_DIRECCION);
    } finally { if (este === turno) buscar.disabled = false; }
  }

  async function elegir(d) {
    const este = ++turno;
    lista.hidden = true;
    buscar.disabled = true;
    decir("Buscando…");
    try {
      const sitio = await sitioDeDireccion(d);
      if (este !== turno) return;
      if (!sitio) return decir("No sabemos el sitio exacto de esa dirección. Prueba solo con la calle, o toca el mapa.");
      if (!listo()) return decir("El mapa no está disponible ahora. Espera un momento y vuelve a buscar.");
      campo.value = nombreDeDireccion(d);
      const zoom = ZOOM_DIRECCION[d.type] || ZOOM_ZONA;
      alEncontrar(sitio, zoom);
      if (este !== turno) return;
      encontrado = sitio;
      fuente.hidden = false;
      // De un pueblo entero solo sabemos el centro: ahí hay que tocar el mapa
      confirmar.hidden = !ZOOM_DIRECCION[d.type] && !valeUnaZona;
      decir(confirmar.hidden ? "Hemos acercado el mapa. Ahora toca el sitio." : "¿Es aquí? Si no, toca el sitio en el mapa.");
      lienzo.scrollIntoView({ block: "nearest" });
    } catch {
      if (este === turno) decir(FALLO_DIRECCION);
    } finally { if (este === turno) buscar.disabled = false; }
  }

  buscar.addEventListener("click", hacerBusqueda);
  campo.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    if (!buscar.disabled) hacerBusqueda();
  });
  campo.addEventListener("input", () => { if (encontrado || !lista.hidden || !estado.hidden) limpiar(); });
  confirmar.addEventListener("click", () => {
    const sitio = encontrado;
    if (!sitio || !listo()) return;
    limpiar();
    alConfirmar(sitio);
  });
  return { limpiar, vaciar() { campo.value = ""; limpiar(); }, porConfirmar: () => !!encontrado };
}
const FALLO_DIRECCION = "El buscador de direcciones no responde. Toca el sitio en el mapa.";

// Si se ha escrito un número y existe ese portal, sobran los portales vecinos.
// Un pueblo llega dos veces: nos quedamos con la población, que lleva al casco urbano (el municipio, al centro de su término).
function ordenarDirecciones(texto, datos) {
  let sitios = (Array.isArray(datos) ? datos : []).filter((d) => d?.id && d.type && d.address);
  const numeros = texto.match(/\d+/g) || [];
  const exactos = sitios.filter((d) => d.type === "portal" && numeros.includes(String(d.portalNumber)));
  if (exactos.length) sitios = exactos;
  const pueblos = new Set(sitios.filter((d) => d.type === "poblacion" && d.poblacion === d.muni).map((d) => d.muni));
  return sitios.filter((d) => !(d.type === "Municipio" && pueblos.has(d.muni))).slice(0, 5);
}
// «CALLE GRAN VIA, Madrid» → «Calle Gran Via, Madrid»
function nombreDeDireccion(d) {
  return d.address.replace(/^(.+), \1(?=$| \()/, "$1")
    .replace(/[A-ZÁÉÍÓÚÜÑÇÀÈÒÏ]{2,}/g, (p, i) => /^[IVX]+$/.test(p) ? p
      : i && /^(DE|DEL|LA|LAS|LOS|EL|EN|DELS|LES|DA|DO|DOS|DAS|AL)$/.test(p) ? p.toLowerCase() : p[0] + p.slice(1).toLowerCase());
}
// Debajo, lo que ayuda a distinguirla: código postal (si solo tiene uno) y provincia
function lugarDeDireccion(d) {
  const postal = /^\d{5}$/.test(d.postalCode || "") && d.type !== "Codpost" ? d.postalCode : "";
  return postal || !d.address.endsWith(", " + d.province) ? [postal, d.province].filter(Boolean).join(", ") : "";
}
async function sitioDeDireccion(d) {
  const valido = (x) => {
    const lat = Number(x?.lat), lng = Number(x?.lng);
    return Number.isFinite(lat) && Number.isFinite(lng) && (lat || lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null;
  };
  if (valido(d)) return valido(d);
  const datos = { q: d.address, id: d.id, type: d.type };
  if (d.type === "portal" && d.portalNumber) datos.portal = d.portalNumber;
  const r = await pedirCartoCiudad("find", datos);
  return valido(Array.isArray(r) ? r[0] : r);
}

// ---------- Zona del cartel de búsqueda (perdida.html y Mi cuenta) ----------
// El mapa guarda un punto, y en el cartel hace falta un nombre: «Paseo Fernan Nuñez, Madrid». Sin número de portal.
// Lejos de cualquier portal, o si solo sabemos la zona aproximada, únicamente el municipio.
async function nombreDelSitio(lat, lng, soloMunicipio = false) {
  // 4 decimales (unos 10 metros): basta para saber la calle
  const d = await pedirCartoCiudad("reverseGeocode", { lon: lng.toFixed(4), lat: lat.toFixed(4) });
  const municipio = d?.muni || d?.poblacion;
  if (!municipio) return "";
  const metros = Math.hypot(d.lat - lat, (d.lng - lng) * Math.cos(lat * Math.PI / 180)) * 111320;
  if (soloMunicipio || !d.address || !(metros <= 200)) return municipio;
  const via = /\d/.test(d.address) ? d.address : nombreDeDireccion({ address: [d.tip_via, d.address].filter(Boolean).join(" ") });
  const zona = via + ", " + municipio;
  return zona.length <= 60 ? zona : municipio;   // lo que cabe en la casilla
}

// Rellena la casilla y recuerda lo que se deja escrito, para no volver a pedirlo. Si cambia el sitio de la búsqueda, se mira de nuevo.
// Devuelve { lista (promesa), guardar() }.
let turnoZona = 0;
function prepararZonaCartel(m, campo) {
  const este = ++turnoZona, clave = "alertapatas-cartel-" + m.id;
  const exacto = m.busqueda_latitud != null && m.busqueda_longitud != null;
  const lat = Number(exacto ? m.busqueda_latitud : m.zona_latitud ?? NaN), lng = Number(exacto ? m.busqueda_longitud : m.zona_longitud ?? NaN);
  const sitio = [m.perdida_desde, lat, lng].join();
  let tocado = false, sabida = false;
  campo.oninput = () => { tocado = true; };
  campo.value = "";
  const guardar = () => {
    if (!tocado && !sabida) return;
    try { localStorage.setItem(clave, JSON.stringify({ sitio, zona: campo.value.trim() })); } catch { /* sin guardar, no pasa nada */ }
  };
  try {
    const antes = JSON.parse(localStorage.getItem(clave));
    if (antes?.sitio === sitio) { campo.value = antes.zona; sabida = true; }
  } catch { /* se mira en el mapa */ }
  const lista = sabida || !Number.isFinite(lat) || !Number.isFinite(lng) ? Promise.resolve()
    : nombreDelSitio(lat, lng, !exacto).then((zona) => {
      if (este !== turnoZona || tocado || !zona) return;   // lo que escribe la persona manda
      campo.value = zona;
      sabida = true;
    }).catch(() => { /* se queda vacía: se puede escribir */ });
  return { lista, guardar };
}
