/*
  perdida.js: «He perdido a mi mascota» sin tener cuenta (perdida.html).

  Al pulsar «Empezar la búsqueda»:
   1. Se abre una cuenta provisional (sesión anónima de Supabase; SQL 26 la limita a una mascota).
   2. Se pide confirmar el email (Supabase manda la plantilla «Change email address»).
   3. Se guarda el móvil, se sube la foto y se crea la ficha.
   4. Se activa el modo búsqueda: la Comunidad recibe el aviso (si se marcó) igual que desde Mi cuenta.
  Si algo falla a medias, al volver a pulsar se sigue desde donde se quedó (misma cuenta provisional).
*/

const form = document.getElementById("form-perdida");
const aviso = document.getElementById("aviso");
const CENTRO_ESPANA = [40.4168, -3.7038];
const redondear = (x) => Math.round(x * 1e5) / 1e5;
let mapa = null;
let punto = null;
let foto = null;        // { archivo (jpg reducido), vista (url para enseñarla) }
let mascotaLista = null; // la mascota creada (para la pantalla final)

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
  if (!usuario.is_anonymous) { location.replace("mi-cuenta.html"); return; }   // cuenta normal: desde Mi cuenta
  // Cuenta provisional que ya empezó: si su mascota ya está en búsqueda, enseñamos la pantalla final
  const { data: m } = await bd.from("mascotas").select("*").limit(1).maybeSingle();
  if (m && m.modo_perdida) return mostrarHecho(m, usuario.new_email || usuario.email || "");
  prepararMapa();
})();

// ---------- Mapa ----------
async function prepararMapa() {
  try {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/js/leaflet/leaflet.css";
    document.head.append(css);
    await cargarScript("/js/leaflet/leaflet.js");   // cargarScript está en js/pdfs.js
  } catch { return; }   // sin mapa se puede seguir: se busca sin zona
  mapa = L.map("perdida-mapa", { scrollWheelZoom: false }).setView(CENTRO_ESPANA, 5);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  const pin = document.createElement("span");
  pin.className = "pin-vecinos i i-solo i-ubicacion";
  punto = L.marker(CENTRO_ESPANA, {
    draggable: true, autoPan: true,
    icon: L.divIcon({ html: pin, className: "", iconSize: [36, 36], iconAnchor: [18, 34] }),
  }).addTo(mapa);
  mapa.on("click", (e) => { punto.setLatLng(e.latlng); punto.movido = true; });
  punto.on("dragend", () => (punto.movido = true));
  ponerEnMiUbicacion(true);
}

async function ponerEnMiUbicacion(silencioso) {
  const u = await pedirUbicacion();   // js/conexion.js
  if (!u || !mapa) {
    if (!silencioso) mostrarAviso(aviso, "No hemos podido saber dónde estás. Mueve el punto en el mapa.", "error");
    return;
  }
  mapa.setView([u.latitud, u.longitud], 16);
  punto.setLatLng([u.latitud, u.longitud]);
  punto.movido = true;
}
document.getElementById("perdida-ubicacion").addEventListener("click", () => ponerEnMiUbicacion(false));

// «No sé por dónde se ha perdido»: se esconde el mapa y no se puede avisar a la Comunidad
form.sin_lugar.addEventListener("change", () => {
  const sinLugar = form.sin_lugar.checked;
  document.getElementById("perdida-donde").hidden = sinLugar;
  form.avisar_comunidad.checked = !sinLugar;
  form.avisar_comunidad.disabled = sinLugar;
  if (!sinLugar && mapa) setTimeout(() => mapa.invalidateSize(), 50);
});

// ---------- Foto ----------
function reducirFoto(archivo) {
  return new Promise((resolver, fallar) => {
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
      const lienzo = document.createElement("canvas");
      lienzo.width = Math.round(img.width * escala);
      lienzo.height = Math.round(img.height * escala);
      lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
      URL.revokeObjectURL(img.src);
      lienzo.toBlob((blob) => (blob ? resolver(blob) : fallar()), "image/jpeg", 0.85);
    };
    img.onerror = () => fallar();
    img.src = URL.createObjectURL(archivo);
  });
}
form.foto.addEventListener("change", async () => {
  const archivo = form.foto.files[0];
  form.foto.value = "";
  if (!archivo) return;
  try {
    const reducida = await reducirFoto(archivo);
    foto = { archivo: reducida, vista: URL.createObjectURL(reducida) };
    const vista = document.getElementById("foto-vista");
    vista.src = foto.vista;
    vista.hidden = false;
    document.getElementById("foto-texto").textContent = "Cambiar la foto";
  } catch {
    mostrarAviso(aviso, "No hemos podido leer esa foto. Prueba con otra (JPG o PNG).", "error");
  }
});

// ---------- Empezar a buscarla ----------
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = form.querySelector("button[type=submit]");
  boton.disabled = true;
  aviso.hidden = true;
  try {
    await empezarBusqueda();
  } catch (error) {
    mostrarAviso(aviso, error.propio ? error.message : traducirError(error), "error");
  } finally {
    boton.disabled = false;
  }
});

// Un error con nuestro propio texto (no hace falta traducirlo)
function propio(texto) {
  const error = new Error(texto);
  error.propio = true;
  return error;
}

