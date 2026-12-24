/*
  confianza.js: contactos de confianza en mi-cuenta.html
  1. El propietario añade personas y les manda un enlace de invitación
     Para cada persona se elige qué mascotas cuida (SQL 11: tabla confianza_mascotas)
  2. "Mascotas que te han confiado": si a ti te han elegido, ves sus fichas completas
     y puedes dejar de cuidar una mascota o todas (su familia recibe una alerta)
  3. En la ficha de cada mascota: qué contactos de confianza la cuidan
  (usa "bd", "usuarioId" y "aviso", que están en conexion.js y mi-cuenta.js)
*/
const formPersona = document.getElementById("form-persona");
let personas = [];   // tus contactos de confianza
let cuidadas = [];   // mascotas de otros que cuidas
let misPapeles = [];  // personas_confianza en las que el contacto de confianza eres tú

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
      .select("id, nombre, relacion, email, telefono, codigo, estado, orden, usuario_id, confianza_mascotas(mascota_id, creado_en)")
      .eq("propietario_id", usuarioId)
      .order("orden").order("creado_en").order("id");
    if (turno !== turnoContactos) return false;
    if (error || !Array.isArray(data)) throw error || Error("CONTACTOS_INCOMPLETOS");
    planDatos.contactos = true;
    personas = data;
    pintarPersonas();
    if (typeof repintarAvisos === "function") repintarAvisos();   // «ya no puede cuidar de…» se cierra al elegir a otra persona
    if (typeof alertaActiva !== "undefined" && alertaActiva) pintarAlertaActiva();   // sus teléfonos (js/estoy-bien.js)
    cargarCanalesContactos(turno);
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
  document.querySelectorAll("#lista-personas [data-canales]").forEach(el => ponerCanales(el, personas.find(p => p.id === el.dataset.canales)));
}
function ponerCanales(el, p) {
  const c = p && canalesContactos?.[p.id];
  el.hidden = !c;
  if (!c) return;
  el.dataset.estado = c.movil ? "todo" : c.email ? "email" : "sin";
  el.textContent = c.movil && c.email ? "Recibe los avisos por email y con notificaciones en el móvil."
    : c.movil ? "Recibe los avisos con notificaciones en el móvil."
    : c.email && p.usuario_id ? "Solo recibe los avisos por email. Pídele que active las notificaciones en Ajustes: las verá antes."
    : c.email ? "Solo recibe los avisos por email. Para recibir notificaciones en el móvil necesita crear una cuenta."
    : "Ahora mismo no podemos avisarle. Revisa su email.";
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

function pintarPersonas() {
  const lista = document.getElementById("lista-personas");
  lista.innerHTML = "";
  document.getElementById("sin-personas").hidden = !planDatos.contactos || personas.length > 0;
  const abrirOrden=document.getElementById("abrir-orden-contactos");
  const disponibles = planDatos.contactos;
  abrirOrden.hidden=!disponibles || personas.length<2;
  document.getElementById("contactos-error-carga").hidden = disponibles;
  document.getElementById("boton-anadir-persona").hidden = !disponibles;
  lista.hidden = !disponibles;
  document.getElementById("editor-orden-contactos").inert = !disponibles;
  if (!disponibles) {
    if (typeof actualizarPlan === "function") actualizarPlan();
    return;
  }

  personas.forEach((p) => {
    const tarjeta = crear("article", "persona");
    const cabecera = crear("div", "persona__cabecera");
    const texto = crear("div");
    const titulo = crear("h3", "");
    if (personas.length > 1) titulo.append(crear("span", "persona__orden", String(personas.indexOf(p) + 1)));
    titulo.append(p.nombre);
    texto.append(titulo);
    const detalle = [p.relacion, p.telefono, p.email].filter(Boolean).join(" · ");
    if (detalle) texto.append(crear("p", "", detalle));
    const estado = p.estado === "aceptada"
      ? crear("span", "estado estado--ok", "Invitación aceptada")
      : crear("span", "estado", "Invitación pendiente");
    cabecera.append(texto, estado);
    tarjeta.append(cabecera);
    if (p.estado === "aceptada") {
      const canales = crear("p", "persona__canales");
      canales.dataset.canales = p.id;
      ponerCanales(canales, p);
      tarjeta.append(canales);
    }

    // Qué mascotas cuida: se marca y desmarca al momento
    if (mascotas.length) {
      const cuida = crear("div", "persona__mascotas");
      cuida.append(crear("p", "", "Mascotas asignadas:"));
      const fila = crear("div", "opciones-fila");
      fila.append(...casillasMascotas(mascotasDe(p), (m, casilla) => cambiarMascotaDePersona(p, m, casilla)));
      cuida.append(fila);
      tarjeta.append(cuida);
    }

    const invitacion = crear("div", "persona__invitacion");
    actualizarInvitacionPersona(p, invitacion);
    tarjeta.append(invitacion);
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
      cargarPersonas();
    });
    acciones.append(quitar);

    tarjeta.append(acciones);
    lista.append(tarjeta);
  });
  if (typeof actualizarPlan === "function") actualizarPlan();   // js/plan.js
}

