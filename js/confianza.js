/*
  confianza.js: personas de confianza en mi-cuenta.html
  1. El propietario añade personas y les manda un enlace de invitación
  2. "Mascotas que te confían": si a ti te han elegido, ves sus fichas completas
  (usa "bd", "usuarioId" y "aviso", que están en conexion.js y mi-cuenta.js)
*/
const formPersona = document.getElementById("form-persona");
let personas = [];   // tus personas de confianza
let cuidadas = [];   // mascotas de otros que cuidas

// Dirección del enlace de invitación de una persona
function enlaceInvitacion(persona) {
  return location.origin + "/invitacion.html?codigo=" + persona.codigo;
}
function textoInvitacion(persona) {
  return "¡Hola " + persona.nombre + "! Te he elegido como persona de confianza en AlertaPatas " +
    "para que puedas cuidar de mis mascotas si algún día me pasa algo. Acepta aquí: " + enlaceInvitacion(persona);
}

// Pequeña ayuda para crear elementos con texto (sin riesgo de colar código)
function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

// ---------- 1. TUS PERSONAS DE CONFIANZA ----------
async function cargarPersonas() {
  const { data, error } = await bd.from("personas_confianza")
    .select("id, nombre, relacion, email, telefono, codigo, estado")
    .eq("propietario_id", usuarioId)
    .order("creado_en");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  personas = data;
  pintarPersonas();
}

function pintarPersonas() {
  const lista = document.getElementById("lista-personas");
  lista.innerHTML = "";
  document.getElementById("sin-personas").hidden = personas.length > 0;

  personas.forEach((p) => {
    const tarjeta = crear("article", "persona");
    const cabecera = crear("div", "persona__cabecera");
    const texto = crear("div");
    texto.append(crear("h3", "", p.nombre));
    const detalle = [p.relacion, p.telefono, p.email].filter(Boolean).join(" · ");
    if (detalle) texto.append(crear("p", "", detalle));
    const estado = p.estado === "aceptada"
      ? crear("span", "estado estado--ok", "✅ Aceptada")
      : crear("span", "estado", "⏳ Pendiente");
    cabecera.append(texto, estado);
    tarjeta.append(cabecera);

    const acciones = crear("div", "persona__acciones");
    if (p.estado === "pendiente") {
      // Botones para mandar la invitación
      const whatsapp = crear("a", "boton boton--pequeno boton--whatsapp", "Enviar por WhatsApp");
      // Abre el chat con su número y el mensaje ya escrito: solo hay que pulsar enviar
      whatsapp.href = "https://wa.me/" + telefonoParaWhatsApp(p.telefono) +
        "?text=" + encodeURIComponent(textoInvitacion(p));
      whatsapp.target = "_blank";
      whatsapp.rel = "noopener";
      acciones.append(whatsapp);

      if (p.email) {
        const email = crear("a", "boton boton--pequeno boton--secundario", "Enviar por email");
        email.href = "mailto:" + encodeURIComponent(p.email) +
          "?subject=" + encodeURIComponent("Te he elegido como persona de confianza en AlertaPatas") +
          "&body=" + encodeURIComponent(textoInvitacion(p));
        acciones.append(email);
      }

      const copiar = crear("button", "boton boton--pequeno boton--secundario", "Copiar enlace");
      copiar.type = "button";
      copiar.addEventListener("click", async () => {
        try {
          await navigator.clipboard.writeText(enlaceInvitacion(p));
          copiar.textContent = "¡Copiado!";
        } catch {
          prompt("Copia este enlace:", enlaceInvitacion(p));
        }
      });
      acciones.append(copiar);
    }

    const quitar = crear("button", "enlace enlace--peligro", "Quitar");
    quitar.type = "button";
    quitar.addEventListener("click", async () => {
      if (!confirm("¿Quitar a " + p.nombre + " de tus personas de confianza? Dejará de ver tus mascotas.")) return;
      const { error } = await bd.from("personas_confianza").delete().eq("id", p.id);
      if (error) return mostrarAviso(aviso, traducirError(error), "error");
      mostrarAviso(aviso, p.nombre + " ya no es persona de confianza.");
      cargarPersonas();
    });
    acciones.append(quitar);

    tarjeta.append(acciones);
    lista.append(tarjeta);
  });
}

document.getElementById("boton-anadir-persona").addEventListener("click", () => {
  formPersona.reset();
  formPersona.hidden = false;
  formPersona.nombre.focus();
});
document.getElementById("boton-cancelar-persona").addEventListener("click", () => (formPersona.hidden = true));

formPersona.addEventListener("submit", async (e) => {
  e.preventDefault();
  const datos = {};
  ["nombre", "relacion", "email", "telefono"].forEach((campo) => {
    const valor = formPersona[campo].value.trim();
    datos[campo] = valor === "" ? null : valor;
  });
  const { error } = await bd.from("personas_confianza").insert(datos);
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  formPersona.hidden = true;
  mostrarAviso(aviso, datos.nombre + " ya está en tu lista. Ahora mándale la invitación con uno de los botones.");
  cargarPersonas();
});

