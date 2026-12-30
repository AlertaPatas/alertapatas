/*
  perdida.js: «He perdido a mi mascota» (perdida.html), sin cuenta o con una mascota que aún no está en ella.

  Al pulsar «Empezar la búsqueda»:
   1. Se abre una cuenta provisional (sesión anónima de Supabase; SQL 26 la limita a una mascota).
   2. Se pide confirmar el email (Supabase manda la plantilla «Change email address»).
   3. Se guarda el móvil, se sube la foto y se crea la ficha.
   4. Se activa el modo búsqueda: la Comunidad recibe el aviso (si se marcó) igual que desde Mi cuenta.
  Con la sesión ya abierta se saltan los pasos 1 y 2, y la mascota nueva queda en su cuenta.
  Si algo falla a medias, al volver a pulsar se sigue desde donde se quedó (misma cuenta provisional).
*/

const form = document.getElementById("form-perdida");
const aviso = document.getElementById("aviso");
const CENTRO_ESPANA = [40.4168, -3.7038];
const redondear = (x) => Math.round(x * 1e5) / 1e5;
let mapa = null;
let punto = null;
let foto = null;        // { archivo (jpg reducido), datos (la misma, como texto: para enseñarla y para el borrador) }
let idSolicitudBusqueda = null;
let mascotaLista = null; // la mascota creada (para la pantalla final)
let conCuenta = null;    // el usuario, si ha entrado con su cuenta normal
const el = (id) => document.getElementById(id);

// ---------- Lista de especies (js/especies.js) ----------
for (const [grupo, lista] of Object.entries(ESPECIES)) {
  const g = document.createElement("optgroup");
  g.label = grupo;
  for (const [valor, texto] of lista) g.append(new Option(texto, valor));
  form.especie.append(g);
}
form.especie.value = "perro";

// ---------- Al entrar: ¿ya tiene sesión? ----------
(async () => {
  const { data } = await bd.auth.getSession();
  const usuario = data.session && data.session.user;
  if (!usuario) return prepararMapa();
  if (!usuario.is_anonymous) return empezarConCuenta(usuario);
  // Cuenta provisional que ya empezó: si su mascota ya está en búsqueda, enseñamos la pantalla final
  const { data: m, error } = await bd.from("mascotas").select("*").limit(1).maybeSingle();
  if (error) {
    mostrarAviso(aviso,"No hemos podido comprobar si ya tienes una mascota. Recarga antes de continuar.","error");
    prepararMapa();
    return;
  }
  if (m && m.modo_perdida) return mostrarHecho(m, usuario.new_email || usuario.email || "", null, await difusionPendiente(m));
  if (m) return mostrarCuentaExistente(false);
  prepararMapa();
})();

// Mascotas de otra familia que cuida como contacto de confianza (las que tienen «Se ha perdido» en Mi cuenta)
async function mascotasConfiadas(usuarioId) {
  const papeles = await bd.from("personas_confianza").select("confianza_mascotas(mascota_id)").eq("usuario_id", usuarioId).eq("estado", "aceptada");
  if (papeles.error) throw papeles.error;
  const ids = [...new Set(papeles.data.flatMap((p) => (p.confianza_mascotas || []).map((c) => c.mascota_id)))];
  if (!ids.length) return [];
  const { data, error } = await bd.from("mascotas").select("id, nombre, modo_perdida, propietario_id").in("id", ids).order("nombre");
  if (error) throw error;
  const familias = await personasRelacionadas(data.map((m) => m.propietario_id)).catch(() => new Map());   // js/conexion.js
  return data.map((m) => ({ ...m, de: familias.get(m.propietario_id)?.nombre || "su familia" }));
}

