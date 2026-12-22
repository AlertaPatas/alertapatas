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
  dieta: "Dieta", cuidados: "Cuidados", medicacion: "Medicación", microchip: "Microchip",
};
const SEXOS = { macho: "Macho", hembra: "Hembra", desconocido: "No se sabe" };

async function empezar() {
  const { data, error } = await bd.rpc("ver_placa", { p_codigo: codigo });
  document.getElementById("cargando").hidden = true;
  if (error || !data) {
    const caja = document.getElementById("no-existe");
    if (!(await mostrarSinActivar(codigo, caja))) caja.hidden = false;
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
    if (ficha.perdida_desde) {
      document.getElementById("perdida-desde").textContent = " " + desdeCuando(ficha.perdida_desde);
    }
    if (ficha.mensaje_perdida) {
      const m = document.getElementById("mensaje-perdida");
      m.textContent = ficha.mensaje_perdida;
      m.hidden = false;
    }
    if (ficha.zona) pintarZona(ficha.zona);
  }

  // Sin teléfono de la familia (enlace compartido, o no quiere enseñarlo): el móvil de quien
  // la encuentra es la forma más rápida de que contacten. Se pide (solo si está en búsqueda).
  if (!ficha.telefono && ficha.modo_perdida) {
    form.telefono.required = true;
    document.getElementById("nota-telefono").hidden = false;
    document.getElementById("nota-opcional").textContent = "Cuanta más información, antes se reencontrarán.";
  }

  // Teléfono del dueño (solo si lo permite)
  if (ficha.telefono) {
    document.getElementById("contacto-directo").hidden = false;
    document.getElementById("boton-llamar").href = "tel:" + ficha.telefono.replace(/[^\d+]/g, "");
    document.getElementById("boton-whatsapp").href = "https://wa.me/" + telefonoParaWhatsApp(ficha.telefono) +
      "?text=" + encodeURIComponent("¡Hola! He encontrado a " + ficha.nombre + " gracias a su placa de AlertaPatas.");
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
  const { data } = await bd.storage.from("fotos-mascotas").createSignedUrls(ficha.fotos.map((f) => f.ruta), 3600);
  if (!data) return;
  const enlaces = {};
  data.forEach((d) => { if (d.signedUrl) enlaces[d.path] = d.signedUrl; });

  ficha.fotos.forEach((f, i) => {
    if (!enlaces[f.ruta]) return;
    if (f.principal) {   // la foto de perfil, grande y redonda arriba (ver_placa la marca como «principal»)
      const img = document.getElementById("foto-principal");
      img.src = enlaces[f.ruta];
      img.alt = "Foto de " + ficha.nombre;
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
    figura.append(img, pie);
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
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(mapa);
  const circulo = L.circle(centro, { radius: zona.radio_m || 500,
    color: "#e30613", fillColor: "#e30613", fillOpacity: 0.2, weight: 2 }).addTo(mapa);
  mapa.fitBounds(circulo.getBounds(), { padding: [20, 20] });
}

// ---------- "He encontrado a [nombre]" ----------
const form = document.getElementById("form-encontrado");
document.getElementById("boton-encontrado").addEventListener("click", () => {
  form.hidden = false;
  form.scrollIntoView({ behavior: "smooth" });
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const movil = form.telefono.value.trim();
  if (movil && !telefonoParaWhatsApp(movil)) {   // js/conexion.js
    form.telefono.focus();
    return mostrarAviso(aviso, "Revisa tu móvil: parece que le falta algún número.", "error");
  }
  const boton = form.querySelector("button[type=submit]");
  boton.disabled = true;
  boton.textContent = form.ubicacion.checked ? "Buscando tu ubicación…" : "Enviando…";
  const ubicacion = form.ubicacion.checked ? await pedirUbicacion() : null;
  boton.textContent = "Enviando…";
  const { error } = await bd.rpc("avisar_encontrada", {
    p_codigo: codigo,
    p_mensaje: form.mensaje.value.trim() || null,
    p_telefono: form.telefono.value.trim() || null,
    p_latitud: ubicacion ? ubicacion.latitud : null,
    p_longitud: ubicacion ? ubicacion.longitud : null,
  });
  boton.disabled = false;
  boton.textContent = "Avisar a su familia";
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  form.hidden = true;
  document.getElementById("boton-encontrado").hidden = true;
  cambiosGuardados(form);   // enviado (js/app.js)
  mostrarAviso(aviso, "¡Gracias de corazón! Su familia ya tiene tu mensaje" +
    (ubicacion ? " con tu ubicación" : "") + ". Si puedes, quédate con " + ficha.nombre + " hasta que te contacten.");
  aviso.scrollIntoView({ behavior: "smooth" });
});

empezar();
