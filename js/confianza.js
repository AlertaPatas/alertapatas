/*
  confianza.js: contactos de confianza en mi-cuenta.html
  1. El propietario añade personas y les manda un enlace de invitación
     Para cada persona se elige qué mascotas cuida (SQL 11: tabla confianza_mascotas)
  2. "Mascotas que te han confiado": si a ti te han elegido, ves sus fichas completas
     agrupadas por quien te las confía. Puedes dejarlas todas, o una desde su ficha (su familia recibe una alerta)
  3. En la ficha de cada mascota: qué contactos de confianza la cuidan
  (usa "bd", "usuarioId" y "aviso", que están en conexion.js y mi-cuenta.js)
*/
const formPersona = document.getElementById("form-persona");
let personas = [];   // tus contactos de confianza
let cuidadas = [];   // mascotas de otros que cuidas
let misPapeles = [];  // personas_confianza en las que el contacto de confianza eres tú
let permisosContactos = [];  // lo que ha respondido cada contacto sobre cada mascota (SQL 72 y 89)

// "Rayo, Luna y Toby"
function listaNombres(nombres) {
  if (nombres.length <= 1) return nombres.join("");
  return nombres.slice(0, -1).join(", ") + " y " + nombres[nombres.length - 1];
}
// Ids de las mascotas que cuida una persona
function mascotasDe(persona) {
  return (persona.confianza_mascotas || []).map((c) => c.mascota_id);
}

// Crear contacto y sus asociaciones con una única llamada; nunca recurrir al
// INSERT antiguo si no está desplegada la migración. El id se conserva al reintentar.
async function crearContactoV2(solicitud, datos, ids) {
  const elegidas = [...new Set(ids)].sort();
  try {
    const {data,error} = await bd.rpc("crear_contacto_v2", {
      p_solicitud: solicitud, p_nombre: datos.nombre, p_relacion: datos.relacion,
      p_email: datos.email, p_telefono: datos.telefono, p_mascotas: elegidas
    });
    if (error) {
      if (["PGRST202","42883"].includes(error.code)) throw Error("ACTUALIZA_PAGINA");
      throw error;
    }
    const guardadas = mascotasDe(data || {}).sort();
    if (data?.id !== solicitud || typeof data.codigo !== "string" ||
        JSON.stringify(guardadas) !== JSON.stringify(elegidas)) throw Error("CONTACTO_NO_CONFIRMADO");
    return data;
  } catch (error) {
    throw error?.code === "P0001" || error?.message === "ACTUALIZA_PAGINA"
      ? error : Error("CONTACTO_NO_CONFIRMADO");
  }
}

// Dirección del enlace de invitación de una persona
function enlaceInvitacion(persona) {
  return location.origin + "/invitacion.html?codigo=" + persona.codigo;
}
function textoInvitacion(persona) {
  const nombres = mascotas.filter((m) => mascotasDe(persona).includes(m.id)).map((m) => m.nombre);
  const deQuien = nombres.length ? "de " + listaNombres(nombres) : "de mis mascotas";
  return "¡Hola " + persona.nombre + "! Te he elegido como contacto de confianza en AlertaPatas " +
    "para que puedas cuidar " + deQuien + " si algún día me pasa algo. Acepta aquí: " + enlaceInvitacion(persona);
}

// Casillas con las mascotas del dueño (al añadir una persona y en su tarjeta)
function casillasMascotas(marcadas, alCambiar) {
  return mascotas.map((m) => {
    const etiqueta = crear("label", "opcion");
    const casilla = crear("input");
    casilla.type = "checkbox";
    casilla.value = m.id;
    casilla.checked = marcadas.includes(m.id);
    if (alCambiar) casilla.addEventListener("change", () => alCambiar(m, casilla));
    etiqueta.append(casilla, " " + emojiDeEspecie(m.especie) + " " + m.nombre);
    return etiqueta;
  });
}

// Pequeña ayuda para crear elementos con texto (sin riesgo de colar código)
function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

// ---------- 1. TUS PERSONAS DE CONFIANZA ----------
let turnoContactos = 0;
async function cargarPersonas() {
  const turno = ++turnoContactos;
  try {
    const { data, error } = await bd.from("personas_confianza")
      .select("id, nombre, relacion, email, telefono, codigo, estado, rechazada_en, aceptada_en, orden, usuario_id, confianza_mascotas(mascota_id, creado_en)")
      .eq("propietario_id", usuarioId)
      .order("orden").order("creado_en").order("id");
    if (turno !== turnoContactos) return false;
    if (error || !Array.isArray(data)) throw error || Error("CONTACTOS_INCOMPLETOS");
    planDatos.contactos = true;
    personas = data;
    pintarPersonas();
    if (typeof repintarAvisos === "function") repintarAvisos();   // «no puede cuidar de…» se cierra al elegir a otra persona
    if (typeof alertaActiva !== "undefined" && alertaActiva) pintarAlertaActiva();   // sus teléfonos (js/estoy-bien.js)
    cargarCanalesContactos(turno);
    cargarPermisosContactos(turno);
    return true;
  } catch (error) {
    if (turno !== turnoContactos) return false;
    planDatos.contactos = false;
    pintarPersonas();
    return false;
  }
}
document.getElementById("contactos-reintentar").addEventListener("click", async e => {
  const boton = e.currentTarget;
  boton.disabled = true;
  try { await cargarPersonas(); }
  finally { boton.disabled = false; }
});

// Quien ya es contacto tiene que aceptar cada mascota nueva, y también si dejó de cuidarla (SQL 72 y 89)
async function cargarPermisosContactos(turno = turnoContactos) {
  let data = null;
  try { ({ data } = await bd.from("confianza_consentimientos_v2").select("persona_id, mascota_id, estado").eq("propietario_id", usuarioId)); }
  catch { /* sin conexión: se queda lo último que sabíamos; el servidor lo comprueba igual */ }
  if (turno !== turnoContactos || !Array.isArray(data)) return;
  permisosContactos = data;
  repasarEstadosContactos();
  document.querySelectorAll("#lista-personas [data-permisos]").forEach(el => pintarPermisos(el, personas.find(p => p.id === el.dataset.permisos)));
  if (typeof actualizarPlan === "function") actualizarPlan();   // una solicitud sin responder no es «no tiene a nadie»
}
const permisoDe = (p, m) => permisosContactos.find(c => c.persona_id === p.id && c.mascota_id === m.id && c.estado !== "aceptada");
function pintarPermisos(zona, p) {
  const filas = !p || p.estado !== "aceptada" ? [] : mascotas.map(m => [m, permisoDe(p, m)]).filter(([m, c]) => c && !mascotasDe(p).includes(m.id));
  zona.hidden = !filas.length;
  zona.replaceChildren(...filas.map(([m, c]) => {
    const caja = crear("div", "persona__permiso");
    const pendiente = c.estado === "pendiente";
    caja.append(crear("p", "", pendiente ? "Falta que " + p.nombre + " acepte cuidar de " + m.nombre + ". Hasta entonces no cuenta en tu plan."
      : c.estado === "bloqueada" ? p.nombre + " no quiere más solicitudes para cuidar de " + m.nombre + "."
      : c.estado === "rechazada" ? p.nombre + " ha respondido que no puede cuidar de " + m.nombre + "."
      : p.nombre + " dejó de cuidar de " + m.nombre + "."));
    if (c.estado === "bloqueada") return caja;
    const botones = crear("div", "persona__acciones");
    if (pendiente) {
      const numero = telefonoParaWhatsApp(p.telefono);
      const texto = "¡Hola " + p.nombre + "! ¿Puedo contar contigo también para cuidar de " + m.nombre + " si algún día me pasa algo? " +
        (p.usuario_id ? "Respóndeme aquí: " + location.origin + "/mi-cuenta.html" : "Te llega un email de AlertaPatas para responder. Mira también en spam.");
      if (numero) {
        const whatsapp = crear("a", "boton boton--pequeno boton--whatsapp", "WhatsApp");
        whatsapp.href = "https://wa.me/" + numero + "?text=" + encodeURIComponent(texto);
        whatsapp.target = "_blank"; whatsapp.rel = "noopener";
        botones.append(whatsapp);
      } else if (p.email) {
        const email = crear("a", "boton boton--pequeno boton--secundario", "Email");
        email.href = "mailto:" + encodeURIComponent(p.email) + "?subject=" + encodeURIComponent("¿Puedes cuidar también de " + m.nombre + "?") + "&body=" + encodeURIComponent(texto);
        botones.append(email);
      }
    }
    const accion = crear("button", pendiente ? "enlace" : "boton boton--pequeno boton--secundario", pendiente ? "Cancelar solicitud" : "Volver a pedírselo");
    accion.type = "button";
    accion.addEventListener("click", () => pendiente ? cancelarPermiso(p, m, accion) : pedirPermiso(p, m, accion));
    botones.append(accion);
    caja.append(botones);
    return caja;
  }));
}
async function pedirPermiso(p, m, boton) {
  if (boton) boton.disabled = true;
  try {
    const { data, error } = await bd.rpc("pedir_consentimiento_v2", { p_persona: p.id, p_mascota: m.id });
    if (error) throw error;
    if (data?.estado === "aceptada") await cargarPersonas(); else await cargarPermisosContactos();
    mostrarAviso(aviso, data?.estado === "aceptada" ? p.nombre + " tiene ahora asignada a " + m.nombre + "."
      : sePuedeAvisar(p) ? "Avisaremos a " + p.nombre + ". Contará para " + m.nombre + " cuando acepte."
      : "Solicitud guardada, pero no podemos avisar a " + p.nombre + ": díselo tú.");
  } catch (error) { mostrarAviso(aviso, traducirError(error), "error"); }
  finally { if (boton) boton.disabled = false; }
}
async function cancelarPermiso(p, m, boton) {
  boton.disabled = true;
  const { error } = await bd.rpc("cancelar_consentimiento_v2", { p_persona: p.id, p_mascota: m.id });
  boton.disabled = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  await plegarAlBorrar(boton.closest(".persona__permiso"));   // js/conexion.js
  await cargarPermisosContactos();
}

