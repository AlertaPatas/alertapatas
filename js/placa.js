/*
  placa.js: lo que hace placa.html (la página del QR del collar)
  1. Lee el código de la dirección y pide a la base de datos lo que se puede enseñar
  2. Si está en modo perdida, avisa al dueño de que alguien ha escaneado la placa
  3. Botón "He encontrado a [nombre]" → formulario con mensaje, teléfono y ubicación
*/
const aviso = document.getElementById("aviso");
const codigo = codigoDeLaDireccion();
let ficha = null;

const NOMBRES_DATOS = {
  sexo: "Sexo", raza: "Raza", fecha_nacimiento: "Fecha de nacimiento", senas: "Cómo reconocerme",
  alergias: "Alergias", veterinario_nombre: "Mi veterinario", veterinario_telefono: "Teléfono del veterinario",
  dieta: "Comida", cuidados: "Cuidados", medicacion: "Medicación", microchip: "Microchip",
};
const SEXOS = { macho: "Macho", hembra: "Hembra", desconocido: "No se sabe" };

async function empezar() {
  const data = await consultarQR("ver_placa", codigo);
  if (!data) {
    // Enlace compartido (no una placa): la familia ya ha terminado o retirado la búsqueda
    if (new URLSearchParams(location.search).has("desde")) {
      document.getElementById("no-existe-titulo").textContent = "Esta búsqueda ya no está disponible";
      document.getElementById("no-existe-texto").textContent = "Puede que la mascota ya esté en casa o que su familia haya dejado de compartirla.";
    }
    return;
  }
  ficha = data;
  pintar();
  // Si está perdida, el dueño recibe un aviso de que alguien ha escaneado la placa.
  // Si se llega desde un enlace (alerta de la comunidad, compartir…) lleva "?desde=…"
  // y no es un escaneo de verdad: no avisamos.
  if (!new URLSearchParams(location.search).has("desde")) {
    bd.rpc("registrar_escaneo", { p_codigo: codigo }).then(() => {}); // (sin .then no se envía)
  }
}