// Cuenta normal: si es una de sus mascotas, o una que le han confiado, se sigue en Mi cuenta con la ficha que ya existe.
// Si es otra, el mismo formulario sin email.
async function empezarConCuenta(usuario) {
  conCuenta = usuario;
  el("pedir-intro").textContent = "Muy rápido: su nombre y la zona. Su ficha quedará guardada en tu cuenta.";
  for (const id of ["pedir-entrar", "campo-email", "opcion-privacidad", "hecho-confirmar"]) el(id).hidden = true;
  form.email.disabled = form.acepta_privacidad.disabled = true;
  recuperarBorrador();
  const [mias, perfil, confiadas] = await Promise.all([
    bd.from("mascota_propietarios").select("mascota_id").eq("usuario_id", usuario.id).then(({ data }) => {   // las compartidas
      const ids = (data || []).map((x) => x.mascota_id);
      return bd.from("mascotas").select("id, nombre, modo_perdida")
        .or("propietario_id.eq." + usuario.id + (ids.length ? ",id.in.(" + ids.join(",") + ")" : "")).order("creado_en");
    }),
    bd.from("propietarios").select("telefono").eq("id", usuario.id).maybeSingle(),
    mascotasConfiadas(usuario.id).catch(() => null),
  ]).catch((error) => [{ error }, {}, null]);
  if (!form.telefono.value && perfil.data?.telefono) form.telefono.value = perfil.data.telefono;
  pintarOpcionTelefono();
  if (mias.error) mostrarAviso(aviso, "No hemos podido comprobar si ya tienes una mascota. Recarga antes de continuar.", "error");
  else if (!confiadas) mostrarAviso(aviso, "No hemos podido comprobar las mascotas que te han confiado. Si buscas a una de ellas, empieza desde tu cuenta.", "error");
  const propias = mias.data || [];
  const lista = [...propias, ...(confiadas || []).filter((c) => !propias.some((m) => m.id === c.id))];
  if (!lista.length) return prepararMapa();
  for (const m of lista) {
    const enlace = document.createElement("a");
    enlace.className = "boton boton--secundario";
    enlace.href = m.modo_perdida ? "mi-cuenta.html" : "mi-cuenta.html?buscar=" + encodeURIComponent(m.id);
    const nombre = document.createElement("strong");
    nombre.textContent = m.nombre;
    nombre.translate = false;
    enlace.append(nombre);
    if (m.modo_perdida || m.de) {
      const nota = document.createElement("small");
      nota.textContent = m.modo_perdida ? "Búsqueda en marcha" : "De " + m.de;
      enlace.append(nota);
    }
    enlace.addEventListener("click", () => { cambiosGuardados(form); olvidarBorrador(); });
    el("elegir-mascotas").append(enlace);
  }
  el("paso-pedir").hidden = true;
  el("paso-elegir").hidden = false;
}
el("elegir-otra").addEventListener("click", () => {
  el("paso-elegir").hidden = true;
  el("paso-pedir").hidden = false;
  window.scrollTo(0, 0);
  prepararMapa();
});

// ---------- Lo escrito, a salvo mientras entra en su cuenta ----------
// Solo en esta pestaña (sessionStorage): se elimina al empezar la búsqueda o al cerrarla.
const CLAVE_BORRADOR = "alertapatas-perdida";
function guardarBorrador() {
  const p = punto?.movido ? punto.getLatLng() : null;
  const datos = { nombre: form.nombre.value, especie: form.especie.value, mensaje: form.mensaje.value,
    email: form.email.value, telefono: form.telefono.value, ensenar: form.ensenar_telefono.checked,
    comunidad: quiereComunidad, sinLugar: form.sin_lugar.checked, lugar: p && [p.lat, p.lng, mapa.getZoom()] };
  if (!datos.nombre && !datos.telefono && !datos.mensaje && !p && !foto) return;
  try { sessionStorage.setItem(CLAVE_BORRADOR, JSON.stringify({ ...datos, foto: foto?.datos || null })); }
  catch {   // la foto no cabe: guardar al menos lo escrito
    try { sessionStorage.setItem(CLAVE_BORRADOR, JSON.stringify(datos)); } catch { /* sin almacenamiento */ }
  }
}
function olvidarBorrador() {
  try { sessionStorage.removeItem(CLAVE_BORRADOR); } catch { /* sin almacenamiento */ }
}
let lugarBorrador = null;   // se pone en el mapa cuando termina de cargar
function recuperarBorrador() {
  let d = null;
  try { d = JSON.parse(sessionStorage.getItem(CLAVE_BORRADOR)); } catch { /* nada guardado */ }
  if (!d) return;
  form.nombre.value = d.nombre || "";
  form.especie.value = d.especie || "perro";
  form.mensaje.value = d.mensaje || "";
  el("perdida-mas").open = !!d.mensaje;
  form.telefono.value = d.telefono || "";
  form.ensenar_telefono.checked = d.ensenar !== false;
  quiereComunidad = form.avisar_comunidad.checked = d.comunidad !== false;
  form.sin_lugar.checked = !!d.sinLugar;
  eleccionLugar = d.sinLugar ? "no" : d.lugar ? "mapa" : "";
  alCambiarSinLugar();
  lugarBorrador = d.lugar;
  if (d.foto) {
try {
      const letras = atob(d.foto.split(",")[1]);
      ponerFoto(new Blob([Uint8Array.from(letras, (c) => c.charCodeAt(0))], { type: "image/jpeg" }), d.foto);
    } catch { /* foto ilegible: puede añadirla otra vez */ }
  }
  el("pedir-guardado").hidden = false;
}
// En window, para ir antes que el aviso de «cambios sin guardar» (js/app.js): aquí no se pierde nada
window.addEventListener("click", (e) => {
  if (e.target.closest?.("#enlace-entrar")) { guardarBorrador(); cambiosGuardados(form); }
}, true);