// Cómo recibe los avisos cada contacto que ha aceptado: { id: { email, movil } } (SQL 68). null = no se sabe.
let canalesContactos = null;
async function cargarCanalesContactos(turno) {
  let nuevos = null;
  try {
    const { data, error } = await bd.rpc("canales_contactos_v2");
    if (!error && Array.isArray(data)) nuevos = Object.fromEntries(data.map(c => [c.persona_id, c]));
  } catch { /* sin conexión: no se enseña */ }
  if (turno !== turnoContactos) return;
  canalesContactos = nuevos;
  if (typeof actualizarPlan === "function") actualizarPlan();   // sin forma de avisarle, no cuenta en el plan
  repasarEstadosContactos();
  document.querySelectorAll("#lista-personas [data-canales]").forEach(el => ponerCanales(el, personas.find(p => p.id === el.dataset.canales)));
}
const sePuedeAvisar = (p) => { const c = canalesContactos?.[p.id]; return !c || c.email || c.movil; };
function ponerCanales(el, p) {
  const c = p && canalesContactos?.[p.id];
  el.hidden = !c;
  if (!c) return;
  el.dataset.estado = c.movil ? "todo" : c.email ? "email" : "sin";
  el.textContent = c.movil && c.email ? "Recibe los avisos por email y con notificaciones en el móvil."
    : c.movil ? "Recibe los avisos con notificaciones en el móvil."
    : c.email && p.usuario_id ? "Solo recibe los avisos por email. Pídele que active las notificaciones en Ajustes: las verá antes."
    : c.email ? "Solo recibe los avisos por email. Para recibir notificaciones en el móvil necesita crear una cuenta."
    : p.usuario_id ? "Los correos no le llegan. Pídele que revise el email de su cuenta o active las notificaciones."
    : "Los correos no le llegan. Pídele otro email y cámbialo en «Editar».";
}

// «Llamar» y «WhatsApp» para un contacto que no ha respondido. null si no guardaste su teléfono.
function botonesContactar(personaId, mensaje) {
  const p = personas.find(x => x.id === personaId);
  const numero = p && telefonoParaWhatsApp(p.telefono);
  if (!numero) return null;
  const fila = crear("div", "contactar");
  const llamar = crear("a", "boton boton--pequeno boton--secundario i i-telefono", "Llamar");
  llamar.href = "tel:+" + numero;
  llamar.setAttribute("aria-label", "Llamar a " + p.nombre);
  const whatsapp = crear("a", "boton boton--pequeno boton--secundario i i-whatsapp", "WhatsApp");
  whatsapp.href = "https://wa.me/" + numero + "?text=" + encodeURIComponent("Hola, " + p.nombre + ". " + mensaje);
  whatsapp.target = "_blank";
  whatsapp.rel = "noopener";
  whatsapp.setAttribute("aria-label", "Escribir por WhatsApp a " + p.nombre);
  fila.append(llamar, whatsapp);
  return fila;
}

const contactosAbiertos = new Map();   // id → abierto o cerrado, si la persona lo ha tocado
// Lo que se lee con el contacto cerrado: primero, lo que haya que resolver
function ponerEstadoContacto(el, p) {
  if (!p) return;
  const falta = permisosContactos.filter((c) => c.persona_id === p.id && c.estado === "pendiente")
    .map((c) => mascotas.find((m) => m.id === c.mascota_id)?.nombre).filter(Boolean);
  const sinAvisos = p.estado === "aceptada" && !sePuedeAvisar(p);
  el.dataset.tono = sinAvisos ? "mal" : p.estado === "aceptada" && !falta.length ? "bien" : "espera";
  el.textContent = p.estado !== "aceptada" ? (p.rechazada_en ? "Ha dicho que no puede" : "Invitación pendiente")
    : sinAvisos ? "Los correos no le llegan"
    : falta.length ? "Falta que acepte cuidar de " + listaNombres(falta)
    : p.usuario_id ? "Aceptada, con cuenta" : "Aceptada por email";
}
function repasarEstadosContactos() {
  document.querySelectorAll("#lista-personas [data-estado-contacto]").forEach((el) => ponerEstadoContacto(el, personas.find((p) => p.id === el.dataset.estadoContacto)));
}
function pintarPersonas() {
  const lista = document.getElementById("lista-personas");
  lista.innerHTML = "";
  document.getElementById("sin-personas").hidden = !planDatos.contactos || personas.length > 0;
  const disponibles = planDatos.contactos;
  document.getElementById("nota-orden-contactos").hidden = !disponibles || personas.length < 2;
  document.getElementById("contactos-error-carga").hidden = disponibles;
  document.getElementById("boton-anadir-persona").hidden = !disponibles;
  lista.hidden = !disponibles;
  if (!disponibles) {
    if (typeof actualizarPlan === "function") actualizarPlan();
    return;
  }

  personas.forEach((p) => {
    const tarjeta = crear("article", "persona");
    tarjeta.dataset.contacto = p.id;
    // La fila: tocarla abre sus datos; mantenerla pulsada, o coger los puntos, cambia el orden de aviso
    const fila = crear("div", "persona__fila"), asa = crear("span", "persona__asa");
    asa.setAttribute("aria-hidden", "true");   // sin arrastrar: «Subir» y «Bajar», dentro
    const abrir = crear("button", "persona__abrir"), titulo = crear("h3"), estado = crear("small", "persona__estado");
    abrir.type = "button";
    const texto = crear("span");
    texto.append(crear("strong", "", p.nombre), estado);
    abrir.append(crear("span", "persona__orden"), texto);
    titulo.append(abrir);
    fila.append(asa, titulo);
    estado.dataset.estadoContacto = p.id;
    ponerEstadoContacto(estado, p);
    fila.addEventListener("pointerdown", (e) => cogerContacto(e, tarjeta));
    const detalle = crear("div", "persona__detalle");
    detalle.id = "contacto-" + p.id;
    abrir.setAttribute("aria-controls", detalle.id);
    const poner = (abierto) => { detalle.hidden = !abierto; abrir.setAttribute("aria-expanded", String(abierto)); };
    poner(contactosAbiertos.get(p.id) ?? p.estado === "pendiente");   // una invitación sin aceptar queda a la vista
    abrir.addEventListener("click", () => {
      const si = abrir.getAttribute("aria-expanded") !== "true";
      contactosAbiertos.set(p.id, si);
      abrir.setAttribute("aria-expanded", String(si));   // la flecha gira ya
      deslizarPlegable(tarjeta, fila, !detalle.hidden, poner);   // js/app.js
    });
    tarjeta.append(fila, detalle);
    const datos = [p.relacion, p.telefono, p.email].filter(Boolean).join(" · ");
    if (datos) detalle.append(crear("p", "", datos));
    if (p.estado === "aceptada") {
      const canales = crear("p", "persona__canales");
      canales.dataset.canales = p.id;
      ponerCanales(canales, p);
      detalle.append(canales);
    }

    // Qué mascotas cuida: se marca y desmarca al momento
    if (mascotas.length) {
      const cuida = crear("div", "persona__mascotas");
      cuida.append(crear("p", "", "Mascotas asignadas:"));
      const fila = crear("div", "opciones-fila");
      fila.append(...casillasMascotas(mascotasDe(p), (m, casilla) => cambiarMascotaDePersona(p, m, casilla)));
      cuida.append(fila);
      const permisos = crear("div", "persona__permisos");
      permisos.dataset.permisos = p.id;
      pintarPermisos(permisos, p);
      cuida.append(permisos);
      detalle.append(cuida);
    }

    const invitacion = crear("div", "persona__invitacion");
    actualizarInvitacionPersona(p, invitacion);
    detalle.append(invitacion);
    const acciones = crear("div", "persona__acciones");

    // Cambiar sus datos (nombre, relación, email, teléfono) sin tener que quitarla y volver a invitarla
    const editar = crear("button", "boton boton--pequeno boton--secundario", "Editar");
    editar.type = "button";
    editar.addEventListener("click", () => editarPersona(p, tarjeta));
    acciones.append(editar);

    const quitar = crear("button", "enlace enlace--peligro", "Eliminar contacto");
    quitar.type = "button";
    quitar.addEventListener("click", async () => {
      if (!confirm("¿Eliminar a " + p.nombre + " de tus contactos de confianza? Dejará de ver tus mascotas y eliminaremos sus datos.")) return;
      const { error } = await bd.from("personas_confianza").delete().eq("id", p.id);
      if (error) return mostrarAviso(aviso, traducirError(error), "error");
      mostrarAviso(aviso, p.nombre + " ya no es contacto de confianza.");
      await plegarAlBorrar(tarjeta);   // js/conexion.js
      cargarPersonas();
    });
    acciones.append(quitar);

    const mover = crear("div", "persona__mover");
    [[-1, "↑ Subir", "Avisar antes a "], [1, "↓ Bajar", "Avisar después a "]].forEach(([paso, rotulo, ayuda]) => {
      const boton = crear("button", "boton boton--pequeno boton--secundario", rotulo);
      boton.type = "button";
      boton.dataset.paso = paso;
      boton.setAttribute("aria-label", rotulo.slice(2) + ". " + ayuda + p.nombre);
      boton.addEventListener("click", () => {
        const i = personas.findIndex((x) => x.id === p.id);
        cambiarOrden(moverPrioridad(personas.map((x) => x.id), i, i + paso), { elegido: p.id, paso });
      });
      mover.append(boton);
    });
    detalle.append(mover, acciones);
    lista.append(tarjeta);
  });
  numerarContactos();
  if (typeof actualizarPlan === "function") actualizarPlan();   // js/plan.js
}

