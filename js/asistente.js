/*
  asistente.js: «Tu plan en 3 pasos», lo primero que ve quien acaba de crear su cuenta.

  Sale solo si no tiene mascotas ni contactos y no ha tocado «Ahora no» en este aparato.
  Una pregunta por pantalla, con «Paso X de 3», un botón grande y siempre «Atrás» y «Ahora no»:
    1. ¿Cómo se llama tu mascota?  → crea su ficha con nombre y especie, y luego pregunta su comida y su medicación
    2. ¿Quién podría ayudarla?     → crea el contacto de confianza y enseña los botones para invitarle
    3. Tu tarjeta de emergencia     → la guarda en el móvil o descarga el PDF de la tarjeta y los llaveros
  Al final dice la verdad: hasta que el contacto no acepte, nadie recibiría el aviso.
  Después (o con «Ahora no») se vuelve a «Tu plan», que dice lo que falta.
*/
const asistente = document.getElementById("asistente");
const claveAsistente = () => "alertapatas-asistente-visto-" + usuarioId;   // usuarioId: js/mi-cuenta.js
const formPaso1 = asistente.querySelector('[data-paso="1"]');
const formPaso1b = asistente.querySelector('[data-paso="1b"]');
const formPaso2 = asistente.querySelector('[data-paso="2"]');
let mascotaAsistente = null;   // la mascota creada en el paso 1
let intentoMascotaAsistente = null; // misma identidad hasta confirmar la creación
let pasoAsistente = "1";
let contactoAsistente = null;
let solicitudContactoAsistente = null;
let asistenteOcupado = false;
const botonesAsistente = () => [...asistente.querySelectorAll("button")];

// No duplicar registros con pulsaciones seguidas ni cambiar de paso durante un guardado.
function protegerPaso(form, tarea) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (asistenteOcupado) return;
    asistenteOcupado = true;
    const botones = botonesAsistente().filter(b => !b.disabled);
    const continuar = form.querySelector('button[type="submit"]');
    const texto = continuar.textContent;
    continuar.textContent = "Guardando…";
    botones.forEach(b => b.disabled = true);
    form.setAttribute("aria-busy", "true");
    try { await tarea(); }
    catch { mostrarAviso(aviso, "No hemos podido completar este paso. Comprueba tu conexión antes de continuar.", "error"); }
    finally {
      form.removeAttribute("aria-busy");
      continuar.textContent = texto;
      botones.forEach(b => b.disabled = false);
      asistenteOcupado = false;
    }
  });
}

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
  const numero = parseInt(paso, 10) || 3;
  document.getElementById("asistente-paso").textContent = paso === "fin" ? "" : "Paso " + numero + " de 3";
  asistente.querySelectorAll(".asistente__progreso i").forEach((barra, i) => barra.classList.toggle("hecho", i < numero));
  document.getElementById("asistente-atras").hidden = ["1", "fin"].includes(paso);
  document.getElementById("asistente-ahora-no").hidden = ["3", "fin"].includes(paso);   // ahí ya hay otra salida
  if (paso === "3") pintarPasoTarjeta();
  // No abrir el teclado automáticamente en móvil; el encabezado anuncia el siguiente paso.
  const titulo = asistente.querySelector('.asistente__pantalla[data-paso="' + paso + '"] h2');
  if (titulo) {
    titulo.tabIndex = -1;
    titulo.focus({ preventScroll: true });
  }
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
  // Quien llega por una invitación la ve primero (js/propietarios.js)
  if (!visto && document.getElementById("novedades-cuenta").hidden && Object.values(planDatos).every(Boolean) && mascotas.length === 0 && personas.length === 0
      && cuidadas.length === 0 && misPapeles.length === 0) abrirAsistente();
}

document.getElementById("asistente-ahora-no").addEventListener("click", cerrarAsistente);
document.getElementById("asistente-atras").addEventListener("click", () => {
  if (!asistenteOcupado) irAPaso({ "1b": "1", "2": "1b", "2b": "2", "3": "2b" }[pasoAsistente] || "1");
});