// ---------- Mapa ----------
let revisionLugar = 0, buscando = false;
let eleccionLugar = "";   // cuál de los tres botones: "aqui", "mapa", "no" o "" (aún nada)
function estadoLugar(texto) {
  document.getElementById("perdida-estado-mapa").textContent = texto;
}
function confirmarLugar() {
  if (buscando || form.sin_lugar.checked || !punto) return;
  revisionLugar++;
  punto.movido = true;
  buscadorLugar.limpiar();
  document.getElementById("lugar-error").hidden = true;
  estadoLugar("Zona seleccionada. Puedes cambiarla antes de guardar.");
}
// Tocar el mapa o arrastrar el punto: solo vale de cerca (puntoPreciso, en js/conexion.js)
function marcarLugar() {
  if (puntoPreciso(mapa, punto.getLatLng())) return confirmarLugar();
  revisionLugar++;
  punto.movido = false;
  buscadorLugar.limpiar();
  estadoLugar(ACERCANDO_MAPA);
}
// «Buscar dirección» (js/buscar-direccion.js): lleva el punto a esa calle, pero hay que confirmarlo
const buscadorLugar = ponerBuscadorDireccion(document.getElementById("perdida-mapa"), {
  listo: () => !!(mapa && punto && !buscando && !form.sin_lugar.checked),
  alEncontrar(sitio, zoom) {
    revisionLugar++;
    mapa.setView(sitio, zoom);
    punto.setLatLng(sitio);
    punto.movido = false;
    estadoLugar("");
  },
  alConfirmar() { marcarCambios(form); confirmarLugar(); },   // marcarCambios: js/app.js
});
async function prepararMapa() {
  try {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/js/leaflet/leaflet.css";
    document.head.append(css);
    await cargarScript("/js/leaflet/leaflet.js");   // cargarScript está en js/pdfs.js
    mapa = L.map("perdida-mapa", { scrollWheelZoom: false }).setView(CENTRO_ESPANA, 5);
    capaDelMapa().addTo(mapa);
    const pin = document.createElement("span");
    pin.className = "pin-vecinos i i-solo i-ubicacion";
    punto = L.marker(CENTRO_ESPANA, {
      draggable: true, autoPan: true, title: "Lugar donde se perdió", alt: "Lugar donde se perdió",
      icon: L.divIcon({ html: pin, className: "", iconSize: [36, 36], iconAnchor: [18, 34] }),
    }).addTo(mapa);
    mapa.on("click", (e) => {
      if (buscando || form.sin_lugar.checked) return;
      punto.setLatLng(e.latlng); marcarLugar();
    });
    punto.on("dragend", marcarLugar);
    // El centro inicial es solo una referencia. No pedir GPS automáticamente.
    estadoLugar("");
    document.getElementById("perdida-ubicacion").disabled = buscando;
    if (lugarBorrador) {
      mapa.setView([lugarBorrador[0], lugarBorrador[1]], lugarBorrador[2]);
      punto.setLatLng([lugarBorrador[0], lugarBorrador[1]]);
      confirmarLugar();
      lugarBorrador = null;
    }
  } catch {
    mapa = punto = null;
    // Que se lea el mensaje, y que no parezca que el botón de la ubicación no hace nada
    eleccionLugar ||= "mapa";
    pintarEleccionLugar("perdida", eleccionLugar);
    estadoLugar("No hemos podido cargar el mapa. Puedes continuar eligiendo «No lo sé».");
  }
}