function actualizarInvitacionPersona(p, zona) {
  zona.hidden = p.estado !== "pendiente";
  if (zona.hidden) return;
  if (p.rechazada_en) {   // SQL 84: su enlace sigue sirviendo si cambia de idea
    const otra = crear("button", "boton boton--pequeno", "Añadir otro contacto");
    otra.type = "button";
    otra.addEventListener("click", () => document.getElementById("boton-anadir-persona").click());
    return zona.replaceChildren(crear("p", "grupo__nota nota-visible", "Elige a otra persona. Si " + p.nombre + " cambia de idea, su enlace sigue sirviendo."), otra);
  }
  zona.replaceChildren(...(mascotasDe(p).length ? botonesInvitar(p) :
    [crear("p","grupo__nota","Asigna una mascota antes de enviar la invitación.")]));
}

// Marcar o desmarcar una mascota en la tarjeta de una persona
const cambiosContactoEnCurso = new Set();
async function cambiarMascotaDePersona(p, m, casilla) {
  const estaba = mascotasDe(p).includes(m.id);
  if (cambiosContactoEnCurso.has(p.id)) { casilla.checked=estaba; return; }
  const deseada = casilla.checked;
  cambiosContactoEnCurso.add(p.id);
  const fila=casilla.closest(".opciones-fila");
  const controles=fila?[...fila.querySelectorAll("input")]:[casilla];
  const estados=new Map(controles.map(el=>[el,el.disabled]));
  estados.forEach((_,el)=>el.disabled=true);
  try {
    const {data:previas,error:lecturaError}=await bd.from("confianza_mascotas").select("mascota_id").eq("persona_id",p.id);
    if(lecturaError || !previas) throw lecturaError||Error();
    const contiene=previas.some(c=>c.mascota_id===m.id);
    if(!deseada && contiene && previas.length===1) {
      casilla.checked=true;
      return mostrarAviso(aviso,p.nombre+" debe tener al menos una mascota asignada. Si ya no quieres que sea tu contacto de confianza, pulsa «Eliminar contacto».","error");
    }
    if(deseada && !contiene && permisoDe(p,m)) throw Error("CONTACTO_DEBE_ACEPTAR");
    if(deseada!==contiene) {
      const {error}=deseada
        ? await bd.from("confianza_mascotas").insert({persona_id:p.id,mascota_id:m.id})
        : await bd.from("confianza_mascotas").delete().eq("persona_id",p.id).eq("mascota_id",m.id);
      if(error) throw error;
    }
    const {data:guardadas,error:verificacionError}=await bd.from("confianza_mascotas").select("mascota_id, creado_en").eq("persona_id",p.id);
    if(verificacionError || !guardadas || guardadas.some(c=>c.mascota_id===m.id)!==deseada) throw verificacionError||Error();
    p.confianza_mascotas=guardadas;
    controles.forEach(el=>el.checked=guardadas.some(c=>c.mascota_id===el.value));
    const zona=casilla.closest(".persona")?.querySelector(".persona__invitacion");
    if(zona) actualizarInvitacionPersona(p,zona);
    if(typeof actualizarPlan==="function") actualizarPlan();
    if(typeof repintarAvisos==="function") repintarAvisos();
    mostrarAviso(aviso,deseada ? p.nombre+" tiene ahora asignada a "+m.nombre+"." : p.nombre+" ya no tiene asignada a "+m.nombre+".");
  } catch(error) {
    casilla.checked=estaba;
    if(error?.message?.includes("CONTACTO_DEBE_ACEPTAR")) {
      if(!permisoDe(p,m)) return pedirPermiso(p,m);   // una mascota nueva para este contacto: se le pregunta
      if(["pendiente","bloqueada"].includes(permisoDe(p,m).estado)) return mostrarAviso(aviso,permisoDe(p,m).estado==="pendiente"
        ? "Ya se lo has pedido. Falta que "+p.nombre+" acepte." : p.nombre+" no quiere más solicitudes para cuidar de "+m.nombre+".","error");
      if(confirm((permisoDe(p,m).estado==="rechazada" ? p.nombre+" ha respondido que no puede cuidar de "+m.nombre+". ¿Quieres volver a pedírselo?"
        : p.nombre+" dejó de cuidar de "+m.nombre+". ¿Quieres pedirle que vuelva?")+" Contará en tu plan cuando acepte.")) await pedirPermiso(p,m);
      return;
    }
    // Refrescar el estado sin afirmar que el cambio ha sido rechazado o guardado.
    try { await cargarPersonas(); } catch {}
    mostrarAviso(aviso,"No hemos podido confirmar el cambio de contacto de confianza. Comprueba la selección antes de continuar.","error");
  } finally {
    cambiosContactoEnCurso.delete(p.id);
    estados.forEach((estado,el)=>el.disabled=estado);
  }
}

let solicitudContactoLista = null, altaContactoLista = false;
document.getElementById("boton-anadir-persona").addEventListener("click", () => {
  if (altaContactoLista || !planDatos.contactos) return;
  solicitudContactoLista = null;
  formPersona.reset();
  // Selección explícita: no compartir datos de mascotas por defecto.
  document.getElementById("persona-mascotas").hidden = mascotas.length === 0;
  const lista = document.getElementById("persona-mascotas-lista");
  lista.innerHTML = "";
  lista.append(...casillasMascotas(mascotas.length === 1 ? [mascotas[0].id] : []));
  formPersona.hidden = false;
  formPersona.nombre.focus();
});
document.getElementById("boton-cancelar-persona").addEventListener("click", () => { if (!altaContactoLista) formPersona.hidden = true; });

formPersona.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (altaContactoLista) return;
  const datos = {};
  ["nombre", "relacion", "email", "telefono"].forEach(campo => datos[campo] = formPersona[campo].value.trim() || null);
  if (!datos.nombre) return mostrarAviso(aviso, "Escribe su nombre.", "error");
  if (!telefonoOpcionalValido(datos.telefono)) { formPersona.telefono.focus(); return mostrarAviso(aviso, AVISO_TELEFONO, "error"); }
  const elegidas = [...document.querySelectorAll("#persona-mascotas-lista input:checked")].map(c => c.value);
  if (mascotas.length && !elegidas.length) return mostrarAviso(aviso, "Selecciona al menos una mascota para tu contacto de confianza.", "error");
  // No usar una lista incompleta si la primera consulta de mascotas falló.
  if (!planDatos.mascotas) return mostrarAviso(aviso, "Comprueba tus mascotas antes de añadir un contacto.", "error");
  if (!planDatos.contactos) return mostrarAviso(aviso, "Vuelve a cargar tus contactos antes de guardar.", "error");
  solicitudContactoLista ||= crypto.randomUUID();
  altaContactoLista = true;
  const controles = [...formPersona.querySelectorAll("button,input"), document.getElementById("boton-anadir-persona")];
  const estados = new Map(controles.map(el=>[el,el.disabled]));
  estados.forEach((_,el)=>el.disabled=true);
  formPersona.setAttribute("aria-busy","true");
  try {
    const nueva = await crearContactoV2(solicitudContactoLista,datos,elegidas);
    personas = [...personas.filter(p=>p.id!==nueva.id),nueva];
    pintarPersonas();
    formPersona.hidden = true;
    cambiosGuardados(formPersona);
    mostrarAviso(aviso, elegidas.length ? "Contacto guardado. Ya puedes enviarle la invitación." : "Contacto guardado. Asigna una mascota antes de invitarle.");
    solicitudContactoLista = null;
  } catch(error) {
    mostrarAviso(aviso,traducirError(error),"error");
  } finally {
    estados.forEach((estado,el)=>el.disabled=estado);
    formPersona.removeAttribute("aria-busy");
    altaContactoLista=false;
  }
});

// Botones para mandar la invitación (en «Quién cuida» y en la ventana de la ficha)
function botonesInvitar(p) {
  const botones = [];
  // Abre el chat con su número y el mensaje ya escrito: solo hay que pulsar enviar
  const whatsapp = crear("a", "boton boton--pequeno boton--whatsapp", "Enviar por WhatsApp");
  const numero = telefonoParaWhatsApp(p.telefono);
  whatsapp.href = "https://wa.me/" + numero +
    "?text=" + encodeURIComponent(textoInvitacion(p));
  whatsapp.target = "_blank";
  whatsapp.rel = "noopener";
  if (numero) botones.push(whatsapp);
  if (p.email) {
    const email = crear("a", "boton boton--pequeno" + (numero ? " boton--secundario" : ""), "Enviar por email");
    email.href = "mailto:" + encodeURIComponent(p.email) +
      "?subject=" + encodeURIComponent("Te he elegido como contacto de confianza en AlertaPatas") +
      "&body=" + encodeURIComponent(textoInvitacion(p));
    botones.push(email);
  }
  const copiar = crear("button", "boton boton--pequeno" + (numero || p.email ? " boton--secundario" : ""), "Copiar enlace");
  copiar.type = "button";
  copiar.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(enlaceInvitacion(p));
      copiar.textContent = "¡Copiado!";
    } catch {
      prompt("Copia este enlace:", enlaceInvitacion(p));
    }
  });
  botones.push(copiar);
  return botones;
}