// Paso 1: su nombre y qué es
protegerPaso(formPaso1, async () => {
  if (!(await sesionActiva(usuarioId))) return sesionCerrada();   // js/conexion.js y js/mi-cuenta.js
  const nombre = formPaso1.nombre.value.trim();
  const especie = formPaso1.especie.value;
  if (!nombre) return mostrarAviso(aviso, "Escribe el nombre de tu mascota.", "error");
  if (!mascotaAsistente) {
    // Si se perdió la respuesta del alta, buscar primero el UUID exacto.
    if (intentoMascotaAsistente) {
      const {data,error} = await bd.from("mascotas").select("id,propietario_id,nombre,especie").eq("id",intentoMascotaAsistente.id).maybeSingle();
      if (error) throw error;
      if (data) {
        if (data.propietario_id !== usuarioId) throw Error();
        mascotaAsistente = {...intentoMascotaAsistente};
      }
    }
    if (!mascotaAsistente) {
      intentoMascotaAsistente ||= { id: crypto.randomUUID(), nombre, especie };
      const { error } = await bd.from("mascotas").insert({
        ...intentoMascotaAsistente, visibilidad: { ...VISIBILIDAD_POR_DEFECTO }, campos_extra: [], fotos: [] });
      if (error) return mostrarAviso(aviso, traducirError(error), "error");
      mascotaAsistente = {...intentoMascotaAsistente};
      intentoMascotaAsistente = null;
    }
  }
  // Solo modificar los campos que la persona cambió, sin pisar ediciones ajenas.
  const base={}, cambios={};
  if (nombre!==mascotaAsistente.nombre) {base.nombre=mascotaAsistente.nombre;cambios.nombre=nombre;}
  if (especie!==mascotaAsistente.especie) {base.especie=mascotaAsistente.especie;cambios.especie=especie;}
  if (Object.keys(cambios).length || intentoMascotaAsistente) {
    const {data,error}=await bd.rpc("guardar_cambios_mascota_v2",{p_id:mascotaAsistente.id,p_base:base,p_cambios:cambios});
    if (error || !data) throw error || Error();
    if (!data.ok) return mostrarAviso(aviso,"La ficha ha cambiado en otro dispositivo. Sal del asistente y revisa la ficha guardada en «Plan».","error");
    mascotaAsistente={...mascotaAsistente,nombre:data.ficha.nombre,especie:data.ficha.especie};
    formPaso1.nombre.value=mascotaAsistente.nombre;
    formPaso1.especie.value=mascotaAsistente.especie;
    intentoMascotaAsistente=null;
  }
  await cargarMascotas();   // js/mi-cuenta.js
  document.getElementById("asistente-pregunta-cuidados").textContent = "¿Qué tiene que saber quien cuide de " + mascotaAsistente.nombre + "?";
  document.getElementById("asistente-pregunta-contacto").textContent = "¿Quién podría ayudar a " + mascotaAsistente.nombre + " si te pasa algo?";
  irAPaso("1b");
});

// Paso 1, segunda pantalla: lo mínimo para poder cuidarla. Se puede dejar vacío.
protegerPaso(formPaso1b, async () => {
  const base = {}, cambios = {};
  ["dieta", "medicacion"].forEach(campo => {
    const valor = formPaso1b[campo].value.trim() || null, antes = mascotaAsistente[campo] ?? null;
    if (valor !== antes) { base[campo] = antes; cambios[campo] = valor; }
  });
  if (Object.keys(cambios).length) {
    if (!(await sesionActiva(usuarioId))) return sesionCerrada();
    const { data, error } = await bd.rpc("guardar_cambios_mascota_v2", { p_id: mascotaAsistente.id, p_base: base, p_cambios: cambios });
    if (error || !data) throw error || Error();
    if (!data.ok) return mostrarAviso(aviso, "La ficha ha cambiado en otro dispositivo. Sal del asistente y revisa la ficha guardada en «Plan».", "error");
    Object.assign(mascotaAsistente, cambios);
    await cargarMascotas();
  }
  irAPaso("2");
});