async function ponerEnMiUbicacion() {
  if (!mapa || !punto || buscando || form.sin_lugar.checked) return;
  const revision = ++revisionLugar;
  const boton = document.getElementById("perdida-ubicacion");
  boton.disabled = true;
  estadoLugar("Buscando dónde estás…");
  try {
    const u = await pedirUbicacion();
    if (revision !== revisionLugar || buscando || form.sin_lugar.checked) return;
    if (!u) {
      estadoLugar("No hemos podido saber dónde estás. Mueve el punto en el mapa.");
      return;
    }
    mapa.setView([u.latitud, u.longitud], 16);
    punto.setLatLng([u.latitud, u.longitud]);
    confirmarLugar();
  } catch {
    if (revision === revisionLugar && !buscando) estadoLugar("No hemos podido saber dónde estás. Mueve el punto en el mapa.");
  } finally { boton.disabled = buscando || !mapa; }
}
function elegirLugar(cual) {
  if (buscando) return;
  eleccionLugar = cual;
  form.sin_lugar.checked = cual === "no";
  alCambiarSinLugar();
  marcarCambios(form);   // js/app.js
  if (cual === "no" || !mapa) return;
  mapa.invalidateSize();   // estaba escondido: medir el hueco antes de moverlo
  if (cual === "aqui") return ponerEnMiUbicacion();
  if (!punto.movido) estadoLugar("");
}
document.getElementById("perdida-ubicacion").addEventListener("click", () => elegirLugar("aqui"));
document.getElementById("perdida-en-mapa").addEventListener("click", () => elegirLugar("mapa"));
document.getElementById("perdida-no-lo-se").addEventListener("click", () => elegirLugar("no"));

// Lo que ha elegido la persona sobre avisar a la Comunidad. Se guarda aparte de la casilla:
// sin lugar no se puede avisar, pero al volver a indicarlo se respeta su elección.
let quiereComunidad = form.avisar_comunidad.checked;
form.avisar_comunidad.addEventListener("change", () => { quiereComunidad = form.avisar_comunidad.checked; });

// «No lo sé»: se esconde el mapa y no se puede avisar a la Comunidad
function alCambiarSinLugar() {
  revisionLugar++;
  document.getElementById("lugar-error").hidden = true;
  const sinLugar = form.sin_lugar.checked;
  pintarEleccionLugar("perdida", sinLugar ? "no" : eleccionLugar);   // js/buscar-direccion.js
  form.avisar_comunidad.checked = !sinLugar && quiereComunidad;
  form.avisar_comunidad.disabled = sinLugar;
  document.getElementById("nota-comunidad").textContent = sinLugar
    ? "Para avisar hace falta una zona, aunque sea aproximada."
    : "Solo verán una zona aproximada, nunca el sitio exacto.";
  if (!sinLugar && mapa) setTimeout(() => mapa.invalidateSize(), 50);
}
form.sin_lugar.addEventListener("change", alCambiarSinLugar);

// Capturar la elección de ubicación antes de cualquier operación de red.
function lugarParaBusqueda() {
  if (form.sin_lugar.checked) return null;
  if (!mapa || !punto || !punto.movido) {
    throw propio(eleccionLugar ? "Marca en el mapa dónde viste a tu mascota por última vez, o pulsa «No lo sé»." : FALTA_LUGAR, "lugar-error");
  }
  const p = punto.getLatLng();
  return { lat: p.lat, lng: p.lng };
}

// ---------- Foto ----------
function reducirFoto(archivo) {
  return new Promise((resolver, fallar) => {
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
      const lienzo = document.createElement("canvas");
      lienzo.width = Math.round(img.width * escala);
      lienzo.height = Math.round(img.height * escala);
      const ctx = lienzo.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, lienzo.width, lienzo.height);
      ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
      URL.revokeObjectURL(img.src);
      lienzo.toBlob((blob) => (blob ? resolver(blob) : fallar()), "image/jpeg", 0.85);
    };
    img.onerror = () => fallar();
    img.src = URL.createObjectURL(archivo);
  });
}
const fotoActual = () => foto;
function ponerFoto(archivo, datos) {
  foto = { archivo, datos };
  const vista = el("foto-vista");
  vista.src = datos;
  vista.hidden = false;
  el("foto-texto").textContent = "Cambiar la foto";
}
const comoTexto = (blob) => new Promise((resolver, fallar) => {
  const lector = new FileReader();
  lector.onload = () => resolver(lector.result);
  lector.onerror = fallar;
  lector.readAsDataURL(blob);
});
form.foto.addEventListener("change", async () => {
  el("foto-error").hidden = true;
  const archivo = form.foto.files[0];
  form.foto.value = "";
  if (!archivo) return;
  try {
    const reducida = await reducirFoto(archivo);
    ponerFoto(reducida, await comoTexto(reducida));
  } catch {
    mostrarAviso(el("foto-error"), "No hemos podido leer esa foto. Prueba con otra (JPG o PNG).", "error");
  }
});