// ---------- 2. MASCOTAS QUE TE CONFÍAN ----------
// Alguien de quien ya eres contacto te pide que cuides de otra mascota, o que vuelvas a cuidarla (SQL 72 y 89)
async function cargarSolicitudesConfianza() {
  const zona = document.getElementById("solicitudes-confianza");
  let data;
  try { ({ data } = await bd.rpc("mis_solicitudes_confianza_v2")); } catch { return; }
  if (!Array.isArray(data)) return;
  zona.hidden = !data.length;
  zona.replaceChildren(...data.map(s => {
    const quien = s.propietario || "Quien te invitó";
    const caja = crear("section", "encargo");
    caja.append(crear("p", "alerta-cabecera__etiqueta", "Solicitud"), crear("h2", "", quien + " te pide que cuides de " + s.mascota),
      crear("p", "", "Si aceptas, verás su ficha y te avisaremos si hace falta."));
    const botones = crear("div", "encargo__acciones");
    [["acepto", "boton", "Acepto"], ["no", "boton boton--secundario", "No, gracias"], ["nunca", "enlace", "No me lo pidas más"]].forEach(([respuesta, clase, texto]) => {
      const boton = crear("button", clase, texto);
      boton.type = "button";
      boton.addEventListener("click", async () => {
        if (respuesta === "nunca" && !confirm("¿No recibir más solicitudes para cuidar de " + s.mascota + "?")) return;
        const todos = [...botones.children];
        todos.forEach(b => b.disabled = true);
        try {
          const { error } = await bd.rpc("responder_solicitud_confianza_v2", { p_id: s.id, p_generacion: s.generacion, p_respuesta: respuesta });
          if (error) throw error;
          mostrarAviso(aviso, respuesta === "acepto" ? "Gracias. Ya eres contacto de confianza de " + s.mascota + "." : "Respuesta guardada.");
          await plegarAlBorrar(caja);   // js/conexion.js
        } catch (error) { mostrarAviso(aviso, traducirError(error), "error"); }
        await Promise.allSettled([cargarSolicitudesConfianza(), respuesta === "acepto" && cargarCuidadas()]);
        todos.forEach(b => b.disabled = false);
      });
      botones.append(boton);
    });
    caja.append(botones);
    return caja;
  }));
}

// ---------- 2b. SE HA PERDIDO UNA MASCOTA QUE CUIDAS (SQL 91) ----------
// Quien la cuida empieza la búsqueda y la lleva: su teléfono sale en la placa en vez del de la persona titular,
// que puede no estar en condiciones de contestar. Solo puede cambiar o finalizar la búsqueda que ha empezado.
let cuidadasArriba = false;
let busquedasContacto = new Map();   // mascota_id → { soy_yo, nombre, telefono, titular_atiende, comunidad }
async function cargarBusquedasContacto(lista) {
  const suyas = lista.map((m) => m.id);
  let data = [];
  if (lista.some((m) => m.modo_perdida)) {
    const r = await bd.rpc("busquedas_de_contactos_v2").then((x) => x, () => ({ error: true }));
    if (r.error) return;   // se queda lo último que se supo
    data = r.data || [];
  }
  suyas.forEach((id) => busquedasContacto.delete(id));
  data.filter((b) => suyas.includes(b.mascota_id)).forEach((b) => busquedasContacto.set(b.mascota_id, { ...b, nombre: b.nombre || "Su contacto de confianza" }));
}
const cambiarBusquedaContacto = async (m, cambios) => {
  const { data, error } = await bd.rpc("cambiar_busqueda_contacto_v2", { p_mascota: m.id, p_cambios: cambios });
  return { data: error ? null : { avisar_comunidad: data }, error };
};
const titularDe = (m) => m.propietarios?.nombre || "Su familia";

let empezandoBusquedaContacto = false;
async function empezarBusquedaContacto(m, boton) {
  if (empezandoBusquedaContacto) return;
  empezandoBusquedaContacto = boton.disabled = true;
  try {
    const d = await preguntarDondeSePerdio(m, false, { titular: titularDe(m), telefono: formPerfil.telefono.value.trim() });   // js/comunidad.js
    if (!d) return;
    const { data, error } = await bd.rpc("empezar_busqueda_contacto_v2", { p_mascota: m.id, p_latitud: d.latitud, p_longitud: d.longitud,
      p_avisar: d.avisar, p_mensaje: d.mensaje, p_telefono: d.telefono, p_titular_atiende: d.titularAtiende });
    // Puede que se guardara y solo se perdiera la respuesta: manda lo que diga la cuenta
    await cargarCuidadas();
    const b = busquedasContacto.get(m.id);
    if (error && !b?.soy_yo) return mostrarAviso(aviso, traducirError(error), "error");
    if (data === "otra") return mostrarAviso(aviso, "Ya se está buscando a " + m.nombre + ". No hemos cambiado esa búsqueda.", "error");
    const enRevision = b?.comunidad === "pendiente";
    mostrarAviso(aviso, "Búsqueda en marcha. Hemos avisado a " + titularDe(m) + " y a sus contactos de confianza" + (d.avisar && !enRevision ? ", y a la Comunidad de la zona" : "") + "." +
      (enRevision ? " " + COMUNIDAD_PENDIENTE : "") + (d.falloComunidad ? " No hemos podido confirmar tu alta en la Comunidad." : ""));
    document.getElementById("bloque-cuidadas").scrollIntoView({ block: "start" });
  } catch {
    mostrarAviso(aviso, "No hemos podido confirmar el cambio. Recarga para consultar el estado de búsqueda antes de intentarlo otra vez.", "error");
  } finally { empezandoBusquedaContacto = boton.disabled = false; }
}

async function terminarBusquedaContacto(m, boton) {
  if (boton.disabled) return;
  boton.disabled = true;
  try {
    const respuesta = await preguntarSiHaVuelto(m);   // js/mi-cuenta.js
    if (respuesta === "cancelar") return;
    const { data, error } = await bd.rpc("finalizar_busqueda_v2", { p_mascota: m.id, p_volvio: respuesta === "volvio", p_desde: m.perdida_desde || null });
    await cargarCuidadas();
    if (error && cuidadas.find((x) => x.id === m.id)?.modo_perdida !== false) return mostrarAviso(aviso, traducirError(error), "error");
    if (data === "otra") return mostrarAviso(aviso, "Esta búsqueda ha cambiado desde otro dispositivo. Comprueba cómo está antes de finalizarla.", "error");
    mostrarAviso(aviso, respuesta === "volvio" ? "¡Qué alegría! Hemos avisado a " + titularDe(m) + " de que " + m.nombre + " ya está a salvo." : "Búsqueda finalizada.", "ok", { marca: respuesta === "volvio" });
  } catch {
    mostrarAviso(aviso, "No hemos podido confirmar el cambio. Recarga para consultar el estado de búsqueda antes de intentarlo otra vez.", "error");
  } finally { boton.disabled = false; }
}

// Quién lleva la búsqueda y qué teléfono se ve, dentro del recuadro «Buscando a…» (js/mi-cuenta.js)
function estadoBusquedaContacto(m, b) {
  const caja = crear("div", "modo-busqueda__quien");
  if (b.soy_yo) {
    caja.append(crear("p", "", b.telefono ? "Al escanear su placa se ve tu teléfono: " + b.telefono + "."
      : "No se ve tu teléfono. Te aconsejamos mostrarlo: " + titularDe(m) + " puede no estar en condiciones de contestar."));
    if (b.titular_atiende) caja.append(crear("p", "", "También el de " + titularDe(m) + ", si lo permite en su ficha."));
    return caja;
  }
  const mia = m.propietario_id === usuarioId;
  const tuyo = mia && b.titular_atiende && m.telefono_en_placa !== "nunca" && !!formPerfil.telefono.value.trim();
  caja.append(crear("p", "", b.nombre + " cuidaba de " + m.nombre + " y lleva la búsqueda."),
    crear("p", "", b.telefono ? "Al escanear su placa se ve el teléfono de " + b.nombre + (tuyo ? " y también el tuyo." : ".")
      : tuyo ? "Al escanear su placa se ve tu teléfono." : "Al escanear su placa no se ve ningún teléfono."));
  if (mia && m.telefono_en_placa !== "nunca" && formPerfil.telefono.value.trim()) {
    const cambiar = crear("button", "enlace i i-telefono", tuyo ? "Dejar de mostrar mi teléfono" : "Puedo atender: mostrar mi teléfono");
    cambiar.type = "button";
    cambiar.addEventListener("click", async () => {
      cambiar.disabled = true;
      const { error } = await bd.rpc("mostrar_telefono_titular_v2", { p_mascota: m.id, p_mostrar: !tuyo }).then((x) => x, (e) => ({ error: e }));
      if (error) { cambiar.disabled = false; return mostrarAviso(aviso, traducirError(error), "error"); }
      await cargarMascotas();
      mostrarAviso(aviso, tuyo ? "Tu teléfono ya no se ve en su placa." : "Hecho. Al escanear su placa se ve también tu teléfono.");
    });
    caja.append(cambiar);
  }
  return caja;
}

function botonTelefonoBusqueda(m) {
  const boton = crear("button", "enlace i i-telefono", busquedasContacto.get(m.id)?.telefono ? "Cambiar teléfono" : "Mostrar mi teléfono");
  boton.type = "button";
  boton.addEventListener("click", () => {
    const ventana = document.getElementById("ventana-telefono-busqueda"), form = document.getElementById("form-telefono-busqueda");
    const error = document.getElementById("telefono-busqueda-error"), guardar = form.querySelector("button[type=submit]"), b = busquedasContacto.get(m.id) || {};
    document.getElementById("telefono-busqueda-nombre").textContent = m.nombre;
    document.getElementById("telefono-busqueda-titular").textContent = titularDe(m) + " sí puede atender llamadas: mostrar también su teléfono";
    form.telefono.value = b.telefono || formPerfil.telefono.value.trim();
    form.titular_atiende.checked = !!b.titular_atiende;
    error.hidden = true;
    guardar.disabled = false;
    document.getElementById("telefono-busqueda-cancelar").onclick = () => ventana.close();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (guardar.disabled) return;
      const telefono = form.telefono.value.trim() || null;
      if (telefono && !telefonoParaWhatsApp(telefono)) { mostrarAviso(error, AVISO_TELEFONO, "error"); return form.telefono.focus(); }
      guardar.disabled = true;
      const r = await cambiarBusquedaContacto(m, { telefono, titular_atiende: form.titular_atiende.checked }).catch((x) => ({ error: x }));
      guardar.disabled = false;
      if (r.error) return mostrarAviso(error, traducirError(r.error), "error");
      ventana.close();
      await cargarCuidadas();
      mostrarAviso(aviso, telefono ? "Guardado. Al escanear su placa se ve tu teléfono." : "Guardado. Tu teléfono ya no se ve en su placa.");
    };
    ventana.showModal();
  });
  return boton;
}

