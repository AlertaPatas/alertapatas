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
let idSolicitudBusqueda = null;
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
  const { data: m, error } = await bd.from("mascotas").select("*").limit(1).maybeSingle();
  if (error) {
    mostrarAviso(aviso,"No hemos podido comprobar si ya tienes una mascota. Recarga antes de continuar.","error");
    prepararMapa();
    return;
  }
  if (m && m.modo_perdida) return mostrarHecho(m, usuario.new_email || usuario.email || "");
  if (m) return mostrarCuentaExistente(false);
  prepararMapa();
})();

// ---------- Mapa ----------
let revisionLugar = 0, buscando = false;
function estadoLugar(texto) {
  document.getElementById("perdida-estado-mapa").textContent = texto;
}
function confirmarLugar() {
  if (buscando || form.sin_lugar.checked || !punto) return;
  revisionLugar++;
  punto.movido = true;
  estadoLugar("Zona seleccionada. Puedes cambiarla antes de guardar.");
}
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
      punto.setLatLng(e.latlng); confirmarLugar();
    });
    punto.on("dragend", confirmarLugar);
    // El centro inicial es solo una referencia. No pedir GPS automáticamente.
    estadoLugar("Elige el lugar aproximado en el mapa. No se usará tu ubicación sin que pulses el botón.");
    document.getElementById("perdida-ubicacion").disabled = buscando;
  } catch {
    mapa = punto = null;
    estadoLugar("No hemos podido cargar el mapa. Puedes continuar eligiendo «No sé por dónde se ha perdido».");
  }
}

async function ponerEnMiUbicacion() {
  if (!mapa || !punto || buscando || form.sin_lugar.checked) return;
  const revision = ++revisionLugar;
  const boton = document.getElementById("perdida-ubicacion");
  boton.disabled = true;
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
document.getElementById("perdida-ubicacion").addEventListener("click", ponerEnMiUbicacion);

// Lo que ha elegido la persona sobre avisar a la Comunidad. Se guarda aparte de la casilla:
// sin lugar no se puede avisar, pero al volver a indicarlo se respeta su elección.
let quiereComunidad = form.avisar_comunidad.checked;
form.avisar_comunidad.addEventListener("change", () => { quiereComunidad = form.avisar_comunidad.checked; });

// «No sé por dónde se ha perdido»: se esconde el mapa y no se puede avisar a la Comunidad
form.sin_lugar.addEventListener("change", () => {
  revisionLugar++;
  const sinLugar = form.sin_lugar.checked;
  document.getElementById("perdida-donde").hidden = sinLugar;
  form.avisar_comunidad.checked = !sinLugar && quiereComunidad;
  form.avisar_comunidad.disabled = sinLugar;
  if (!sinLugar && mapa) setTimeout(() => mapa.invalidateSize(), 50);
});

// Capturar la elección de ubicación antes de cualquier operación de red.
function lugarParaBusqueda() {
  if (form.sin_lugar.checked) return null;
  if (!mapa || !punto || !punto.movido) throw propio("Marca en el mapa dónde viste a tu mascota por última vez, o activa «No sé por dónde se ha perdido».");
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
  if (buscando) return;
  buscando = true;
  revisionLugar++;
  const boton = form.querySelector("button[type=submit]");
  boton.disabled = true;
  document.getElementById("perdida-ubicacion").disabled = true;
  form.sin_lugar.disabled = true;
  aviso.hidden = true;
  try {
    await empezarBusqueda();
  } catch (error) {
    mostrarAviso(aviso, error.propio ? error.message : traducirError(error), "error");
  } finally {
    buscando = false;
    boton.disabled = false;
    form.sin_lugar.disabled = false;
    document.getElementById("perdida-ubicacion").disabled = !mapa;
  }
});

// Un error con nuestro propio texto (no hace falta traducirlo)
function propio(texto) {
  const error = new Error(texto);
  error.propio = true;
  return error;
}

