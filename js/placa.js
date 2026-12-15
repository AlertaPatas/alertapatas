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
  alergias: "⚠️ Alergias", veterinario_nombre: "Mi veterinario", veterinario_telefono: "Teléfono del veterinario",
  dieta: "Dieta", cuidados: "Cuidados", medicacion: "Medicación",
};
const SEXOS = { macho: "Macho", hembra: "Hembra", desconocido: "No se sabe" };

async function empezar() {
  const { data, error } = await bd.rpc("ver_placa", { p_codigo: codigo });
  document.getElementById("cargando").hidden = true;
  if (error || !data) {
    document.getElementById("no-existe").hidden = false;
    return;
  }
  ficha = data;
  pintar();
  // Si está perdida, el dueño recibe un aviso de que alguien ha escaneado la placa
  bd.rpc("registrar_escaneo", { p_codigo: codigo }).then(() => {}); // (sin .then no se envía)
}

// "desde hace 25 minutos" / "desde hace 2 h y 10 min" si fue hoy; si no, "desde el 14 de diciembre"
function desdeCuando(fecha) {
  const desde = new Date(fecha);
  const ahora = new Date();
  if (desde.toDateString() !== ahora.toDateString()) {
    return "desde el " + desde.toLocaleDateString("es-ES", { day: "numeric", month: "long" });
  }
  const minutos = Math.max(0, Math.floor((ahora - desde) / 60000));
  if (minutos < 1) return "desde hace un momento";
  if (minutos < 60) return "desde hace " + minutos + (minutos === 1 ? " minuto" : " minutos");
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return "desde hace " + horas + " h" + (resto ? " y " + resto + " min" : "");
}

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
      a.textContent = "📞 " + valor;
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
    if (i === 0) {   // la primera, grande y redonda arriba
      const img = document.getElementById("foto-principal");
      img.src = enlaces[f.ruta];
      img.alt = "Foto de " + ficha.nombre;
      img.hidden = false;
      document.getElementById("emoji-especie").hidden = true;
      if (!f.descripcion) return;
    }
    const figura = document.createElement("figure");
    figura.className = "foto";
    const img = document.createElement("img");
    img.src = enlaces[f.ruta];
    img.alt = f.descripcion || "Foto de " + ficha.nombre;
    figura.append(img);
    if (f.descripcion) {
      const pie = document.createElement("figcaption");
      pie.textContent = f.descripcion;
      figura.append(pie);
    }
    document.getElementById("otras-fotos").append(figura);
  });
}

// ---------- "He encontrado a [nombre]" ----------
const form = document.getElementById("form-encontrado");
document.getElementById("boton-encontrado").addEventListener("click", () => {
  form.hidden = false;
  form.scrollIntoView({ behavior: "smooth" });
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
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
  boton.textContent = "Enviar aviso";
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  form.hidden = true;
  document.getElementById("boton-encontrado").hidden = true;
  mostrarAviso(aviso, "¡Gracias de corazón! 💛 Su familia ya tiene tu aviso" +
    (ubicacion ? " con tu ubicación" : "") + ". Si puedes, quédate con " + ficha.nombre + " hasta que te contacten.");
  aviso.scrollIntoView({ behavior: "smooth" });
});

empezar();