async function cargarCuidadas() {
  // En qué familias eres contacto de confianza (para poder dejar de cuidar)
  const papeles = await bd.from("personas_confianza")
    .select("id, propietario_id, estado, confianza_mascotas(mascota_id)").eq("usuario_id", usuarioId);
  misPapeles = papeles.error ? [] : (papeles.data || []).filter(p=>p.estado==="aceptada");
  const delegantes = [...new Set(misPapeles.map(p=>p.propietario_id))];
  const { data, error } = await bd.from("mascotas")
    .select("*")
    .neq("propietario_id", usuarioId)
    .order("nombre");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  // Las que compartes como propietario no van aquí: están en «Tus mascotas» (SQL 21)
  let compartidas;
  try { compartidas = typeof idsCompartidas === "function" ? await idsCompartidas() : []; }
  catch {
    planDatos.cuidadas = false;
    return false;
  }
  planDatos.cuidadas = !papeles.error;
  cuidadas = data.filter((m) => !compartidas.includes(m.id));
  // Solo nombre y teléfono de su familia (js/conexion.js)
  const familias = await personasRelacionadas([...delegantes, ...cuidadas.map((m) => m.propietario_id)]).catch(() => new Map());
  const nombresDelegantes = new Map([...familias.values()].map((p) => [p.id, p.nombre]));
  misPapeles.forEach((p) => { p.nombre_familia = nombresDelegantes.get(p.propietario_id) || null; });
  await cargarBusquedasContacto(cuidadas);
  cuidadas.forEach((m) => {
    m.propietarios = familias.get(m.propietario_id) || null;   // la dueña o dueño titular
    m.llevoBusqueda = m.modo_perdida && !!busquedasContacto.get(m.id)?.soy_yo;
  });
  cuidadas.sort((a, b) => Number(b.llevoBusqueda) - Number(a.llevoBusqueda));   // la que estás buscando, la primera
  const bloque = document.getElementById("bloque-cuidadas");
  bloque.hidden = cuidadas.length === 0;
  // Mientras llevas una búsqueda, este bloque sube arriba del todo
  const arriba = cuidadas.some((m) => m.llevoBusqueda);
  if (arriba) document.getElementById("bloque-busquedas-activas").after(bloque);
  else if (cuidadasArriba) document.getElementById("bloque-confianza").before(bloque);
  cuidadasArriba = arriba;
  const lista = document.getElementById("lista-cuidadas");
  // Su foto de perfil; si no tiene, el emoji de su especie. enlacesDeFotos: js/mi-cuenta.js · fotoDePerfil: js/especies.js
  const fotos = await enlacesDeFotos(cuidadas.map((m) => fotoDePerfil(m.fotos)).filter(Boolean).map((f) => f.ruta));
  document.getElementById("resumen-cuidadas").textContent = cuidadas.map((m) => m.nombre).join(" · ");
  if (cuidadas.some((m) => m.modo_perdida)) document.getElementById("cuidadas-detalles").open = true;   // una búsqueda no se queda escondida
  lista.innerHTML = "";
  const tarjetaDe = (m, papel) => {
    const tarjeta = crear("article", "mascota" + (m.modo_perdida ? " mascota--perdida" : ""));
    tarjeta.dataset.cuidada = m.id;
    const icono = crear("div", "mascota__icono");
    const perfil = fotoDePerfil(m.fotos);
    const foto = perfil && fotos[perfil.ruta];
    if (foto) {
      const img = document.createElement("img");
      img.src = foto;
      img.alt = "Foto de " + m.nombre;
      icono.append(ampliable(img, m.nombre));   // js/visor-fotos.js
    } else {
      icono.textContent = emojiDeEspecie(m.especie);
    }
    const texto = crear("div");
    texto.append(crear("h3", "", m.nombre));
    if (papel && papel.propietario_id !== m.propietario_id) texto.append(crear("p", "", "La ficha está en la cuenta de " + (m.propietarios?.nombre || "su familia")));
    if (m.modo_perdida) texto.append(crear("span", "etiqueta-perdida etiqueta-perdida--activa", "En búsqueda"));
    const ver = crear("button", "boton boton--pequeno boton--secundario", "Ver ficha");
    ver.type = "button";
    ver.addEventListener("click", () => verFicha(m));
    tarjeta.append(icono, texto);
    if (m.llevoBusqueda) tarjeta.append(barraModoBusqueda(m));   // js/mi-cuenta.js
    else if (m.modo_perdida) {
      const compartir = crear("button", "boton boton--pequeno i i-compartir", "Compartir");
      compartir.type = "button";
      compartir.addEventListener("click", () => compartirPerdida(m, true));
      tarjeta.append(compartir);
    }
    const acciones=crear("div","contactos-delegados");
    if (!m.modo_perdida && papel) {
      const perdida = crear("button", "boton boton--pequeno boton--perdida i i-sirena", "Se ha perdido");
      perdida.type = "button";
      perdida.title = "Empieza la búsqueda y avisa a su familia y a sus contactos de confianza.";
      perdida.addEventListener("click", () => empezarBusquedaContacto(m, perdida));
      acciones.append(perdida);
    }
    acciones.append(ver);
    tarjeta.append(acciones);
    return tarjeta;
  };
  // Un apartado por cada persona que te ha confiado mascotas, con su enlace para dejarlo
  const puestas = new Set();
  const apartado = (nombre, tarjetas, ...resto) => {
    const caja = crear("div", "confiadas"), titulo = crear("h3", "", nombre ? "De " + nombre : "De otra persona");
    const rejilla = crear("div", "mascotas");
    rejilla.append(...tarjetas);
    caja.append(titulo, ...(tarjetas.length ? [rejilla] : []), ...resto);
    lista.append(caja);
  };
  const primera = (p) => cuidadas.findIndex((m) => mascotasDe(p).includes(m.id));   // la que estás buscando, arriba
  const conPermiso = misPapeles.filter((p) => primera(p) >= 0).sort((a, b) => primera(a) - primera(b));
  conPermiso.forEach((p) => {
    const nombre = nombresDelegantes.get(p.propietario_id) || null, suyas = cuidadas.filter((m) => mascotasDe(p).includes(m.id));
    // Si varias personas te confían la misma, sale una vez: con su titular o, si no, con la primera
    const aqui = suyas.filter((m) => !puestas.has(m.id) && (p.propietario_id === m.propietario_id
      || !conPermiso.some((x) => x.propietario_id === m.propietario_id && mascotasDe(x).includes(m.id))));
    aqui.forEach((m) => puestas.add(m.id));
    const otras = suyas.filter((m) => !aqui.includes(m)).map((m) => m.nombre), resto = [];
    if (otras.length) resto.push(crear("p", "grupo__nota nota-visible", "También te confía a " + listaNombres(otras) + "."));
    if (!nombre) resto.push(crear("p", "grupo__nota nota-visible", "No hemos podido identificar a quien te invitó. Recarga antes de cambiar tus permisos."));
    else if (suyas.length === mascotasDe(p).length) {
      const todas = crear("button", "enlace enlace--peligro", "Dejar de ser contacto de confianza de " + nombre);
      todas.type = "button";
      todas.addEventListener("click", () => dejarDeCuidar(p, null, nombre, misPapeles.length > 1, todas));
      resto.push(todas);
    }
    apartado(nombre, aqui.map((m) => tarjetaDe(m, p)), ...resto);
  });
  const sueltas = cuidadas.filter((m) => !puestas.has(m.id));
  if (sueltas.length) apartado(null, sueltas.map((m) => tarjetaDe(m, null)),
    crear("p", "grupo__nota nota-visible", "No hemos podido comprobar quién te ha autorizado. Recarga antes de cambiar tus permisos."));
  if (typeof actualizarPlan === "function") actualizarPlan();
}

// En su ficha: dejar de cuidar solo de esa mascota. Si te la confían varias personas, se deja cada una por separado.
function pintarDejarDeCuidar(m) {
  const zona = document.getElementById("ver-ficha-dejar");
  const suyos = misPapeles.filter((p) => mascotasDe(p).includes(m.id));
  zona.replaceChildren(...suyos.map((p) => {
    const nombre = p.nombre_familia, distinguir = suyos.length > 1 || p.propietario_id !== m.propietario_id;
    if (distinguir && !nombre) return crear("p", "grupo__nota", "No hemos podido identificar a quien te invitó. Recarga antes de cambiar tus permisos.");
    const dejar = crear("button", "enlace enlace--peligro", "Dejar de cuidar de " + m.nombre + (distinguir ? " (" + nombre + ")" : ""));
    dejar.type = "button";
    dejar.addEventListener("click", async () => { if (await dejarDeCuidar(p, m, nombre || "quien te invitó", suyos.length > 1, dejar)) mostrarTodo(); });
    return dejar;
  }));
  zona.hidden = !suyos.length;
}