// ---------- Email y móvil ----------
// Un email mal escrito deja a la persona sin avisos: si el final se parece a uno muy usado, se pregunta.
// Se compara aquí, en el móvil; no se envía a ningún sitio.
const FINALES_EMAIL = ["gmail.com", "hotmail.com", "hotmail.es", "outlook.com", "outlook.es", "yahoo.com", "yahoo.es", "icloud.com", "live.com", "telefonica.net", "protonmail.com"];
const FINALES_BUENOS = new Set([...FINALES_EMAIL, "mail.com", "email.com", "ymail.com", "gmx.com", "gmx.es", "live.es", "msn.com", "me.com", "mac.com", "proton.me", "googlemail.com", "yahoo.fr", "yahoo.it", "hotmail.fr", "hotmail.it"]);
function diferencia(a, b) {   // letras de más, de menos, cambiadas o bailadas
  const t = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) t[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    t[i][j] = Math.min(t[i - 1][j] + 1, t[i][j - 1] + 1, t[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) t[i][j] = Math.min(t[i][j], t[i - 2][j - 2] + 1);
  }
  return t[a.length][b.length];
}
function emailCorregido(email) {
  const corte = email.lastIndexOf("@");
  const final = email.slice(corte + 1).toLowerCase();
  if (corte < 1 || !final || FINALES_BUENOS.has(final)) return null;
  const [mejor, letras] = FINALES_EMAIL.map((f) => [f, diferencia(final, f)]).sort((a, b) => a[1] - b[1])[0];
  if (letras <= (mejor.length > 9 ? 2 : 1)) return email.slice(0, corte + 1) + mejor;
  if (/\.(con|cmo|vom|ocm|comm)$/.test(final)) return email.replace(/\.[a-z]+$/i, ".com");
  return null;
}
let emailAceptado = "";   // «No, está bien»: no volver a preguntar por el mismo
function revisarEmail() {
  const email = form.email.value.trim();
  const mejor = email !== emailAceptado ? emailCorregido(email) : null;
  el("email-sugerencia").hidden = !mejor;
  if (mejor) el("email-corregido").textContent = mejor;
  return !mejor;
}
// Un momento después: si aparece justo al pulsar «Empezar la búsqueda», mueve el botón y se pierde el toque
form.email.addEventListener("change", () => setTimeout(() => { if (!buscando) revisarEmail(); }, 300));
form.email.addEventListener("input", () => { el("email-sugerencia").hidden = true; });
el("email-corregir").addEventListener("click", () => {
  form.email.value = el("email-corregido").textContent;
  el("email-sugerencia").hidden = true;
});
el("email-dejar").addEventListener("click", () => {
  emailAceptado = form.email.value.trim();
  el("email-sugerencia").hidden = true;
});
function pintarOpcionTelefono() { el("opcion-telefono").hidden = !form.telefono.value.trim(); }
form.telefono.addEventListener("input", () => { el("telefono-error").hidden = true; pintarOpcionTelefono(); });
pintarOpcionTelefono();