// Paso 2: quién la cuidaría. Sólo se asigna la mascota del asistente.
protegerPaso(formPaso2, async () => {
  const datos = { nombre: formPaso2.nombre.value.trim(), relacion: null,
    telefono: formPaso2.telefono.value.trim() || null, email: formPaso2.email.value.trim() || null };
  if (!datos.nombre) return mostrarAviso(aviso, "Escribe el nombre de tu contacto.", "error");
  if (!datos.telefono && !datos.email) {
    return mostrarAviso(aviso, "Pon su móvil o su email, para poder mandarle la invitación.", "error");
  }
  if (!telefonoOpcionalValido(datos.telefono)) { formPaso2.telefono.focus(); return mostrarAviso(aviso, AVISO_TELEFONO, "error"); }
  if (!(await sesionActiva(usuarioId))) return sesionCerrada();
  if (!contactoAsistente) {
    solicitudContactoAsistente ||= crypto.randomUUID();
    try { contactoAsistente = await crearContactoV2(solicitudContactoAsistente,datos,[mascotaAsistente.id]); }
    catch(error) { return mostrarAviso(aviso,traducirError(error),"error"); }
  } else if (["nombre", "email", "telefono"].some(c => contactoAsistente[c] !== datos[c])) {
    const { error } = await bd.from("personas_confianza").update(datos).eq("id", contactoAsistente.id);
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    contactoAsistente = { ...contactoAsistente, ...datos };
  }
  await cargarPersonas();   // js/confianza.js
  const persona = personas.find((p) => p.id === contactoAsistente.id) || contactoAsistente;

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

// Paso 3: la tarjeta. En el móvil, primero guardarla en él; en el ordenador, solo el PDF.
// Guardarla o descargarla también marca ese paso en «Tu plan» (js/plan.js).
const botonMovilAsistente = document.getElementById("asistente-movil"), botonPdfAsistente = document.getElementById("asistente-tarjeta");
function pintarPasoTarjeta() {
  const movil = esIphone() || esAndroid(), lista = tarjetaLista();   // js/app.js, js/movil.js y js/plan.js
  const terminar = document.getElementById("asistente-terminar");
  botonMovilAsistente.hidden = !movil;
  botonMovilAsistente.className = "boton" + (lista ? " boton--secundario" : "");
  botonPdfAsistente.className = "boton" + (movil || lista ? " boton--secundario" : "");
  terminar.className = lista ? "boton" : "enlace";
  terminar.textContent = lista ? "Siguiente" : "Lo haré luego";
}
botonMovilAsistente.addEventListener("click", () => { if (!asistenteOcupado) abrirVentanaMovil(); });   // js/movil.js
document.getElementById("ventana-movil").addEventListener("close", () => { if (pasoAsistente === "3") pintarPasoTarjeta(); });
botonPdfAsistente.addEventListener("click", async () => {
  if (asistenteOcupado) return;
  const botones = [botonMovilAsistente, botonPdfAsistente, document.getElementById("asistente-terminar"), document.getElementById("asistente-atras")];
  asistenteOcupado = true;
  botones.forEach(b => b.disabled = true);
  botonPdfAsistente.textContent = "Preparando tarjeta…";
  let hecha = false;
  try { hecha = await descargarTarjetaEmergencia(); }
  finally {
    botonPdfAsistente.textContent = hecha ? "Descargar de nuevo" : "Descargar para imprimir";
    asistenteOcupado = false;
    botones.forEach(b => b.disabled = false);
    pintarPasoTarjeta();
  }
});

// Final: qué está hecho y qué falta, sin decir que el plan ya funciona si nadie ha aceptado
document.getElementById("asistente-terminar").addEventListener("click", async () => {
  if (asistenteOcupado) return;
  asistenteOcupado = true;
  try { await cargarPersonas(); } finally { asistenteOcupado = false; }   // puede haber aceptado mientras tanto
  pintarFinal();
  irAPaso("fin");
});
function pintarFinal() {
  const persona = personas.find(p => p.id === contactoAsistente.id) || contactoAsistente, m = mascotaAsistente;
  const acepto = persona.estado === "aceptada", tarjeta = tarjetaLista();
  document.getElementById("asistente-fin-titulo").textContent = acepto ? persona.nombre + " ya ha aceptado" : "Falta que " + persona.nombre + " acepte";
  document.getElementById("asistente-fin-nota").textContent = acepto ? "Si te pasa algo y alguien usa tu tarjeta, avisaremos a " + persona.nombre + "."
    : "Hasta entonces, nadie recibiría el aviso si te pasa algo.";
  const cuidados = m.dieta && m.medicacion ? "Con su comida y su medicación" : m.dieta ? "Con su comida apuntada" : m.medicacion ? "Con su medicación apuntada" : "";
  document.getElementById("asistente-resumen").replaceChildren(...[
    [!!cuidados, m.nombre, cuidados || "Faltan sus cuidados"],
    [acepto, persona.nombre, acepto ? "Es su contacto de confianza" : "Tiene que aceptar tu invitación"],
    [tarjeta, "Tu tarjeta de emergencia", tarjeta ? "Preparada. Te queda comprobarla en tu plan" : "Falta guardarla o imprimirla"],
  ].map(([hecho, titulo, detalle]) => {
    const li = document.createElement("li"), marca = document.createElement("span"), texto = document.createElement("span"),
      fuerte = document.createElement("strong"), nota = document.createElement("small"), leer = document.createElement("span");
    marca.className = "asistente__marca" + (hecho ? " hecho" : ""); marca.textContent = hecho ? "✓" : ""; marca.setAttribute("aria-hidden", "true");
    leer.className = "solo-lectores"; leer.textContent = hecho ? "Hecho" : "Pendiente";
    fuerte.textContent = titulo; nota.textContent = detalle;
    texto.append(fuerte, nota, leer);
    li.append(marca, texto);
    return li;
  }));
  const botones = [], invitar = document.getElementById("asistente-invitar-botones").querySelector("a");
  if (!acepto && invitar) {
    const a = document.createElement("a");
    a.className = "boton"; a.textContent = "Volver a escribir a " + persona.nombre;
    a.href = invitar.href; a.target = invitar.target; a.rel = invitar.rel;
    botones.push(a);
  }
  const plan = document.createElement("button");
  plan.type = "button"; plan.className = "boton" + (botones.length ? " boton--secundario" : ""); plan.textContent = "Ver mi plan";
  plan.addEventListener("click", cerrarAsistente);
  document.getElementById("asistente-fin-botones").replaceChildren(...botones, plan);
}