// Dejar de ser contacto de confianza una mascota (o todas las de una familia, si m es null).
// Su familia recibe una alerta para elegir a otra persona.
async function dejarDeCuidar(papel,m,nombre,compartida,boton) {
  if(boton.disabled) return;
  const nombres=m?m.nombre:listaNombres(cuidadas.filter(x=>mascotasDe(papel).includes(x.id)).map(x=>x.nombre));
  const aclaracion=compartida?" Lo que te confían otras personas no cambia.":"";
  if(!confirm((m?"¿Dejar de cuidar de "+nombres+"?":"¿Dejar de ser contacto de confianza de "+nombre+"? Afecta a "+nombres+".")
    +" No verás su ficha ni recibirás sus avisos. Avisaremos a "+nombre+". Para volver, tendrá que pedírtelo y tú aceptar."+aclaracion)) return;
  boton.disabled=true;
  try {
    const {error}=await bd.rpc("dejar_de_cuidar",{p_persona:papel.id,p_mascota:m?m.id:null});
    if(error) throw error;
    let consulta=bd.from("confianza_mascotas").select("mascota_id").eq("persona_id",papel.id);
    if(m) consulta=consulta.eq("mascota_id",m.id);
    const {data:restantes,error:lecturaError}=await consulta;
    if(lecturaError || !restantes || restantes.length) throw lecturaError||Error();
    mostrarAviso(aviso,"Hecho. Ya no cuidas de "+nombres+".");
    // Se pliegan solo las que ya no te confía nadie
    const siguen=misPapeles.filter(x=>x!==papel).flatMap(mascotasDe), dejadas=(m?[m.id]:mascotasDe(papel)).filter(id=>!siguen.includes(id));
    await Promise.all([...document.querySelectorAll("#lista-cuidadas [data-cuidada]")].filter(el=>dejadas.includes(el.dataset.cuidada)).map(plegarAlBorrar));   // js/conexion.js
    await cargarCuidadas();
    return true;
  } catch(error) {
    mostrarAviso(aviso,"No hemos podido confirmar la retirada. Recarga y comprueba tus autorizaciones antes de repetirla.","error");
  } finally { boton.disabled=false; }
}

// ---------- 3. EN LA FICHA DE UNA MASCOTA: QUIÉN LA CUIDA ----------
// mascotaId null = mascota nueva: salen todas SIN marcar y eliges tú
function pintarConfianzaFicha(mascotaId) {
  const lista = document.getElementById("ficha-confianza-lista");
  lista.innerHTML = "";
  document.getElementById("ficha-confianza-error").hidden = planDatos.contactos;
  document.getElementById("boton-contacto-ficha").hidden = !planDatos.contactos;
  document.getElementById("ficha-confianza-vacia").hidden = !planDatos.contactos || personas.length > 0;
  if (!planDatos.contactos) { ponerTituloConfianzaFicha(); return; }
  personas.forEach((p) => lista.append(casillaConfianzaFicha(p, mascotaId ? mascotasDe(p).includes(mascotaId) : false)));
  ponerTituloConfianzaFicha();
  if (typeof pintarResumenFicha === "function") pintarResumenFicha();   // js/resumen-cuenta.js
}

const AVISO_PERMISO = { pendiente: " (solicitud enviada)", renunciada: " (se lo pediremos)", rechazada: " (se lo pediremos)", bloqueada: " (no quiere solicitudes)" };
function casillaConfianzaFicha(p, marcada, inicial = marcada) {
  const etiqueta = crear("label", "opcion");
  const casilla = crear("input");
  casilla.type = "checkbox";
  casilla.value = p.id;
  casilla.checked = marcada;
  casilla.dataset.inicial = inicial ? "1" : "0";
  const permiso = permisosContactos.find(c => c.persona_id === p.id && c.mascota_id === editandoId)?.estado;
  etiqueta.append(casilla, " " + p.nombre + (p.rechazada_en ? " (ha dicho que no puede)" : p.estado === "pendiente" ? " (pendiente de aceptar)" : marcada || permiso === "aceptada" ? "" : AVISO_PERMISO[permiso] || " (se lo pediremos)"));
  if (["pendiente", "bloqueada"].includes(permiso) && !marcada) casilla.disabled = true;
  return etiqueta;
}

// «Contactos de confianza de Cody»: el título sigue al nombre que se va escribiendo
function ponerTituloConfianzaFicha() {
  const nombre = document.getElementById("form-mascota").nombre.value.trim();
  document.getElementById("ficha-confianza-titulo").textContent = "Contactos de confianza de " + (nombre || "tu mascota");
}
document.getElementById("form-mascota").nombre.addEventListener("input", ponerTituloConfianzaFicha);

// Añadir un contacto nuevo sin salir de la ficha ni perder lo ya escrito en ella.
// Se guarda al momento (para poder mandarle ya la invitación) y sale marcado en la ficha.
const ventanaContactoFicha = document.getElementById("ventana-contacto-ficha");
const formContactoFicha = document.getElementById("form-contacto-ficha");

let solicitudContactoFicha = null, altaContactoFicha = false;
ventanaContactoFicha.addEventListener("cancel", e => { if(altaContactoFicha) e.preventDefault(); });
document.getElementById("boton-contacto-ficha").addEventListener("click", () => {
  if (altaContactoFicha || !planDatos.contactos) return;
  solicitudContactoFicha = null;
  formContactoFicha.reset();
  document.getElementById("contacto-ficha-datos").hidden = false;
  document.getElementById("contacto-ficha-listo").hidden = true;
  document.getElementById("contacto-ficha-error").hidden = true;
  ventanaContactoFicha.showModal();
  formContactoFicha.nombre.focus();
});

formContactoFicha.addEventListener("submit", async (e) => {
  if (altaContactoFicha) { e.preventDefault(); return; }
  if (e.submitter && e.submitter.value !== "guardar") return;
  e.preventDefault();
  const cajaError = document.getElementById("contacto-ficha-error");
  const datos = {};
  ["nombre","relacion","email","telefono"].forEach(c=>datos[c]=formContactoFicha[c].value.trim()||null);
  if(!datos.nombre) {
    mostrarAviso(cajaError,"Escribe su nombre.","error");
    return formContactoFicha.nombre.focus();
  }
  if(!telefonoOpcionalValido(datos.telefono)) {
    mostrarAviso(cajaError,AVISO_TELEFONO,"error");
    return formContactoFicha.telefono.focus();
  }
  solicitudContactoFicha ||= crypto.randomUUID();
  const mascotaId=editandoId, turno=aperturaFicha;
  altaContactoFicha=true;
  const controles=[...formContactoFicha.querySelectorAll("input,button")];
  const estados=new Map(controles.map(el=>[el,el.disabled]));
  estados.forEach((_,el)=>el.disabled=true);
  formContactoFicha.setAttribute("aria-busy","true");
  cajaError.hidden=true;
  try {
    const nueva=await crearContactoV2(solicitudContactoFicha,datos,mascotaId?[mascotaId]:[]);
    personas=[...personas.filter(p=>p.id!==nueva.id),nueva];
    pintarPersonas();
    solicitudContactoFicha=null;
    if(turno!==aperturaFicha || !ventanaContactoFicha.open) return;
    document.getElementById("ficha-confianza-lista").append(casillaConfianzaFicha(nueva,true,!!mascotaId));
    document.getElementById("ficha-confianza-vacia").hidden=true;
    document.getElementById("contacto-ficha-listo-titulo").textContent="Contacto guardado";
    document.getElementById("contacto-ficha-listo-nota").textContent=mascotaId
      ? "Ya puedes enviarle la invitación."
      : "Guarda primero la ficha de tu mascota. Después podrás enviarle la invitación desde «Plan».";
    const invitar=document.getElementById("contacto-ficha-invitar");
    invitar.replaceChildren(...(mascotaId?botonesInvitar(nueva):[]));
    document.getElementById("contacto-ficha-datos").hidden=true;
    document.getElementById("contacto-ficha-listo").hidden=false;
  } catch(error) {
    mostrarAviso(cajaError,traducirError(error),"error");
  } finally {
    estados.forEach((estado,el)=>el.disabled=estado);
    formContactoFicha.removeAttribute("aria-busy");
    altaContactoFicha=false;
  }
});

// Guarda lo marcado en la ficha. Nadie se queda sin mascotas: devuelve a quién no se le pudo quitar.
async function guardarConfianzaFicha(mascotaId) {
  const sinMascotas = [], fallos = [], solicitados = [];
  for (const casilla of document.querySelectorAll("#ficha-confianza-lista input")) {
    // No escribir asociaciones que no se han tocado: otra sesión puede haberlas cambiado.
    if (casilla.checked === (casilla.dataset.inicial === "1")) continue;
    const p = personas.find((x) => x.id === casilla.value);
    if (!planDatos.contactos || !p) { fallos.push(p?.nombre || "Contacto"); continue; }
    try {
      // Leer estado real: también permite retomar un guardado parcial sin duplicar filas.
      const {data: filas, error: consultaError} = await bd.from("confianza_mascotas").select("mascota_id").eq("persona_id",p.id);
      if (consultaError || !filas) throw consultaError || Error();
      const actuales = filas.map(c => c.mascota_id);
      const tiene = actuales.includes(mascotaId);
      if (casilla.checked && !tiene) {
        const {error} = await bd.from("confianza_mascotas").insert({persona_id:p.id, mascota_id:mascotaId});
        if (error?.message?.includes("CONTACTO_DEBE_ACEPTAR")) {   // ya es contacto: se le pide y no cuenta hasta que acepte
          const { error: sinPedir } = await bd.rpc("pedir_consentimiento_v2", { p_persona: p.id, p_mascota: mascotaId });
          if (sinPedir) throw sinPedir;
          casilla.checked = false;
          solicitados.push(p.nombre);
          continue;
        }
        if (error) throw error;
      } else if (!casilla.checked && tiene) {
        if (actuales.length === 1) { sinMascotas.push(p.nombre); continue; }
        const {error} = await bd.from("confianza_mascotas").delete().eq("persona_id",p.id).eq("mascota_id",mascotaId);
        if (error) throw error;
      }
      // No asumir que una respuesta vacía equivale a una modificación efectiva (RLS).
      const {data: confirmadas, error: verificacionError} = await bd.from("confianza_mascotas").select("mascota_id, creado_en").eq("persona_id",p.id);
      if (verificacionError || !confirmadas || confirmadas.some(c => c.mascota_id === mascotaId) !== casilla.checked) throw verificacionError || Error();
      p.confianza_mascotas = confirmadas;
      casilla.dataset.inicial = casilla.checked ? "1" : "0";
    } catch { fallos.push(p.nombre); }
  }
  if (typeof repintarAvisos === "function") repintarAvisos();   // js/avisos.js
  return {sinMascotas,fallos,solicitados};
}

