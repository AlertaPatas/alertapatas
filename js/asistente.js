/*
  asistente.js: «Tu plan en 3 pasos», lo primero que ve quien acaba de crear su cuenta.

  Sale solo si no tiene mascotas ni contactos y no ha tocado «Ahora no» en este aparato.
  Una pregunta por pantalla, con «Paso X de 3», un botón grande y siempre «Atrás» y «Ahora no»:
    1. ¿Cómo se llama tu mascota?  → crea su ficha con nombre y especie (lo demás, luego)
    2. ¿Quién cuidaría de ella?     → crea el contacto de confianza y enseña los botones para invitarle
    3. Tu tarjeta de emergencia     → descarga el PDF de la tarjeta y los llaveros
  Al terminar (o con «Ahora no») se vuelve a «Tu plan», que dice lo que falta.
*/
const asistente = document.getElementById("asistente");
const claveAsistente = () => "alertapatas-asistente-visto-" + usuarioId;   // usuarioId: js/mi-cuenta.js
const formPaso1 = asistente.querySelector('[data-paso="1"]');
const formPaso2 = asistente.querySelector('[data-paso="2"]');
let mascotaAsistente = null;   // la mascota creada en el paso 1
let pasoAsistente = "1";

// Las mismas especies que en la ficha (ESPECIES: js/especies.js)
for (const [grupo, lista] of Object.entries(ESPECIES)) {
  const optgroup = document.createElement("optgroup");
  optgroup.label = grupo;
  lista.forEach(([valor, texto, emoji]) => optgroup.append(new Option(emoji + " " + texto, valor)));
  formPaso1.especie.append(optgroup);
}

function irAPaso(paso) {
  pasoAsistente = paso;
  asistente.querySelectorAll(".asistente__pantalla").forEach((p) => (p.hidden = p.dataset.paso !== paso));
  const numero = parseInt(paso, 10);
  document.getElementById("asistente-paso").textContent = "Paso " + numero + " de 3";
  asistente.querySelectorAll(".asistente__progreso i").forEach((barra, i) => barra.classList.toggle("hecho", i < numero));
  document.getElementById("asistente-atras").hidden = paso === "1";
  document.getElementById("asistente-ahora-no").hidden = paso === "3";   // en el último ya está «Terminar»
  const campo = asistente.querySelector('.asistente__pantalla[data-paso="' + paso + '"] input');
  if (campo) campo.focus();
  window.scrollTo({ top: 0 });
}

function abrirAsistente() {
  mostrarSolo(asistente);   // js/mi-cuenta.js: tapa los apartados
  document.body.classList.add("con-asistente");
  irAPaso("1");
}
function cerrarAsistente() {
  try { localStorage.setItem(claveAsistente(), "1"); } catch (e) { /* sin guardar, no pasa nada */ }
  document.body.classList.remove("con-asistente");
  asistente.hidden = true;
  elegirPestana("plan");   // js/mi-cuenta.js
}
// Lo llama js/mi-cuenta.js cuando ya están cargadas tus mascotas y tus contactos
function quizaAbrirAsistente() {
  let visto = false;
  try { visto = !!localStorage.getItem(claveAsistente()); } catch (e) { /* sin guardar: se enseña */ }
  if (!visto && Object.values(planDatos).every(Boolean) && mascotas.length === 0 && personas.length === 0
      && cuidadas.length === 0 && misPapeles.length === 0) abrirAsistente();
}

document.getElementById("asistente-ahora-no").addEventListener("click", cerrarAsistente);
document.getElementById("asistente-atras").addEventListener("click", () => {
  irAPaso({ "2": "1", "2b": "2", "3": "2" }[pasoAsistente] || "1");
});