// ---------- Empezar a buscarla ----------
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (buscando) return;
  buscando = true;
  revisionLugar++;
  const boton = form.querySelector("button[type=submit]");
  boton.disabled = true;
  document.getElementById("perdida-ubicacion").disabled = true;
  form.sin_lugar.disabled = true;
  aviso.hidden = true;
  form.setAttribute("aria-busy", "true");
  el("empezar-texto").textContent = "Empezando la búsqueda…";
  // Lo que se envía es lo que se ve: nada cambia mientras tanto
  const campos = [...form.querySelectorAll("input, select, textarea, button")].filter((c) => !c.disabled);
  try {
    const enviando = empezarBusqueda();
    campos.forEach((c) => { c.disabled = true; });
    await enviando;
  } catch (error) {
    // Cada error, junto a lo que hay que arreglar
    const caja = error.donde ? el(error.donde) : aviso;
    if (error.message) mostrarAviso(caja, error.propio ? error.message : traducirError(error), "error");
    caja.scrollIntoView({ block: "center" });
  } finally {
    buscando = false;
    form.removeAttribute("aria-busy");
    campos.forEach((c) => { c.disabled = false; });
    el("empezar-texto").textContent = "Empezar la búsqueda";
    boton.disabled = false;
    form.sin_lugar.disabled = false;
    document.getElementById("perdida-ubicacion").disabled = !mapa;
  }
});

// Un error con nuestro propio texto (no hace falta traducirlo)
// donde: el recuadro en el que se enseña. Sin él, encima del botón.
function propio(texto, donde) {
  const error = new Error(texto);
  error.propio = true;
  error.donde = donde;
  return error;
}

async function empezarBusqueda() {
  const p = lugarParaBusqueda();
  const avisarComunidad = form.avisar_comunidad.checked && !!p;
  const email = form.email.value.trim();
  const telefono = form.telefono.value.trim();
  if (telefono && !telefonoParaWhatsApp(telefono)) {   // js/conexion.js
    throw propio("Revisa el móvil: parece que le falta algún número.", "telefono-error");
  }
  if (!conCuenta && !revisarEmail()) throw propio("", "email-sugerencia");
  if (conCuenta) return empezarEnMiCuenta(p, avisarComunidad, telefono);

  // 1. Cuenta provisional (o la que ya se abrió en un intento anterior)
  let { data: { session } } = await bd.auth.getSession();
  if (!session) {
    const { data, error } = await bd.auth.signInAnonymously({
      options: { data: { acepta_privacidad_en: new Date().toISOString() } },
    });
    if (error) throw error;
    session = data.session;
  }
  const usuario = session.user;
  if (!usuario.is_anonymous) {   // ha confirmado su email entre dos intentos: ya es una cuenta normal
    conCuenta = usuario;
    el("hecho-confirmar").hidden = true;
    return empezarEnMiCuenta(p, avisarComunidad, telefono);
  }
  const {data: existente,error: consultaError} = await bd.from("mascotas").select("*").limit(1).maybeSingle();
  if (consultaError) throw consultaError;
  if (existente) {
    if (existente.modo_perdida && existente.id === idSolicitudBusqueda) return mostrarHecho(existente,usuario.new_email || email,telefono);
    return mostrarCuentaExistente(false);
  }

  // 2. Email: Supabase manda el enlace para confirmarlo
  if ((usuario.new_email || "") !== email) {
    const { error } = await bd.auth.updateUser({ email }, { emailRedirectTo: location.origin + "/mi-cuenta.html" });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) {
        // No hay mascota en esta sesión provisional. Desvincularla antes de
        // abrir el acceso normal; en caso de fallo no fingir que se cerró.
        const salida = await bd.auth.signOut({scope:"local"});
        if (salida.error) throw propio("Ese email ya tiene cuenta, pero no hemos podido cerrar esta sesión provisional. Reintenta.");
        idSolicitudBusqueda = null;
        return mostrarCuentaExistente(true);
      }
      throw error;
    }
  }

  // 3. Su móvil (en su perfil, como en Mi cuenta)
  if (telefono) {
    const { error } = await bd.from("propietarios").update({ telefono }).eq("id", usuario.id);
    if (error) throw error;
  }

  // 4. Un ID estable y una RPC atómica: nunca escribir sobre una ficha preexistente.
  const id = idSolicitudBusqueda ||= crypto.randomUUID();
  const fotos = await subirFoto(usuario.id, id);
  const {data:m,error} = await bd.rpc("crear_busqueda_provisional_v2",{
    p_id:id,p_nombre:form.nombre.value.trim(),p_especie:form.especie.value,p_fotos:fotos,
    p_telefono_placa:form.ensenar_telefono.checked && telefono ? "perdida" : "nunca",
    p_latitud:p ? redondear(p.lat) : null,p_longitud:p ? redondear(p.lng) : null,
    p_avisar:avisarComunidad,p_mensaje:form.mensaje.value.trim() || null
  });
  if (error) throw error;
  if (!m?.id) throw propio("No hemos podido confirmar la búsqueda. Reintenta.");
  if (!m.modo_perdida) return mostrarCuentaExistente(false);

  cambiosGuardados(form);   // js/app.js
  mostrarHecho(m, email, telefono, await difusionPendiente(m));
}