// Nombres bonitos de cada dato, para la ficha de solo lectura
const NOMBRES_CAMPOS = {
  especie: "Especie", sexo: "Sexo", raza: "Raza o variedad", fecha_nacimiento: "Fecha de nacimiento",
  senas: "Color y señas", alergias: "Alergias", veterinario_nombre: "Veterinario",
  veterinario_telefono: "Teléfono del veterinario", dieta: "Comida", cuidados: "Cuidados", medicacion: "Medicación", microchip: "Microchip",
};
const NOMBRES_SEXO = { macho: "Macho", hembra: "Hembra", desconocido: "No se sabe" };

async function verFicha(m) {
  const turno = ++aperturaFicha;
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
    // Si la busca el contacto que la cuidaba, se le llama a él (SQL 91)
    const b = busquedasContacto.get(m.id), quien = b && !b.soy_yo && b.telefono ? b : dueno;
    llamar.hidden = !quien.telefono;
    if (quien.telefono) {
      llamar.textContent = "Llamar a " + (quien.nombre || "su familia");
      llamar.href = "tel:" + quien.telefono.replace(/[^\d+]/g, "");
    }
    document.getElementById("boton-compartir-ver").onclick = () => compartirPerdida(m, true);
  }

  // Avisos de esta mascota (alguien la ha encontrado o ha escaneado su placa), con el mapa
  const suyos = avisos.filter((a) => a.mascota_id === m.id);   // "avisos" está en js/avisos.js
  const listaAvisos = document.getElementById("ver-ficha-lista-avisos");
  listaAvisos.innerHTML = "";
  suyos.forEach((a) => listaAvisos.append(tarjetaDeAviso(a)));
  document.getElementById("ver-ficha-avisos").hidden = suyos.length === 0;

  pintarDejarDeCuidar(m);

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
  const enlaces = await enlacesDeFotos((m.fotos || []).map((f) => f.ruta)).catch(() => ({}));
  if (turno !== aperturaFicha) return;
  // Primero la foto de perfil; las imágenes adicionales dicen qué muestran («Medicina · Apoquel 16 mg»)
  const perfil = fotoDePerfil(m.fotos);
  const ordenadas = (m.fotos || []).filter((f) => f !== perfil);
  if (perfil) ordenadas.unshift(perfil);
  ordenadas.forEach((f) => {
    if (!enlaces[f.ruta]) return;
    const esPerfil = f === perfil;
    const caja = crear("figure", "foto" + (esPerfil ? " foto--principal" : ""));
    const img = crear("img");
    img.src = enlaces[f.ruta];
    img.alt = esPerfil ? "Foto de " + m.nombre : f.descripcion || "Foto de " + m.nombre;
    caja.append(ampliable(img, esPerfil ? m.nombre : pieDeFoto(f)), crear("figcaption", "", esPerfil ? "Foto de perfil" : pieDeFoto(f)));
    fotos.append(caja);
  });

  cerrarAvisosBuenos();   // js/conexion.js
  mostrarSolo(document.getElementById("ver-ficha"),m.id);
  enfocarFicha(document.getElementById("ver-ficha-titulo"));
}
document.getElementById("boton-volver-ver").addEventListener("click", () => mostrarTodo());

// ---------- AVISO EN CADENA (SQL 19): orden de los contactos y tiempo de espera ----------
// Se ordena en la propia lista y se guarda al soltar. Si la base de datos no lo confirma, vuelve a como estaba.
let guardandoOrden = false;
function moverPrioridad(ids,desde,hasta){
  if(desde<0||hasta<0||desde>=ids.length||hasta>=ids.length) return [...ids];
  const nuevo=[...ids];
  nuevo.splice(hasta,0,nuevo.splice(desde,1)[0]);
  return nuevo;
}
const tarjetasContactos = () => [...document.querySelectorAll("#lista-personas > .persona")];
// Números y flechas según el sitio de cada uno: el primero solo baja, el último solo sube
function numerarContactos() {
  const tarjetas = tarjetasContactos();
  tarjetas.forEach((t, i) => {
    const numero = t.querySelector(".persona__orden");
    numero.textContent = String(i + 1);
    numero.hidden = t.querySelector(".persona__asa").hidden = t.querySelector(".persona__mover").hidden = tarjetas.length < 2;
    t.querySelector("[data-paso='-1']").hidden = i === 0;
    t.querySelector("[data-paso='1']").hidden = i === tarjetas.length - 1;
  });
}
// Recoloca las tarjetas sin volver a pintarlas: lo que se esté escribiendo en una no se pierde
function colocarContactos(ids) {
  personas = ids.map((id, i) => ({ ...personas.find((p) => p.id === id), orden: i + 1 }));
  const lista = document.getElementById("lista-personas"), porId = new Map(tarjetasContactos().map((t) => [t.dataset.contacto, t]));
  ids.forEach((id) => lista.append(porId.get(id)));
  numerarContactos();
}
// elegido y paso: con las flechas, cada contacto se desliza a su sitio nuevo y el foco sigue en el botón
async function cambiarOrden(ids, { elegido = null, paso = 0, deshacer = false } = {}) {
  const antes = personas.map((p) => p.id);
  if (guardandoOrden || !planDatos.contactos || ids.join() === antes.join()
    || ids.length !== antes.length || !ids.every((id) => antes.includes(id))) return;
  const primero = () => personas.find((p) => p.estado === "aceptada" && mascotasDe(p).length && sePuedeAvisar(p));
  const avisabaA = primero()?.id;
  const sitios = new Map(tarjetasContactos().map((t) => [t, t.getBoundingClientRect().top]));
  colocarContactos(ids);
  if (elegido) {
    deslizarContactos(sitios, elegido);
    const suya = tarjetasContactos().find((t) => t.dataset.contacto === elegido);
    [...suya.querySelectorAll("[data-paso]")].sort((a, b) => Number(b.dataset.paso === String(paso)) - Number(a.dataset.paso === String(paso)))
      .find((b) => !b.hidden)?.focus({ preventScroll: true });
  }
  guardandoOrden = true;
  try {
    await guardarPrioridadConfirmada(ids, antes);
    if (typeof actualizarPlan === "function") actualizarPlan();
    const ahora = primero();
    mostrarAviso(aviso, ahora && ahora.id !== avisabaA ? "Ahora avisaremos primero a " + ahora.nombre + "." : "Orden guardado.", "ok",
      deshacer ? {} : { accion: { texto: "Deshacer", hacer: () => cambiarOrden(antes, { deshacer: true }) } });
  } catch (error) {
    if (personas.length === antes.length && antes.every((id) => personas.some((p) => p.id === id))) colocarContactos(antes);
    await cargarPersonas().catch(() => {});
    mostrarAviso(aviso, error?.message?.includes("ORDEN_CONTACTOS_CAMBIADO") ? "Tus contactos han cambiado en otro dispositivo. Revisa la lista y vuelve a ordenarla."
      : "No hemos podido guardar el orden. Comprueba tu conexión y vuelve a intentarlo.", "error");
  } finally { guardandoOrden = false; }
}
function deslizarContactos(sitios, elegido) {
  if (sinMovimiento()) return;   // js/conexion.js
  sitios.forEach((top, t) => {
    const dy = top - t.getBoundingClientRect().top, encima = t.dataset.contacto === elegido ? 2 : 0;
    if (dy) t.animate([{ transform: `translateY(${dy}px)`, zIndex: encima }, { transform: "none", zIndex: encima }], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" });
  });
}
// Arrastrar («drag lift»): el contacto se levanta, los demás le hacen sitio y al soltarlo se posa.
// Desde los puntos, al momento. Con el dedo en el resto de la fila, manteniéndolo un poco: así la página se puede desplazar.
// Con el ratón, al moverlo: un clic sin mover abre el contacto.
const ESPERA_DEDO = 350, MARGEN_DEDO = 8;
let arrastrando = false;
function cogerContacto(e, tarjeta) {
  if (arrastrando || guardandoOrden || personas.length < 2 || e.button !== 0 || !e.isPrimary) return;
  if (e.target.closest(".persona__asa")) { e.preventDefault(); return arrastrarContacto(e, tarjeta, e.clientY); }
  const raton = e.pointerType === "mouse", fila = e.currentTarget;
  let y = e.clientY;
  const dejar = () => {
    clearTimeout(reloj);
    fila.removeEventListener("pointermove", mover);
    ["pointerup", "pointercancel", "pointerleave"].forEach((t) => fila.removeEventListener(t, dejar));
  };
  const empezar = () => { dejar(); arrastrarContacto(e, tarjeta, y); };
  const mover = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    y = ev.clientY;
    if (Math.hypot(ev.clientX - e.clientX, y - e.clientY) > MARGEN_DEDO) raton ? empezar() : dejar();   // el dedo quería desplazar la página
  };
  const reloj = raton ? 0 : setTimeout(empezar, ESPERA_DEDO);
  fila.addEventListener("pointermove", mover);
  ["pointerup", "pointercancel", "pointerleave"].forEach((t) => fila.addEventListener(t, dejar));
}
// Con un contacto cogido, el dedo ya no desplaza la página. Tiene que estar puesto antes de tocar (Safari).
document.getElementById("lista-personas").addEventListener("touchmove", (e) => { if (arrastrando && e.cancelable) e.preventDefault(); }, { passive: false });
document.getElementById("lista-personas").addEventListener("contextmenu", (e) => { if (arrastrando) e.preventDefault(); });
function arrastrarContacto(e, tarjeta, yInicial) {
  if (arrastrando || guardandoOrden || !tarjeta.isConnected) return;
  arrastrando = true;
  const lista = tarjeta.parentElement, filas = tarjetasContactos(), desde = filas.indexOf(tarjeta);
  // Mientras se ordena, todos cerrados: filas cortas. La cogida sigue debajo del dedo.
  const antes = tarjeta.getBoundingClientRect().top;
  lista.classList.add("personas--moviendo");
  scrollBy({ top: tarjeta.getBoundingClientRect().top - antes, behavior: "instant" });
  const inicio = yInicial + scrollY + tarjeta.getBoundingClientRect().top - antes;
  const cajas = filas.map((f) => ({ top: f.offsetTop, alto: f.offsetHeight }));
  const salto = cajas[desde].alto + (parseFloat(getComputedStyle(lista).rowGap) || 0);
  const minimo = cajas[0].top - cajas[desde].top, ultima = cajas.at(-1), maximo = ultima.top + ultima.alto - cajas[desde].alto - cajas[desde].top;
  let y = yInicial, hasta = desde, reloj = 0;
  const colocar = () => {
    const dy = Math.max(minimo - 12, Math.min(maximo + 12, y + scrollY - inicio));
    const arriba = cajas[desde].top + dy, abajo = arriba + cajas[desde].alto;   // cambia al pasar la mitad del vecino
    hasta = desde;
    cajas.forEach((c, j) => {
      if (j < desde && arriba < c.top + c.alto / 2) hasta = Math.min(hasta, j);
      if (j > desde && abajo > c.top + c.alto / 2) hasta = j;
    });
    tarjeta.style.transform = `translateY(${dy}px)`;
    filas.forEach((f, j) => {
      const mueve = j === desde ? 0 : j > desde && j <= hasta ? -1 : j < desde && j >= hasta ? 1 : 0;
      if (j !== desde) f.style.transform = mueve ? `translateY(${mueve * salto}px)` : "";
      f.querySelector(".persona__orden").textContent = String((j === desde ? hasta : j + mueve) + 1);
    });
  };
  // Cerca del borde de la pantalla, la página se desplaza sola
  const seguir = () => {
    const paso = y < 90 ? -7 : y > innerHeight - 130 ? 7 : 0;
    if (paso) { const previo = scrollY; scrollBy({ top: paso, behavior: "instant" }); if (scrollY !== previo) colocar(); }
    reloj = requestAnimationFrame(seguir);
  };
  const mover = (ev) => { if (ev.pointerId === e.pointerId) { y = ev.clientY; colocar(); } };
  const tecla = (ev) => { if (ev.key === "Escape") { ev.preventDefault(); soltar(false); } };
  // Con el dedo, la captura pasa del texto tocado a la tarjeta: esa «pérdida» no es soltarlo
  const alSoltar = (ev) => { if (ev.pointerId === e.pointerId && !(ev.type === "lostpointercapture" && ev.target !== tarjeta)) soltar(ev.type === "pointerup"); };
  const sinClic = (ev) => { ev.preventDefault(); ev.stopPropagation(); };   // soltar no abre el contacto
  let soltado = false;
  const soltar = (vale) => {
    if (soltado) return;
    soltado = true;
    cancelAnimationFrame(reloj);
    tarjeta.removeEventListener("pointermove", mover);
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => tarjeta.removeEventListener(t, alSoltar));
    document.removeEventListener("keydown", tecla, true);
    setTimeout(() => tarjeta.removeEventListener("click", sinClic, true));
    if (!vale) { y = inicio - scrollY; colocar(); }
    // Se posa en su hueco y después se guarda el orden nuevo
    const destino = cajas[hasta], bajo = hasta > desde ? destino.top + destino.alto - cajas[desde].alto : destino.top;
    tarjeta.classList.remove("persona--cogida");
    tarjeta.classList.add("persona--posandose");
    tarjeta.style.transform = `translateY(${bajo - cajas[desde].top}px)`;
    setTimeout(() => {
      const visto = tarjeta.getBoundingClientRect().top;
      filas.forEach((f) => { f.style.transform = ""; });
      tarjeta.classList.remove("persona--posandose");
      lista.classList.remove("personas--moviendo");
      arrastrando = false;
      // Si mientras tanto la lista se ha vuelto a pintar, manda la nueva
      if (tarjeta.isConnected) {
        cambiarOrden(moverPrioridad(filas.map((f) => f.dataset.contacto), desde, hasta));
        numerarContactos();
        scrollBy({ top: tarjeta.getBoundingClientRect().top - visto, behavior: "instant" });
      }
    }, sinMovimiento() ? 0 : 230);
  };
  try { tarjeta.setPointerCapture(e.pointerId); } catch { /* ya se ha levantado el dedo */ arrastrando = false; lista.classList.remove("personas--moviendo"); return; }
  tarjeta.classList.add("persona--cogida");
  tarjeta.addEventListener("click", sinClic, true);
  tarjeta.addEventListener("pointermove", mover);
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => tarjeta.addEventListener(t, alSoltar));
  document.addEventListener("keydown", tecla, true);
  colocar();
  reloj = requestAnimationFrame(seguir);
}
async function guardarPrioridadConfirmada(ids,esperado){
  const {data,error}=await bd.rpc("reordenar_contactos_v2",{p_orden:ids,p_esperado:esperado});
  if(error)throw error;
  if(JSON.stringify(data)!==JSON.stringify(ids))throw Error("ORDEN_CONTACTOS_NO_CONFIRMADO");
  return data;
}