// Paso 1: su nombre y qué es
formPaso1.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!(await sesionActiva())) return sesionCerrada();   // js/conexion.js y js/mi-cuenta.js
  const nombre = formPaso1.nombre.value.trim();
  const especie = formPaso1.especie.value;
  if (!mascotaAsistente) {
    const id = crypto.randomUUID();
    const { error } = await bd.from("mascotas").insert({
      id, nombre, especie, visibilidad: { ...VISIBILIDAD_POR_DEFECTO }, campos_extra: [], fotos: [] });
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    mascotaAsistente = { id, nombre };
  } else {
    // Ha vuelto atrás y lo ha cambiado
    const { error } = await bd.from("mascotas").update({ nombre, especie }).eq("id", mascotaAsistente.id);
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    mascotaAsistente.nombre = nombre;
  }
  await cargarMascotas();   // js/mi-cuenta.js
  document.getElementById("asistente-pregunta-contacto").textContent = "¿Quién cuidaría de " + nombre + " si te pasa algo?";
  irAPaso("2");
});

// Paso 2: quién la cuidaría. Al guardarlo, la base de datos le confía todas tus mascotas (SQL 11).
formPaso2.addEventListener("submit", async (e) => {
  e.preventDefault();
  const datos = { nombre: formPaso2.nombre.value.trim(), relacion: null,
    telefono: formPaso2.telefono.value.trim() || null, email: formPaso2.email.value.trim() || null };
  if (!datos.telefono && !datos.email) {
    return mostrarAviso(aviso, "Pon su móvil o su email, para poder mandarle la invitación.", "error");
  }
  if (!(await sesionActiva())) return sesionCerrada();
  const { data: nueva, error } = await bd.from("personas_confianza").insert(datos).select("id, codigo").single();
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  await cargarPersonas();   // js/confianza.js
  const persona = personas.find((p) => p.id === nueva.id) || { ...datos, ...nueva };

  // Botones para invitarle: WhatsApp si hay móvil, email si hay email, y copiar el enlace
  document.getElementById("asistente-invitar-titulo").textContent = "Manda la invitación a " + persona.nombre;
  const caja = document.getElementById("asistente-invitar-botones");
  caja.innerHTML = "";
  const principal = (a) => { a.className = "boton" + (caja.children.length ? " boton--secundario" : ""); return a; };
  if (persona.telefono) {
    const a = principal(document.createElement("a"));
    a.textContent = "Invitar a " + persona.nombre + " por WhatsApp";
    a.href = "https://wa.me/" + telefonoParaWhatsApp(persona.telefono) + "?text=" + encodeURIComponent(textoInvitacion(persona));   // js/confianza.js
    a.target = "_blank"; a.rel = "noopener";
    caja.append(a);
  }
  if (persona.email) {
    const a = principal(document.createElement("a"));
    a.textContent = "Invitar a " + persona.nombre + " por email";
    a.href = "mailto:" + encodeURIComponent(persona.email) + "?subject=" + encodeURIComponent("Te he elegido como contacto de confianza en AlertaPatas") +
      "&body=" + encodeURIComponent(textoInvitacion(persona));
    caja.append(a);
  }
  const siguiente = document.createElement("button");
  siguiente.type = "button";
  siguiente.className = "boton boton--secundario";
  siguiente.textContent = "Siguiente";
  siguiente.addEventListener("click", () => irAPaso("3"));
  caja.append(siguiente);
  irAPaso("2b");
});

// Paso 3: la tarjeta de emergencia (el clic también marca ese paso en «Tu plan», js/plan.js)
document.getElementById("asistente-tarjeta").addEventListener("click", () => {
  document.getElementById("boton-pdf-tarjeta").click();
  document.getElementById("asistente-tarjeta").className = "boton boton--secundario";
  document.getElementById("asistente-terminar").className = "boton";
});
document.getElementById("asistente-terminar").addEventListener("click", () => {
  cerrarAsistente();
  mostrarAviso(aviso, "¡Bien hecho! Tu plan ya está en marcha. Aquí ves lo que falta.");
});