// (desdeCuando está en js/conexion.js)
function pintar() {
  document.title = ficha.nombre + " · AlertaPatas";
  document.getElementById("contenido").hidden = false;
  document.getElementById("nombre").textContent = ficha.nombre;
  document.querySelectorAll(".nombre-mascota").forEach((el) => (el.textContent = ficha.nombre));
  document.getElementById("emoji-especie").textContent = emojiDeEspecie(ficha.especie);

  // Modo perdida
  if (ficha.modo_perdida) {
    document.getElementById("banda-perdida").hidden = false;
    document.querySelector(".publica").classList.add("publica--busqueda");   // foto grande para reconocerla
    document.getElementById("bloque-denuncia").hidden = false;
    if (ficha.perdida_desde) {
      document.getElementById("perdida-desde").textContent = " " + desdeCuando(ficha.perdida_desde);
    }
    if (ficha.mensaje_perdida) {
      const m = document.getElementById("mensaje-perdida");
      m.textContent = ficha.mensaje_perdida;
      m.hidden = false;
    }
    if (ficha.zona) pintarZona(ficha.zona);
    else document.getElementById("zona-desconocida").hidden = false;
  }

  // La cuidaba un contacto de confianza cuando se perdió y es quien la busca (SQL 91)
  if (ficha.la_busca_un_contacto) {
    const poner = (id, texto) => (document.getElementById(id).textContent = texto);
    poner("titulo-encontrado", "Avisa a quien cuida de " + ficha.nombre);
    poner("nota-telefono", "Para que quien cuida de " + ficha.nombre + " pueda ponerse en contacto contigo.");
    poner("nota-avisaremos", "Avisaremos a quien cuida de " + ficha.nombre + " y a su familia por email y con una notificación en el móvil.");
    poner("boton-avisar", "Enviar el aviso");
    poner("nota-datos", "Usaremos estos datos solo para pasárselos a quien cuida de " + ficha.nombre + " y a su familia.");
  }

  // Sin teléfono de la familia (enlace compartido, o no quiere enseñarlo): el móvil de quien
  // la encuentra es la forma más rápida de que contacten. Se pide (solo si está en búsqueda).
  const telefonoValido = telefonoParaWhatsApp(ficha.telefono);
  if (!telefonoValido && ficha.modo_perdida) {
    form.telefono.required = true;
    document.getElementById("etiqueta-telefono").textContent = "Tu móvil (obligatorio)";
    document.getElementById("nota-telefono").textContent = ficha.la_busca_un_contacto
      ? "Tu teléfono es necesario para que quien cuida de " + ficha.nombre + " pueda ponerse en contacto contigo."
      : "Tu teléfono es necesario para que su familia pueda ponerse en contacto contigo.";
    document.getElementById("nota-telefono").hidden = false;
    document.getElementById("nota-opcional").textContent = "Indica también dónde está o dónde la has visto.";
  }

  // Teléfono del dueño (solo si lo permite)
  if (telefonoValido) {
    document.getElementById("contacto-directo").hidden = false;
    document.getElementById("boton-encontrado").classList.add("boton--secundario");
    document.getElementById("boton-llamar").href = "tel:+" + telefonoValido;
    document.getElementById("boton-whatsapp").href = "https://wa.me/" + telefonoValido +
      "?text=" + encodeURIComponent("¡Hola! He encontrado a " + ficha.nombre + " gracias a su placa de AlertaPatas.");
    const familia = telefonoParaWhatsApp(ficha.telefono_titular);   // solo cuando salen los dos
    if (familia) {
      const llamar = document.getElementById("boton-llamar-familia");
      document.getElementById("boton-llamar").textContent = "Llamar a quien cuida de " + ficha.nombre;
      llamar.href = "tel:+" + familia;
      llamar.hidden = false;
      document.getElementById("contacto-directo").classList.add("contacto-publico--dos");
    }
  }

  // Datos visibles para todos
  const lista = document.getElementById("datos");
  ficha.datos.forEach(({ campo, valor }) => {
    let texto = valor;
    if (campo === "sexo") texto = SEXOS[valor] || valor;
    if (campo === "fecha_nacimiento") texto = new Date(valor).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
    const dd = document.createElement("dd");
    if (campo === "veterinario_telefono") {
      const a = document.createElement("a");
      a.href = "tel:" + valor.replace(/[^\d+]/g, "");
      a.className = "i i-telefono";
      a.textContent = valor;
      dd.append(a);
    } else {
      dd.textContent = texto;
    }
    const dt = document.createElement("dt");
    dt.textContent = NOMBRES_DATOS[campo] || campo;
    if (campo === "alergias") { dt.className = "importante"; dd.className = "importante"; }
    lista.append(dt, dd);
  });
  ficha.extras.forEach((e) => {
    const dt = document.createElement("dt"); dt.textContent = e.nombre;
    const dd = document.createElement("dd"); dd.textContent = e.valor;
    lista.append(dt, dd);
  });
  document.getElementById("bloque-datos").hidden = lista.children.length === 0;

  pintarFotos();
}

async function pintarFotos() {
  if (ficha.fotos.length === 0) return;
  const enlaces = await enlacesDeFotos(ficha.fotos.map((f) => f.ruta));   // js/conexion.js

  ficha.fotos.forEach((f, i) => {
    if (!enlaces[f.ruta]) return;
    if (f.principal) {   // la foto de perfil, grande y redonda arriba (ver_placa la marca como «principal»)
      const img = document.getElementById("foto-principal");
      img.addEventListener("error", () => {
        img.hidden = true;
        document.getElementById("emoji-especie").hidden = false;
      }, { once: true });
      img.src = enlaces[f.ruta];
      img.alt = "Foto de " + ficha.nombre;
      ampliable(img, ficha.nombre);   // js/visor-fotos.js
      img.hidden = false;
      document.getElementById("emoji-especie").hidden = true;
      return;
    }
    // Las imágenes adicionales, debajo, con lo que muestran («Medicina · Apoquel 16 mg»)
    const figura = document.createElement("figure");
    figura.className = "foto";
    const img = document.createElement("img");
    img.src = enlaces[f.ruta];
    img.alt = f.descripcion || "Foto de " + ficha.nombre;
    const pie = document.createElement("figcaption");
    pie.textContent = pieDeFoto(f);
    figura.append(ampliable(img, pie.textContent), pie);
    document.getElementById("otras-fotos").append(figura);
  });
}