async function empezarBusqueda() {
  const p = lugarParaBusqueda();
  const avisarComunidad = form.avisar_comunidad.checked && !!p;
  const email = form.email.value.trim();
  const telefono = form.telefono.value.trim();
  if (telefono && !telefonoParaWhatsApp(telefono)) {   // js/conexion.js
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
  if (!usuario.is_anonymous) return mostrarCuentaExistente(false);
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
  let fotos = [];
  if (foto && !foto.ruta) {
    const ruta = usuario.id + "/" + id + "/" + crypto.randomUUID() + ".jpg";
    const { error } = await bd.storage.from("fotos-mascotas").upload(ruta,foto.archivo,{contentType:"image/jpeg"});
    if (error) throw error;
    foto.ruta = ruta;
  }
  if (foto?.ruta) fotos = [{ruta:foto.ruta,perfil:true,tipo:"mascota",descripcion:"",visibilidad:"todos"}];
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
  mostrarHecho(m, email, telefono);
}

function mostrarCuentaExistente(emailRegistrado) {
  cambiosGuardados(form);
  document.getElementById("paso-pedir").hidden = true;
  document.getElementById("paso-cuenta-existente").hidden = false;
  document.getElementById("cuenta-existente-titulo").textContent = emailRegistrado ? "Ya tienes una cuenta" : "Continúa desde tu cuenta";
  document.getElementById("cuenta-existente-texto").textContent = emailRegistrado
    ? "Entra con tu email y activa la búsqueda desde la ficha de tu mascota."
    : "Tu cuenta ya tiene una mascota. No cambiaremos su ficha. Confirma tu email para añadir otra o gestiona la búsqueda desde tu cuenta.";
  const enlace = document.getElementById("cuenta-existente-enlace");
  enlace.href = emailRegistrado ? "entrar.html?volver=mi-cuenta.html" : "mi-cuenta.html";
  enlace.textContent = emailRegistrado ? "Entrar en mi cuenta" : "Ir a mi cuenta";
  window.scrollTo(0,0);
}

// ---------- Pantalla final ----------
function mostrarHecho(m, email, telefono = null) {
  mascotaLista = m;
  document.getElementById("paso-pedir").hidden = true;
  document.getElementById("paso-hecho").hidden = false;
  document.querySelectorAll(".perdida-nombre").forEach((el) => (el.textContent = m.nombre));
  document.getElementById("hecho-email").textContent = email;
  document.getElementById("hecho-texto").textContent =
    (m.avisar_comunidad ? "Avisamos a la Comunidad de la zona. " : "") +
    "Ahora comparte su ficha en tus grupos y redes: quien vea a " + m.nombre + " podrá avisarte al momento.";
  window.scrollTo(0, 0);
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
    if (perfil && ["todos","busqueda"].includes(perfil.visibilidad)) {
      const { data } = await bd.storage.from("fotos-mascotas").createSignedUrl(perfil.ruta, 3600);
      enlace = data ? data.signedUrl : null;
    }
    let telefono = m._telefono ?? form.telefono.value.trim();
    if (m.telefono_en_placa === "nunca") telefono = null;
    await pdfCartelBusqueda({ mascota: m, telefono: telefono || null, foto: enlace,
      lugar: document.getElementById("cartel-zona").value.trim() });   // js/pdfs.js
  } catch(error) {
    mostrarAviso(aviso,error?.message === "CARTEL_TEXTO_NO_COMPATIBLE"
      ? "El cartel no admite algunos caracteres del texto. No hemos creado un cartel incorrecto. Revisa el nombre y el mensaje."
      : error?.message === "CARTEL_TEXTO_LARGO"
      ? "El mensaje o las señas son demasiado largos para el cartel. Acórtalos sin quitar información importante y vuelve a descargarlo."
      : "No hemos podido crear el cartel. Pulsa Cartel para reintentar.","error");
  } finally {
    boton.disabled = false;
  }
});