let esperaGuardada = 15;
function mostrarEspera(minutos) {
  const m = minutos || 15;
  esperaGuardada = m;
  document.getElementById("espera-cadena").value = String(m);
  document.querySelectorAll(".espera-minutos").forEach((el) => (el.textContent = m));
}

document.getElementById("espera-cadena").addEventListener("change", async (e) => {
  const control = e.target;
  if (control.disabled) return;
  const minutos = Number(control.value);
  if (![5, 10, 15, 30, 60].includes(minutos)) { mostrarEspera(esperaGuardada); return; }
  control.disabled = true;
  control.setAttribute("aria-busy", "true");
  try {
    const { error } = await bd.from("propietarios").update({ espera_cadena_min: minutos }).eq("id", usuarioId);
    if (error) throw error;
    mostrarEspera(minutos);
    mostrarAviso(aviso, "Guardado. Si un contacto no responde en " + (minutos === 60 ? "1 hora" : minutos + " minutos") + ", avisaremos al siguiente.");
  } catch (error) {
    mostrarEspera(esperaGuardada);
    mostrarAviso(aviso, traducirError(error), "error");
  } finally {
    control.disabled = false;
    control.removeAttribute("aria-busy");
  }
});

// Formulario dentro de la tarjeta del contacto para cambiar sus datos
function editarPersona(p, tarjeta) {
  if (tarjeta.querySelector(".persona__editar")) return;
  const form = crear("form", "formulario formulario--compacto persona__editar");
  const campo = (texto, nombre, tipo, max) => {
    const label = crear("label", "", texto + " ");
    const input = document.createElement("input");
    input.type = tipo; input.name = nombre; input.maxLength = max; input.value = p[nombre] || "";
    if (nombre === "nombre") input.required = true;
    if (nombre === "email" && p.usuario_id) input.readOnly = true;
    label.append(input);
    return label;
  };
  form.append(campo("Nombre", "nombre", "text", 80), campo("Relación", "relacion", "text", 60),
    campo("Email", "email", "email", 120), campo("Teléfono", "telefono", "tel", 30));
  const botones = crear("div", "botones");
  const guardar = crear("button", "boton boton--pequeno", "Guardar cambios");
  guardar.type = "submit";
  const cancelar = crear("button", "boton boton--pequeno boton--secundario", "Cancelar");
  cancelar.type = "button";
  cancelar.dataset.descarta = "";
  cancelar.addEventListener("click", () => { cambiosGuardados(form); form.remove(); });
  botones.append(guardar, cancelar);
  form.append(botones);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    guardar.disabled = true;
    const datos = {
      nombre: form.nombre.value.trim(), relacion: form.relacion.value.trim() || null,
      email: form.email.value.trim() || null, telefono: form.telefono.value.trim() || null,
    };
    if (datos.telefono !== (p.telefono || null) && !telefonoOpcionalValido(datos.telefono)) {
      guardar.disabled = false;
      form.telefono.focus();
      return mostrarAviso(aviso, AVISO_TELEFONO, "error");
    }
    const cambioEmail = (datos.email || "").toLowerCase() !== (p.email || "").trim().toLowerCase();
    if (cambioEmail && p.estado === "aceptada" && !confirm("Si cambias el email, esta persona dejará de ser un contacto confirmado y tendrás que enviarle una nueva invitación. ¿Continuar?")) {
      guardar.disabled = false;
      return;
    }
    const { error } = await bd.rpc("editar_contacto_v2",{p_persona:p.id,p_nombre:datos.nombre,p_relacion:datos.relacion,p_email:datos.email,p_telefono:datos.telefono});
    guardar.disabled = false;
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    cambiosGuardados(form);   // js/app.js
    mostrarAviso(aviso, "Datos de " + datos.nombre + " guardados." + (cambioEmail ? " Envía la nueva invitación." : ""));
    cargarPersonas();
  });
  tarjeta.querySelector(".persona__acciones").before(form);
  form.nombre.focus();
}