// Mapa con un círculo en la zona aproximada (la red de vecinos llega aquí desde la alerta)
async function pintarZona(zona) {
  const caja = document.getElementById("zona-busqueda");
  caja.hidden = false;
  try {
    if (!window.L) {
      const css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "/js/leaflet/leaflet.css";
      document.head.append(css);
      await new Promise((ok, mal) => {
        const s = document.createElement("script");
        s.src = "/js/leaflet/leaflet.js";
        s.onload = ok; s.onerror = mal;
        document.head.append(s);
      });
    }
  } catch {
    caja.hidden = true;
    return;
  }
  const centro = [zona.latitud, zona.longitud];
  const mapa = L.map("zona-mapa", { scrollWheelZoom: false }).setView(centro, 14);
  capaDelMapa().addTo(mapa);
  const circulo = L.circle(centro, { radius: zona.radio_m || 500,
    color: "#e30613", fillColor: "#e30613", fillOpacity: 0.2, weight: 2 }).addTo(mapa);
  mapa.fitBounds(circulo.getBounds(), { padding: [20, 20] });
}

// ---------- "He encontrado a [nombre]" ----------
const form = document.getElementById("form-encontrado");
const botonEncontrado = document.getElementById("boton-encontrado");
botonEncontrado.addEventListener("click", () => {
  if (form.getAttribute("aria-busy") === "true") return;
  form.hidden = !form.hidden;
  botonEncontrado.setAttribute("aria-expanded", String(!form.hidden));
  if (form.hidden) { if (!form.avisoPendiente) aviso.hidden = true; return; }
  form.querySelector("h2").focus({ preventScroll: true });
  form.scrollIntoView({ block: "start", behavior: "auto" });
});

const enviarHallazgo = nuevoEnvioPublico("encontrada");
prepararAvisoPublico(form, aviso, ubicacion => enviarHallazgo({
  p_codigo: codigo,
  p_mensaje: form.mensaje.value.trim() || null,
  p_telefono: form.telefono.value.trim() || null,
  p_latitud: ubicacion ? ubicacion.latitud : null,
  p_longitud: ubicacion ? ubicacion.longitud : null,
}), () => {
  botonEncontrado.hidden = true;
}, {
  reintentoSeguro: true,
  validar: () => !form.mensaje.value.trim() && !form.telefono.value.trim() && !form.ubicacion.checked
    ? "Añade un mensaje, tu teléfono o comparte tu ubicación." : "",
  validarUbicacion: ubicacion => !ubicacion && !form.mensaje.value.trim() && !form.telefono.value.trim()
    ? "No hemos podido obtener tu ubicación. Añade un mensaje o tu teléfono para enviar el aviso." : ""
});

const formularioDenuncia = document.getElementById("form-denuncia");
formularioDenuncia.addEventListener("submit", async e => {
  e.preventDefault();
  const boton = formularioDenuncia.querySelector("button");
  const avisoDenuncia = document.getElementById("aviso-denuncia");
  const enlaces = document.getElementById("entrar-denuncia");
  if (boton.disabled) return;
  boton.disabled = true;
  enlaces.hidden = true;
  let registrada = false;
  try {
    const {data:sesion,error:errorSesion} = await bd.auth.getSession();
    if (errorSesion) throw errorSesion;
    if (!sesion?.session || sesion.session.user?.is_anonymous || !sesion.session.user?.email_confirmed_at) {
      document.getElementById("enlace-entrar-denuncia").href = "/entrar?volver=" + encodeURIComponent("placa.html?codigo=" + codigo + "&desde=denuncia");
      enlaces.hidden = false;
      mostrarAviso(avisoDenuncia,"Necesitas una cuenta con email confirmado para registrar la denuncia.","error");
      return;
    }
    const {data,error} = await bd.rpc("denunciar_busqueda_v2",{p_codigo:codigo,p_motivo:formularioDenuncia.motivo.value});
    if (error) throw error;
    if (data !== true) throw new Error("Respuesta incompleta");
    registrada = true;
    mostrarAviso(avisoDenuncia,"Denuncia registrada. Gracias por ayudarnos a revisar esta búsqueda.");
    formularioDenuncia.motivo.disabled = true;
  } catch(error) {
    mostrarAviso(avisoDenuncia,traducirError(error),"error");
    if (String(error?.message).includes("DENUNCIA_CONFIRMA_EMAIL")) enlaces.hidden = false;
  } finally { boton.disabled = registrada; }
});

empezar();