function actualizarInvitacionPersona(p, zona) {
  zona.hidden = p.estado !== "pendiente";
  if (zona.hidden) return;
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
  } catch {
    casilla.checked=estaba;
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
async function cargarCuidadas() {
  // En qué familias eres contacto de confianza (para poder dejar de cuidar)
  const papeles = await bd.from("personas_confianza")
    .select("id, propietario_id, estado, confianza_mascotas(mascota_id)").eq("usuario_id", usuarioId);
  misPapeles = papeles.error ? [] : (papeles.data || []).filter(p=>p.estado==="aceptada");
  const delegantes = [...new Set(misPapeles.map(p=>p.propietario_id))];
  const nombresDelegantes = new Map();
  if(delegantes.length){
    const {data:duenos}=await bd.from("propietarios").select("id,nombre").in("id",delegantes);
    (duenos||[]).forEach(d=>nombresDelegantes.set(d.id,d.nombre));
  }
  const { data, error } = await bd.from("mascotas")
    .select("*, propietarios!mascotas_propietario_id_fkey(nombre, telefono)")   // la dueña o dueño titular (hay otra relación por mascota_propietarios, SQL 21)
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
  const bloque = document.getElementById("bloque-cuidadas");
  bloque.hidden = cuidadas.length === 0;
  const lista = document.getElementById("lista-cuidadas");
  // Su foto de perfil; si no tiene, el emoji de su especie. enlacesDeFotos: js/mi-cuenta.js · fotoDePerfil: js/especies.js
  const fotos = await enlacesDeFotos(cuidadas.map((m) => fotoDePerfil(m.fotos)).filter(Boolean).map((f) => f.ruta));
  lista.innerHTML = "";
  cuidadas.forEach((m) => {
    const tarjeta = crear("article", "mascota" + (m.modo_perdida ? " mascota--perdida" : ""));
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
    texto.append(crear("p", "", "De " + ((m.propietarios && m.propietarios.nombre) || "su familia")));
    if (m.modo_perdida) texto.append(crear("span", "etiqueta-perdida etiqueta-perdida--activa", "Modo búsqueda"));
    const ver = crear("button", "boton boton--pequeno boton--secundario", "Ver ficha");
    ver.type = "button";
    ver.addEventListener("click", () => verFicha(m));
    tarjeta.append(icono, texto, ver);
    if (m.modo_perdida) {
      const compartir = crear("button", "boton boton--pequeno i i-compartir", "Compartir");
      compartir.type = "button";
      compartir.addEventListener("click", () => compartirPerdida(m, true));
      tarjeta.append(compartir);
    }
    const papelesMascota = misPapeles.filter(p=>mascotasDe(p).includes(m.id));
    const nombreDelegante = p=>nombresDelegantes.get(p.propietario_id) || (p.propietario_id===m.propietario_id ? m.propietarios?.nombre : null);
    // Mostrar el origen de cada permiso cuando difiere del titular o hay varias autorizaciones.
    const acciones=crear("div","contactos-delegados");
    papelesMascota.forEach(p=>{
      const nombre=nombreDelegante(p);
      const distinguir=papelesMascota.length>1 || p.propietario_id!==m.propietario_id;
      if(distinguir && !nombre) { acciones.append(crear("p","grupo__nota","No hemos podido identificar a quien te invitó. Recarga antes de cambiar tus permisos.")); return; }
      const dejar=crear("button","enlace enlace--peligro",distinguir ? "Renunciar al permiso de "+nombre : "Dejar de ser contacto de confianza");
      dejar.type="button";
      dejar.addEventListener("click",()=>dejarDeCuidar(p,m,nombre||"quien te invitó",papelesMascota.length>1,dejar));
      acciones.append(dejar);
    });
    if(papelesMascota.length>1) acciones.prepend(crear("p","grupo__nota","Tienes varias autorizaciones para esta mascota. Puedes renunciar a cada una por separado."));
    if(!papelesMascota.length) acciones.append(crear("p","grupo__nota","No hemos podido comprobar quién te ha autorizado. Recarga antes de cambiar tus permisos."));
    tarjeta.append(acciones);
    lista.append(tarjeta);
  });
  // Renuncia a varias mascotas sólo de la autorización que realmente las concede.
  misPapeles.forEach(p=>{
    const asignadas=cuidadas.filter(m=>mascotasDe(p).includes(m.id));
    if(asignadas.length<2 || asignadas.length!==mascotasDe(p).length) return;
    const nombre=nombresDelegantes.get(p.propietario_id);
    if(!nombre) return;
    const todas=crear("button","enlace enlace--peligro","Renunciar a todos los permisos de "+nombre);
    todas.type="button";
    todas.addEventListener("click",()=>dejarDeCuidar(p,null,nombre,true,todas));
    lista.append(todas);
  });
  if (typeof actualizarPlan === "function") actualizarPlan();
}

// Dejar de ser contacto de confianza una mascota (o todas las de una familia, si m es null).
// Su familia recibe una alerta para elegir a otra persona.
async function dejarDeCuidar(papel,m,nombre,compartida,boton) {
  if(boton.disabled) return;
  const nombres=m?m.nombre:listaNombres(cuidadas.filter(x=>mascotasDe(papel).includes(x.id)).map(x=>x.nombre));
  const aclaracion=compartida?" Las autorizaciones de otras personas no se eliminarán.":"";
  if(!confirm("¿Renunciar a la autorización de "+nombre+" para "+nombres+"? Avisaremos a quien te invitó."+aclaracion)) return;
  boton.disabled=true;
  try {
    const {error}=await bd.rpc("dejar_de_cuidar",{p_persona:papel.id,p_mascota:m?m.id:null});
    if(error) throw error;
    let consulta=bd.from("confianza_mascotas").select("mascota_id").eq("persona_id",papel.id);
    if(m) consulta=consulta.eq("mascota_id",m.id);
    const {data:restantes,error:lecturaError}=await consulta;
    if(lecturaError || !restantes || restantes.length) throw lecturaError||Error();
    mostrarAviso(aviso,"Autorización retirada. Las demás autorizaciones se mantienen.");
    await cargarCuidadas();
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
}

function casillaConfianzaFicha(p, marcada, inicial = marcada) {
  const etiqueta = crear("label", "opcion");
  const casilla = crear("input");
  casilla.type = "checkbox";
  casilla.value = p.id;
  casilla.checked = marcada;
  casilla.dataset.inicial = inicial ? "1" : "0";
  etiqueta.append(casilla, " " + p.nombre + (p.estado === "pendiente" ? " (pendiente de aceptar)" : ""));
  return etiqueta;
}

// «Contactos de confianza de Lua»: el título sigue al nombre que se va escribiendo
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
  const sinMascotas = [], fallos = [];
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
  return {sinMascotas,fallos};
}

// Nombres bonitos de cada dato, para la ficha de solo lectura
const NOMBRES_CAMPOS = {
  especie: "Especie", sexo: "Sexo", raza: "Raza o variedad", fecha_nacimiento: "Fecha de nacimiento",
  senas: "Color y señas", alergias: "Alergias", veterinario_nombre: "Veterinario",
  veterinario_telefono: "Teléfono del veterinario", dieta: "Dieta", cuidados: "Cuidados", medicacion: "Medicación", microchip: "Microchip",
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
    llamar.hidden = !dueno.telefono;
    if (dueno.telefono) {
      llamar.textContent = "Llamar a " + (dueno.nombre || "su familia");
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

  aviso.hidden = true;
  mostrarSolo(document.getElementById("ver-ficha"),m.id);
  enfocarFicha(document.getElementById("ver-ficha-titulo"));
}
document.getElementById("boton-cerrar-ver").addEventListener("click", () => mostrarTodo());
document.getElementById("boton-volver-ver").addEventListener("click", () => mostrarTodo());

// ---------- AVISO EN CADENA (SQL 19): orden de los contactos y tiempo de espera ----------
// Editor separado: la lista de contactos sigue mostrando la prioridad confirmada.
let ordenBorrador=null, ordenInicial=null, guardandoOrden=false;
const editorOrden=document.getElementById("editor-orden-contactos");
const abrirOrden=document.getElementById("abrir-orden-contactos");
const estadoOrden=document.getElementById("estado-orden-contactos");
const guardarOrden=document.getElementById("guardar-orden-contactos");
const cancelarOrden=document.getElementById("cancelar-orden-contactos");
function moverPrioridad(ids,desde,hasta){
  if(desde<0||hasta<0||desde>=ids.length||hasta>=ids.length) return [...ids];
  const nuevo=[...ids];
  nuevo.splice(hasta,0,nuevo.splice(desde,1)[0]);
  return nuevo;
}
function pintarOrden(foco){
  const lista=document.getElementById("lista-orden-contactos");
  lista.replaceChildren();
  ordenBorrador.forEach((id,i)=>{
    const p=personas.find(x=>x.id===id);
    const li=crear("li","orden-contacto");
    const numero=crear("span","orden-contacto__numero",String(i+1));
    numero.setAttribute("aria-hidden","true");
    const info=crear("div","orden-contacto__info");
    info.append(crear("strong","",p?.nombre||"Contacto"));
    const elegible=p?.estado==="aceptada" && mascotasDe(p).length;
    info.append(crear("small","",elegible?"Invitación aceptada":"Aún no recibe avisos"));
    const controles=crear("div","orden-contacto__controles");
    [-1,1].forEach(paso=>{
      const boton=crear("button","boton boton--secundario boton--pequeno",paso<0?"↑":"↓");
      boton.type="button";boton.disabled=guardandoOrden||i+paso<0||i+paso>=ordenBorrador.length;
      boton.setAttribute("aria-label",(paso<0?"Avisar antes a ":"Avisar después a ")+(p?.nombre||"contacto"));
      boton.addEventListener("click",()=>{
        if(guardandoOrden)return;
        ordenBorrador=moverPrioridad(ordenBorrador,i,i+paso);
        pintarOrden({id,paso});
      });
      controles.append(boton);
      if(foco?.id===id && foco.paso===paso && !boton.disabled) queueMicrotask(()=>boton.focus());
    });
    li.append(numero,info,controles);lista.append(li);
  });
  guardarOrden.disabled=guardandoOrden||JSON.stringify(ordenInicial)===JSON.stringify(ordenBorrador);
  cancelarOrden.disabled=guardandoOrden;
}
function cerrarOrden(){
  ordenInicial=ordenBorrador=null;editorOrden.hidden=true;estadoOrden.hidden=true;
  abrirOrden.disabled=false;abrirOrden.focus();
}
abrirOrden.addEventListener("click",()=>{
  if(guardandoOrden||!planDatos.contactos||personas.length<2)return;
  ordenInicial=personas.map(p=>p.id);ordenBorrador=[...ordenInicial];
  editorOrden.hidden=false;estadoOrden.hidden=true;abrirOrden.disabled=true;
  pintarOrden();document.getElementById("titulo-orden-contactos").focus();
});
cancelarOrden.addEventListener("click",()=>{if(!guardandoOrden)cerrarOrden();});
async function guardarPrioridadConfirmada(ids,esperado){
  const {data,error}=await bd.rpc("reordenar_contactos_v2",{p_orden:ids,p_esperado:esperado});
  if(error)throw error;
  if(JSON.stringify(data)!==JSON.stringify(ids))throw Error("ORDEN_CONTACTOS_NO_CONFIRMADO");
  return data;
}
guardarOrden.addEventListener("click",async()=>{
  if(guardandoOrden||!ordenBorrador||guardarOrden.disabled||!planDatos.contactos)return;
  guardandoOrden=true;editorOrden.setAttribute("aria-busy","true");pintarOrden();
  try{
    const deseado=[...ordenBorrador];
    await guardarPrioridadConfirmada(deseado,[...ordenInicial]);
    // Solo se cambia la lista mostrada cuando la BD devuelve el orden confirmado.
    if(deseado.every(id=>personas.some(p=>p.id===id))&&personas.length===deseado.length){
      personas=deseado.map((id,i)=>({...personas.find(p=>p.id===id),orden:i+1}));pintarPersonas();
    }
    await cargarPersonas();cerrarOrden();mostrarAviso(aviso,"Prioridad guardada.");
  }catch(error){
    estadoOrden.hidden=false;
    estadoOrden.textContent=error?.message==="ORDEN_CONTACTOS_CAMBIADO"?"La lista ha cambiado. Cancela y vuelve a abrir el editor.":"No hemos podido confirmar la prioridad. Reintenta o cancela y recarga.";
    await cargarPersonas().catch(()=>{});
  }finally{
    guardandoOrden=false;editorOrden.removeAttribute("aria-busy");
    if(ordenBorrador)pintarOrden();
  }
});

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