async function subirFoto(usuarioId, id) {
  const foto = fotoActual();   // la misma de principio a fin, aunque tarde en subir
  if (foto && !foto.ruta) {
    const ruta = usuarioId + "/" + id + "/" + crypto.randomUUID() + ".jpg";
    const { error } = await bd.storage.from("fotos-mascotas").upload(ruta, foto.archivo, { contentType: "image/jpeg" });
    if (error) throw error;
    foto.ruta = ruta;
  }
  return foto ? [{ ruta: foto.ruta, perfil: true, tipo: "mascota", descripcion: "", visibilidad: "todos" }] : [];
}

// Con su cuenta abierta: la mascota nueva se guarda y empieza su búsqueda, como desde Mi cuenta.
// Si la búsqueda falla después de guardarla, al volver a pulsar no se crea otra ficha.
async function empezarEnMiCuenta(p, avisarComunidad, telefono) {
  if (telefono) {
    const { error } = await bd.from("propietarios").update({ telefono }).eq("id", conCuenta.id);
    if (error) throw error;
  }
  const id = idSolicitudBusqueda ||= crypto.randomUUID();
  const { data: ya, error: errorYa } = await bd.from("mascotas").select("id").eq("id", id).maybeSingle();
  if (errorYa) throw errorYa;
  const ficha = { nombre: form.nombre.value.trim(), especie: form.especie.value, fotos: await subirFoto(conCuenta.id, id),
    telefono_en_placa: form.ensenar_telefono.checked && telefono ? "perdida" : "nunca" };
  if (!ya) {
    const { error } = await bd.from("mascotas").insert({ id, ...ficha });
    if (error) throw error;
  }
  const { data: m, error } = await bd.from("mascotas").update({ ...(ya ? ficha : {}), modo_perdida: true,
    busqueda_latitud: p ? redondear(p.lat) : null, busqueda_longitud: p ? redondear(p.lng) : null,
    avisar_comunidad: avisarComunidad, mensaje_perdida: form.mensaje.value.trim() || null }).eq("id", id).select("*").single();
  if (error) throw error;
  cambiosGuardados(form);
  mostrarHecho(m, "", telefono, await difusionPendiente(m));
}

const difusionPendiente = async (m) => (await solicitudesComunidad([m]).catch(() => new Map())).get(m.id) === "pendiente";   // js/conexion.js

function mostrarCuentaExistente(emailRegistrado) {
  if (emailRegistrado) guardarBorrador();
  cambiosGuardados(form);
  document.getElementById("paso-pedir").hidden = true;
  document.getElementById("paso-cuenta-existente").hidden = false;
  document.getElementById("cuenta-existente-titulo").textContent = emailRegistrado ? "Ya tienes una cuenta" : "Continúa desde tu cuenta";
  document.getElementById("cuenta-existente-texto").textContent = emailRegistrado
    ? "Entra y seguimos por donde ibas: hemos guardado lo que has escrito."
    : "Tu cuenta ya tiene una mascota. No cambiaremos su ficha. Confirma tu email para añadir otra o gestiona la búsqueda desde tu cuenta.";
  const enlace = document.getElementById("cuenta-existente-enlace");
  enlace.href = emailRegistrado ? "entrar.html?volver=perdida.html" : "mi-cuenta.html";
  enlace.textContent = emailRegistrado ? "Entrar y seguir" : "Ir a mi cuenta";
  window.scrollTo(0,0);
}

// ---------- Pantalla final ----------
let zonaCartel = null;
function mostrarHecho(m, email, telefono = null, pendiente = false) {
  olvidarBorrador();
  mascotaLista = m;
  document.getElementById("paso-pedir").hidden = true;
  document.getElementById("paso-hecho").hidden = false;
  document.querySelectorAll(".perdida-nombre").forEach((el) => (el.textContent = m.nombre));
  document.getElementById("hecho-email").textContent = email;
  document.getElementById("hecho-texto").textContent =
    "Comparte su ficha en tus grupos y redes: es lo que más ayuda ahora." +
    (pendiente ? " " + COMUNIDAD_PENDIENTE
      : m.avisar_comunidad ? " Si hay miembros de la Comunidad cerca, les avisaremos." : "");
  window.scrollTo(0, 0);
  zonaCartel = prepararZonaCartel(m, document.getElementById("cartel-zona"));   // js/buscar-direccion.js
  if (telefono !== null) return;
  // Vuelve a la página más tarde: el móvil lo leemos de su perfil para el cartel
  bd.from("propietarios").select("telefono").maybeSingle().then(({ data }) => {
    if (data) mascotaLista._telefono = data.telefono;
  });
}