// ---------- 2. MASCOTAS QUE TE CONFÍAN ----------
async function cargarCuidadas() {
  const { data, error } = await bd.from("mascotas")
    .select("*, propietarios(nombre, telefono)")
    .neq("propietario_id", usuarioId)
    .order("nombre");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  cuidadas = data;
  const bloque = document.getElementById("bloque-cuidadas");
  bloque.hidden = cuidadas.length === 0;
  const lista = document.getElementById("lista-cuidadas");
  lista.innerHTML = "";
  cuidadas.forEach((m) => {
    const tarjeta = crear("article", "mascota" + (m.modo_perdida ? " mascota--perdida" : ""));
    const icono = crear("div", "mascota__icono", emojiDeEspecie(m.especie));
    const texto = crear("div");
    texto.append(crear("h3", "", m.nombre));
    texto.append(crear("p", "", "De " + ((m.propietarios && m.propietarios.nombre) || "su familia")));
    if (m.modo_perdida) texto.append(crear("span", "etiqueta-perdida etiqueta-perdida--activa", "🔎 Modo búsqueda"));
    const ver = crear("button", "boton boton--pequeno boton--secundario", "Ver ficha");
    ver.type = "button";
    ver.addEventListener("click", () => verFicha(m));
    tarjeta.append(icono, texto, ver);
    if (m.modo_perdida) {
      const compartir = crear("button", "boton boton--pequeno", "📣 Compartir");
      compartir.type = "button";
      compartir.addEventListener("click", () => compartirPerdida(m, true));
      tarjeta.append(compartir);
    }
    lista.append(tarjeta);
  });
}

// Nombres bonitos de cada dato, para la ficha de solo lectura
const NOMBRES_CAMPOS = {
  especie: "Especie", sexo: "Sexo", raza: "Raza o variedad", fecha_nacimiento: "Fecha de nacimiento",
  senas: "Color y señas", alergias: "Alergias", veterinario_nombre: "Veterinario",
  veterinario_telefono: "Teléfono del veterinario", dieta: "Dieta", cuidados: "Cuidados", medicacion: "Medicación",
};
const NOMBRES_SEXO = { macho: "Macho", hembra: "Hembra", desconocido: "No se sabe" };

async function verFicha(m) {
  document.getElementById("ver-ficha-titulo").textContent = emojiDeEspecie(m.especie) + " " + m.nombre;
  const dueno = m.propietarios || {};
  document.getElementById("ver-ficha-dueno").textContent =
    "Mascota de " + (dueno.nombre || "su familia") + (dueno.telefono ? " · Tel. " + dueno.telefono : "");

  // Si está perdida: desde cuándo, el mensaje del dueño, llamarle y compartir
  const bloquePerdida = document.getElementById("ver-ficha-perdida");
  bloquePerdida.hidden = !m.modo_perdida;
  if (m.modo_perdida) {
    document.getElementById("ver-ficha-nombre-busqueda").textContent = m.nombre;
    document.getElementById("ver-ficha-desde").textContent = m.perdida_desde ? desdeCuando(m.perdida_desde) : "";
    const mensaje = document.getElementById("ver-ficha-mensaje");
    mensaje.hidden = !m.mensaje_perdida;
    mensaje.textContent = m.mensaje_perdida ? "«" + m.mensaje_perdida + "»" : "";
    const llamar = document.getElementById("boton-llamar-dueno");
    llamar.hidden = !dueno.telefono;
    if (dueno.telefono) {
      llamar.textContent = "📞 Llamar a " + (dueno.nombre || "su familia");
      llamar.href = "tel:" + dueno.telefono.replace(/[^\d+]/g, "");
    }
    document.getElementById("boton-compartir-ver").onclick = () => compartirPerdida(m, true);
  }

  // Avisos de esta mascota (alguien la ha encontrado o ha escaneado su placa), con el mapa
  const suyos = avisos.filter((a) => a.mascota_id === m.id);   // "avisos" está en js/avisos.js
  const listaAvisos = document.getElementById("ver-ficha-lista-avisos");
  listaAvisos.innerHTML = "";
  suyos.forEach((a) => listaAvisos.append(tarjetaDeAviso(a)));
  document.getElementById("ver-ficha-avisos").hidden = suyos.length === 0;

  // Datos
  const lista = document.getElementById("ver-ficha-datos");
  lista.innerHTML = "";
  const anadir = (nombre, valor) => {
    if (!valor) return;
    lista.append(crear("dt", "", nombre), crear("dd", "", valor));
  };
  for (const [campo, nombre] of Object.entries(NOMBRES_CAMPOS)) {
    let valor = m[campo];
    if (campo === "especie") valor = nombreDeEspecie(valor);
    if (campo === "sexo") valor = NOMBRES_SEXO[valor];
    anadir(nombre, valor);
  }
  (m.campos_extra || []).forEach((d) => anadir(d.nombre, d.valor));

  // Fotos
  const fotos = document.getElementById("ver-ficha-fotos");
  fotos.innerHTML = "";
  const enlaces = await enlacesDeFotos((m.fotos || []).map((f) => f.ruta));
  (m.fotos || []).forEach((f) => {
    if (!enlaces[f.ruta]) return;
    const caja = crear("figure", "foto");
    const img = crear("img");
    img.src = enlaces[f.ruta];
    img.alt = f.descripcion || "Foto de " + m.nombre;
    caja.append(img);
    if (f.descripcion) caja.append(crear("figcaption", "", f.descripcion));
    fotos.append(caja);
  });

  aviso.hidden = true;
  mostrarSolo(document.getElementById("ver-ficha"));
  document.getElementById("ver-ficha").scrollIntoView({ behavior: "smooth" });
}
document.getElementById("boton-cerrar-ver").addEventListener("click", () => mostrarTodo());