async function empezarBusqueda() {
  if (!form.sin_lugar.checked && mapa && !punto.movido) {
    throw propio("Marca en el mapa dónde viste a tu mascota por última vez, o activa «No sé por dónde se ha perdido».");
  }
  const email = form.email.value.trim();
  const telefono = form.telefono.value.trim();
  if (form.ensenar_telefono.checked && telefono && !telefonoParaWhatsApp(telefono)) {   // js/conexion.js
    form.telefono.focus();
    throw propio("Revisa el móvil: parece que le falta algún número.");
  }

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

  // 2. Email: Supabase manda el enlace para confirmarlo
  if ((usuario.new_email || "") !== email) {
    const { error } = await bd.auth.updateUser({ email }, { emailRedirectTo: location.origin + "/mi-cuenta.html" });
    if (error) {
      if (/already|registered|exists/i.test(error.message)) {
        throw propio("Ese email ya tiene cuenta en AlertaPatas. Entra con él y pulsa «Se ha perdido» en la ficha de tu mascota.");
      }
      throw error;
    }
  }

  // 3. Su móvil (en su perfil, como en Mi cuenta)
  if (telefono) {
    const { error } = await bd.from("propietarios").update({ telefono }).eq("id", usuario.id);
    if (error) throw error;
  }

  // 4. La ficha (si ya se creó en un intento anterior, se reutiliza)
  const { data: yaCreada } = await bd.from("mascotas").select("id, fotos").limit(1).maybeSingle();
  const id = yaCreada ? yaCreada.id : crypto.randomUUID();
  let fotos = yaCreada ? yaCreada.fotos || [] : [];
  if (foto && !foto.ruta) {
    const ruta = usuario.id + "/" + id + "/" + crypto.randomUUID() + ".jpg";
    const { error } = await bd.storage.from("fotos-mascotas").upload(ruta, foto.archivo, { contentType: "image/jpeg" });
    if (error) throw error;
    foto.ruta = ruta;
    fotos = [{ ruta, perfil: true, tipo: "mascota", descripcion: "", visibilidad: "todos" }];
  }
  const ficha = {
    nombre: form.nombre.value.trim(),
    especie: form.especie.value,
    fotos,
    telefono_en_placa: form.ensenar_telefono.checked && telefono ? "perdida" : "nunca",
  };
  const { error: errorFicha } = yaCreada
    ? await bd.from("mascotas").update(ficha).eq("id", id)
    : await bd.from("mascotas").insert({ ...ficha, id });
  if (errorFicha) throw errorFicha;

  // 5. Modo búsqueda (después de crearla: así se avisa a la Comunidad igual que desde Mi cuenta)
  const sinLugar = form.sin_lugar.checked || !punto || !punto.movido;
  const p = sinLugar ? null : punto.getLatLng();
  const { data: m, error } = await bd.from("mascotas").update({
    modo_perdida: true,
    busqueda_latitud: p ? redondear(p.lat) : null,
    busqueda_longitud: p ? redondear(p.lng) : null,
    avisar_comunidad: form.avisar_comunidad.checked && !sinLugar,
    mensaje_perdida: form.mensaje.value.trim() || null,
  }).eq("id", id).select("*").single();
  if (error) throw error;

  cambiosGuardados(form);   // js/app.js
  mostrarHecho(m, email, telefono);
}

// ---------- Pantalla final ----------
function mostrarHecho(m, email, telefono = null) {
  mascotaLista = m;
  document.getElementById("paso-pedir").hidden = true;
  document.getElementById("paso-hecho").hidden = false;
  document.querySelectorAll(".perdida-nombre").forEach((el) => (el.textContent = m.nombre));
  document.getElementById("hecho-email").textContent = email;
  document.getElementById("hecho-texto").textContent =
    (m.avisar_comunidad ? "Estamos avisando a la Comunidad AlertaPatas de la zona. " : "") +
    "Ahora comparte su ficha en tus grupos y redes: quien vea a " + m.nombre + " podrá avisarte al momento" +
    (m.telefono_en_placa === "perdida" ? " o llamarte." : ".");
  window.scrollTo(0, 0);
  if (telefono !== null) return;
  // Vuelve a la página más tarde: el móvil lo leemos de su perfil para el cartel
  bd.from("propietarios").select("telefono").maybeSingle().then(({ data }) => {
    if (data) mascotaLista._telefono = data.telefono;
  });
}

function enlaceFicha() {
  return location.origin + "/p/" + mascotaLista.codigo_placa + "?desde=compartir";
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
    mostrarAviso(aviso, "Enlace copiado. Pégalo en tus grupos y redes.");
    document.getElementById("paso-hecho").append(aviso);
  } catch {
    prompt("Copia este enlace:", enlaceFicha());
  }
});

document.getElementById("boton-cartel").addEventListener("click", async (e) => {
  const boton = e.currentTarget;
  const m = mascotaLista;
  boton.disabled = true;
  try {
    const perfil = fotoDePerfil(m.fotos);   // js/especies.js
    let enlace = null;
    if (perfil) {
      const { data } = await bd.storage.from("fotos-mascotas").createSignedUrl(perfil.ruta, 3600);
      enlace = data ? data.signedUrl : null;
    }
    let telefono = m._telefono ?? form.telefono.value.trim();
    if (m.telefono_en_placa === "nunca") telefono = null;
    await pdfCartelBusqueda({ mascota: m, telefono: telefono || null, foto: enlace });   // js/pdfs.js
  } finally {
    boton.disabled = false;
  }
});