function enlaceFicha() {
  return location.origin + "/p/" + (mascotaLista.codigo_compartir || mascotaLista.codigo_placa) + "?desde=compartir";
}

document.getElementById("boton-compartir").addEventListener("click", async () => {
  const m = mascotaLista;
  const texto = "¿Has visto a " + m.nombre + "? Se ha perdido. Si tienes alguna pista, avisa desde aquí:";
  if (navigator.share) {
    try { await navigator.share({ title: "Se ha perdido " + m.nombre, text: texto, url: enlaceFicha() }); } catch { /* cancelado */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(texto + " " + enlaceFicha());
    mostrarAviso(el("compartir-aviso"), "Enlace copiado. Pégalo en tus grupos y redes.");
  } catch {
    prompt("Copia este enlace:", enlaceFicha());
  }
});

document.getElementById("boton-cartel").addEventListener("click", async (e) => {
  const boton = e.currentTarget;
  const m = mascotaLista;
  boton.disabled = true;
  el("cartel-aviso").hidden = true;
  el("cartel-texto").textContent = "Preparando el cartel…";
  try {
    const perfil = fotoDePerfil(m.fotos);   // js/especies.js
    let enlace = null;
    if (perfil && ["todos","busqueda"].includes(perfil.visibilidad)) {
      enlace = (await enlacesDeFotos([perfil.ruta]))[perfil.ruta] || null;   // js/conexion.js
    }
    let telefono = m._telefono ?? form.telefono.value.trim();
    if (m.telefono_en_placa === "nunca") telefono = null;
    await zonaCartel.lista;
    zonaCartel.guardar();
    await pdfCartelBusqueda({ mascota: m, telefono: telefono || null, foto: enlace,
      lugar: document.getElementById("cartel-zona").value.trim() });   // js/pdfs.js
  } catch(error) {
    mostrarAviso(el("cartel-aviso"),error?.message === "CARTEL_TEXTO_NO_COMPATIBLE"
      ? "El cartel no admite algunos caracteres del texto. No hemos creado un cartel incorrecto. Revisa el nombre y el mensaje."
      : error?.message === "CARTEL_TEXTO_LARGO"
      ? "El mensaje o las señas son demasiado largos para el cartel. Acórtalos sin quitar información importante y vuelve a descargarlo."
      : "No hemos podido crear el cartel. Comprueba tu conexión y vuelve a pulsar el botón.","error");
  } finally {
    boton.disabled = false;
    el("cartel-texto").textContent = "Descargar el cartel (PDF)";
  }
});

// «¿No es tu email? Cámbialo»: manda el enlace a la dirección corregida
el("cambiar-email").addEventListener("click", () => {
  el("cambiar-email").hidden = true;
  el("cambiar-email-caja").hidden = false;
  el("hecho-confirmar").email.value = el("hecho-email").textContent;
  el("hecho-confirmar").email.focus();
});
el("hecho-confirmar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = e.target.querySelector("button[type=submit]");
  const caja = el("cambiar-email-aviso");
  const email = e.target.email.value.trim();
  boton.disabled = true;
  caja.hidden = true;
  try {
    const { error } = await bd.auth.updateUser({ email }, { emailRedirectTo: location.origin + "/mi-cuenta.html" });
    if (error) throw error;
    el("hecho-email").textContent = email;
    el("cambiar-email-caja").hidden = true;
    el("cambiar-email").hidden = false;
    mostrarAviso(caja, "Enviado. Mira tu correo (y la carpeta de spam).");
  } catch (error) {
    mostrarAviso(caja, /already|registered|exists/i.test(error?.message || "") ? "Ese email ya tiene cuenta. Escribe otro." : traducirError(error), "error");
  } finally { boton.disabled = false; }
});
