/*
  mi-cuenta.js: lo que hace la página mi-cuenta.html
  1. Comprueba que la persona ha entrado (si no, la manda a entrar.html)
  2. Carga sus datos y sus mascotas
  3. Guarda, edita y borra fichas de mascotas (con datos extra y fotos)
*/
const aviso = document.getElementById("aviso");
const formMascota = document.getElementById("form-mascota");
const formPerfil = document.getElementById("form-perfil");
const CARPETA_FOTOS = "fotos-mascotas";   // nombre de la carpeta de fotos en Supabase
let maxFotos = 5;           // se cambia desde el panel de administración (ajuste «Fotos por mascota»)

let usuarioId = null;
let mascotas = [];          // las mascotas cargadas de la base de datos
let editandoId = null;      // id de la mascota que se está editando (null = nueva)
let fotosFicha = [];        // fotos de la ficha abierta: {ruta?, archivo?, vista, perfil, tipo, descripcion, visibilidad}
                            // perfil: true en la foto de perfil (como mucho una)
let fotosABorrar = [];      // rutas de fotos quitadas, se borran al guardar
let fichaAbierta = null;    // la mascota de la ficha abierta (null si es nueva)

// Los campos de la ficha (tienen el mismo nombre en el formulario y en la base de datos)
const CAMPOS_TEXTO = ["nombre", "especie", "sexo", "raza", "fecha_nacimiento", "senas", "alergias",
  "veterinario_nombre", "veterinario_telefono", "dieta", "cuidados", "medicacion", "telefono_en_placa"];
// (El modo búsqueda y su mensaje no están en la ficha: se activan con «Se ha perdido» en la lista)
let codigoTarjeta = null;   // código del QR de tu tarjeta (se carga con tus datos)
let codigoCartel = null, cartelQr = "avisar";   // QR de la placa para puerta y qué enseña

// Quién ve cada dato si el usuario no lo cambia.
// "todos" = cualquiera que escanee la placa · "confianza" = solo contactos de confianza
const VISIBILIDAD_POR_DEFECTO = {
  sexo: "todos", raza: "todos", senas: "todos", alergias: "todos",
  veterinario_nombre: "todos", veterinario_telefono: "todos",
  fecha_nacimiento: "confianza", dieta: "confianza", cuidados: "confianza", medicacion: "confianza",
};
const TEXTO_QUIEN = { todos: "Público", confianza: "Confianza" };

// ---------- Rellenar la lista de especies ----------
const selectEspecie = formMascota.especie;
for (const [grupo, lista] of Object.entries(ESPECIES)) {
  const optgroup = document.createElement("optgroup");
  optgroup.label = grupo;
  lista.forEach(([valor, texto, emoji]) => optgroup.append(new Option(emoji + " " + texto, valor)));
  selectEspecie.append(optgroup);
}

// ---------- Botones "quién lo ve" ----------
// Crea (o actualiza) un botón que cambia entre Todos y Confianza al pulsarlo
function prepararBotonQuien(boton, valor) {
  boton.dataset.valor = valor;
  boton.textContent = TEXTO_QUIEN[valor];
  boton.classList.toggle("quien--confianza", valor === "confianza");
  boton.title = valor === "todos"
    ? "Lo verá cualquiera que escanee la placa. Pulsa para que solo lo vean tus contactos de confianza."
    : "Solo lo verán tus contactos de confianza. Pulsa para que lo vea cualquiera.";
}
function crearBotonQuien(valor, alCambiar) {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "quien";
  prepararBotonQuien(boton, valor);
  boton.addEventListener("click", () => {
    prepararBotonQuien(boton, boton.dataset.valor === "todos" ? "confianza" : "todos");
    if (alCambiar) alCambiar(boton.dataset.valor);
  });
  return boton;
}
formMascota.querySelectorAll("button.quien[data-campo]").forEach((boton) => {
  boton.addEventListener("click", () =>
    prepararBotonQuien(boton, boton.dataset.valor === "todos" ? "confianza" : "todos"));
});

// ---------- 1. ¿HA ENTRADO? ----------
async function empezar() {
  const { data } = await bd.auth.getSession();
  if (!data.session) {
    location.href = "entrar.html";
    return;
  }
  // Viene del botón «Activar mi cuenta» del email de bienvenida
  if (TIPO_DE_ENLACE === "signup") mostrarAviso(aviso, "¡Tu cuenta está activada! Empieza añadiendo a tu mascota.");
  // ¿Venía de una invitación y acaba de confirmar su email? La retomamos.
  const invitacion = localStorage.getItem("invitacion_pendiente");
  localStorage.removeItem("invitacion_pendiente"); // solo una vez
  if (invitacion && /^[a-f0-9]{32}$/.test(invitacion)) {
    location.href = "invitacion.html?codigo=" + invitacion;
    return;
  }
  usuarioId = data.session.user.id;
  document.getElementById("panel").hidden = false;
  const usuario = data.session.user;
  formPerfil.email.value = usuario.email || usuario.new_email || "";
  if (usuario.is_anonymous) mostrarCuentaProvisional(usuario);
  // cargarPersonas y cargarCuidadas están en js/confianza.js
  // cargarAvisos está en js/avisos.js · cargarComunidad, en js/comunidad.js
  await Promise.all([cargarPerfil(), cargarMascotas(), cargarPersonas(), cargarCuidadas(), cargarAvisos(), cargarComunidad()]);
  pintarPersonas();   // otra vez, ya con tus mascotas cargadas (cada persona muestra cuáles cuida)
  if (typeof apuntarInvitacion === "function") apuntarInvitacion().then(cargarInvitaciones);   // js/invitar.js
  elegirPestana(pestanaDeLaDireccion(), { subir: false });
  if (typeof vigilarAlertaActiva === "function") vigilarAlertaActiva();   // «Estoy bien» (js/estoy-bien.js)
  if (typeof quizaAbrirAsistente === "function") quizaAbrirAsistente();   // primera vez: «Tu plan en 3 pasos» (js/asistente.js)
  escucharAvisos();   // avisos nuevos al momento, sin refrescar (js/avisos.js)
}

// Cuenta provisional (empezó con «He perdido a mi mascota»): recordar confirmar el email
function mostrarCuentaProvisional(usuario) {
  const form = document.getElementById("cuenta-provisional");
  form.hidden = false;
  form.email.value = usuario.new_email || "";
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const boton = form.querySelector("button");
    boton.disabled = true;
    const { error } = await bd.auth.updateUser({ email: form.email.value.trim() },
      { emailRedirectTo: location.origin + "/mi-cuenta.html" });
    boton.disabled = false;
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    mostrarAviso(aviso, "Enviado. Mira tu correo (y la carpeta de spam).");
  });
}

// ---------- 2. TUS DATOS ----------
async function cargarPerfil() {
  const { data, error } = await bd.from("propietarios").select("nombre, telefono, codigo_tarjeta, espera_cadena_min, codigo_cartel, cartel_qr").eq("id", usuarioId).single();
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  formPerfil.nombre.value = data.nombre || "";
  formPerfil.telefono.value = data.telefono || "";
  codigoTarjeta = data.codigo_tarjeta;
  codigoCartel = data.codigo_cartel;
  cartelQr = data.cartel_qr || "avisar";
  const opcionQr = document.querySelector('#opciones-cartel-qr input[value="' + cartelQr + '"]');
  if (opcionQr) opcionQr.checked = true;
  if (typeof mostrarEspera === "function") mostrarEspera(data.espera_cadena_min);   // js/confianza.js
  cambiosGuardados(formPerfil);   // recién cargados de la base de datos: sin cambios (js/app.js)
  document.getElementById("saludo-nombre").textContent = (data.nombre || "") + "";
  // Botón de la tarjeta y el llavero en "Para imprimir" con el nombre de la persona
  document.getElementById("boton-pdf-tarjeta").textContent = data.nombre ? "Tarjeta y llavero de " + data.nombre + " (PDF)" : "Tu tarjeta y llavero (PDF)";
}

formPerfil.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { error } = await bd.from("propietarios")
    .update({ nombre: formPerfil.nombre.value.trim(), telefono: formPerfil.telefono.value.trim() || null })
    .eq("id", usuarioId);
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarAviso(aviso, "Tus datos se han guardado");
  cargarPerfil();
});

// ---------- 3. LISTA DE MASCOTAS ----------
async function cargarMascotas() {
  // Tus mascotas: las que creaste y las que compartes como propietario (SQL 21, js/propietarios.js)
  const compartidas = typeof idsCompartidas === "function" ? await idsCompartidas() : [];
  const filtro = "propietario_id.eq." + usuarioId + (compartidas.length ? ",id.in.(" + compartidas.join(",") + ")" : "");
  const { data, error } = await bd.from("mascotas").select("*").or(filtro).order("creado_en");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mascotas = data;
  pintarMascotas();
}

// Las fotos son privadas: pedimos a Supabase enlaces que caducan en 1 hora
async function enlacesDeFotos(rutas) {
  if (rutas.length === 0) return {};
  const { data, error } = await bd.storage.from(CARPETA_FOTOS).createSignedUrls(rutas, 3600);
  if (error) return {};
  const enlaces = {};
  data.forEach((d) => { if (d.signedUrl) enlaces[d.path] = d.signedUrl; });
  return enlaces;
}

async function pintarMascotas() {
  const lista = document.getElementById("lista-mascotas");
  lista.innerHTML = "";
  document.getElementById("sin-mascotas").hidden = mascotas.length > 0;
  // Su foto de perfil (fotoDePerfil: js/especies.js); si no tiene, el emoji de su especie
  const portadas = await enlacesDeFotos(mascotas.map((m) => fotoDePerfil(m.fotos)).filter(Boolean).map((f) => f.ruta));

  mascotas.forEach((m) => {
    // Creamos la tarjeta pieza a pieza con textContent: así nadie puede
    // colar código raro escribiéndolo en el nombre de su mascota.
    const tarjeta = document.createElement("article");
    tarjeta.className = "mascota" + (m.modo_perdida ? " mascota--perdida" : "");

    const icono = document.createElement("div");
    icono.className = "mascota__icono";
    const perfil = fotoDePerfil(m.fotos);
    const portada = perfil && portadas[perfil.ruta];
    if (portada) {
      const img = document.createElement("img");
      img.src = portada;
      img.alt = "Foto de " + m.nombre;
      icono.append(img);
    } else {
      icono.textContent = emojiDeEspecie(m.especie);
    }

    const texto = document.createElement("div");
    const nombre = document.createElement("h3");
    nombre.textContent = m.nombre;
    const detalle = document.createElement("p");
    detalle.textContent = [nombreDeEspecie(m.especie), m.raza].filter(Boolean).join(" · ");
    texto.append(nombre, detalle);

    const editar = document.createElement("button");
    editar.className = "boton boton--pequeno boton--secundario";
    editar.textContent = "Editar";
    editar.addEventListener("click", () => abrirFicha(m));

    const botones = document.createElement("div");
    botones.className = "mascota__botones";
    botones.append(editar);

    // En casa: Editar, y debajo la línea "En casa · Se ha perdido"
    // En búsqueda: primero el recuadro con todo lo de la búsqueda, y Editar al final
    if (m.modo_perdida) tarjeta.append(icono, texto, barraModoBusqueda(m), botones);
    else tarjeta.append(icono, texto, botones, barraModoBusqueda(m));
    lista.append(tarjeta);
  });
  pintarBotonesPlacas();
  pintarAvisosSinFoto();
  if (typeof actualizarPlan === "function") actualizarPlan();   // js/plan.js
}

// Recuadros amarillos «X aún no tiene foto» (solo en el apartado Mascotas): uno por cada mascota
// sin foto de perfil (aunque tenga imágenes adicionales). Se quita al ponerle foto o al tocar «No quiero añadir foto aún»
// (lo recordamos en este aparato, para cada mascota).
const claveSinFoto = (m) => "alertapatas-sin-foto-" + m.id;
function pintarAvisosSinFoto() {
  const caja = document.getElementById("avisos-sin-foto");
  caja.innerHTML = "";
  mascotas.filter((m) => !fotoDePerfil(m.fotos)).forEach((m) => {
    try { if (localStorage.getItem(claveSinFoto(m))) return; } catch (e) { /* sin guardar: se enseña */ }
    const recuadro = document.createElement("div");
    recuadro.className = "caja-comunidad invitar-comunidad aviso-sin-foto";
    const texto = document.createElement("p");
    const titulo = document.createElement("strong");
    titulo.textContent = m.nombre + " aún no tiene foto de perfil";
    texto.append(titulo, document.createElement("br"),
      "Te aconsejamos añadirla: si " + m.nombre + " se pierde, su foto ayuda muchísimo a reconocer a " + m.nombre + ". " +
      "Sale en su ficha, en el cartel de búsqueda y en las alertas.");
    const botones = document.createElement("div");
    botones.className = "botones";
    const anadir = document.createElement("button");
    anadir.type = "button";
    anadir.className = "boton boton--pequeno boton--secundario";
    anadir.textContent = "Añadir foto de " + m.nombre;
    anadir.addEventListener("click", async () => {
      await abrirFicha(m);
      document.getElementById("foto-perfil").closest("fieldset").scrollIntoView({ behavior: "smooth", block: "center" });
    });
    const no = document.createElement("button");
    no.type = "button";
    no.className = "enlace";
    no.textContent = "No quiero añadir foto aún";
    no.addEventListener("click", () => {
      try { localStorage.setItem(claveSinFoto(m), "1"); } catch (e) { /* sin guardar, no pasa nada */ }
      recuadro.remove();
    });
    botones.append(anadir, no);
    recuadro.append(texto, botones);
    caja.append(recuadro);
  });
}

// En "Para imprimir": un botón por mascota para descargar el PDF de su placa (js/pdfs.js)
function pintarBotonesPlacas() {
  const caja = document.getElementById("botones-placas");
  caja.innerHTML = "";
  mascotas.forEach((m) => {
    const placa = document.createElement("button");
    placa.type = "button";
    placa.className = "boton boton--pequeno boton--secundario i i-documento";
    placa.textContent = "Placa de " + m.nombre + " (PDF)";
    placa.title = "Descargar el diseño de su placa con QR (PDF)";
    placa.addEventListener("click", () => pdfPlaca(m));
    caja.append(placa);
  });
}

// Comparte su ficha de búsqueda: funciona como cartel de "se busca" (sin teléfono)
async function compartirPerdida(m, deOtraPersona = false) {
  const enlace = DOMINIO + "/p/" + (m.codigo_compartir || m.codigo_placa) + "?desde=enlace";   // DOMINIO está en js/pdfs.js
  // codigo_compartir (SQL 28): la misma ficha, pero sin tu teléfono (solo se ve al escanear la placa)
  const texto = "Estamos buscando a " + m.nombre + ". Si ves a " + m.nombre + ", entra aquí para " +
    (deOtraPersona ? "avisar a su familia:" : "avisarme:");
  if (navigator.share) {
    try { await navigator.share({ title: "Estamos buscando a " + m.nombre, text: texto, url: enlace }); } catch {}
  } else {
    window.open("https://wa.me/?text=" + encodeURIComponent(texto + " " + enlace), "_blank");
  }
}

// Prepara los datos del cartel de búsqueda: su foto de perfil (si no tiene, sale una huella) y el teléfono público
async function descargarCartelBusqueda(m, boton) {
  boton.disabled = true;
  const fotoPublica = fotoDePerfil(m.fotos);
  const enlaces = fotoPublica ? await enlacesDeFotos([fotoPublica.ruta]) : {};
  const telefono = m.telefono_en_placa === "nunca" ? null : formPerfil.telefono.value.trim() || null;
  try {
    await pdfCartelBusqueda({ mascota: m, telefono, foto: fotoPublica ? enlaces[fotoPublica.ruta] : null });
  } finally {
    boton.disabled = false;
  }
}

// Lo del modo búsqueda en cada tarjeta, todo en un mismo sitio:
//   en casa     → "En casa" + botón "Se ha perdido"
//   en búsqueda → recuadro "Estamos buscando a…" con Compartir, Cartel,
//                 "Nuevo avistamiento" y "¡Ya está en casa!"
function barraModoBusqueda(m) {
  const barra = document.createElement("div");
  const boton = document.createElement("button");
  boton.type = "button";
  if (m.modo_perdida) {
    barra.className = "modo-busqueda modo-busqueda--activo";
    const titulo = document.createElement("p");
    titulo.className = "modo-busqueda__titulo";
    titulo.textContent = "Estamos buscando a " + m.nombre;
    barra.append(titulo);
    if (m.perdida_desde) {
      const desde = document.createElement("p");
      desde.className = "modo-busqueda__desde";
      desde.textContent = desdeCuando(m.perdida_desde);   // está en js/conexion.js
      barra.append(desde);
    }
    // Compartir su página (sirve de cartel de "se busca") y cartel en PDF para imprimir
    const compartir = document.createElement("button");
    compartir.type = "button";
    compartir.className = "boton boton--pequeno i i-compartir";
    compartir.textContent = "Compartir";
    compartir.title = "Comparte su página en WhatsApp o redes para que más gente ayude a buscar";
    compartir.addEventListener("click", () => compartirPerdida(m));
    const cartel = document.createElement("button");
    cartel.type = "button";
    cartel.className = "boton boton--pequeno boton--secundario i i-imprimir";
    cartel.textContent = "Cartel";
    cartel.title = "Descargar un cartel de búsqueda para imprimir y repartir (PDF)";
    cartel.addEventListener("click", () => descargarCartelBusqueda(m, cartel));   // está en js/pdfs.js
    const fila = document.createElement("div");
    fila.className = "modo-busqueda__fila";
    fila.append(compartir, cartel);
    // Si la han visto en otro sitio: se cambia la zona y se avisa a la comunidad de allí
    const mover = document.createElement("button");
    mover.type = "button";
    mover.className = "enlace i i-ubicacion";
    mover.textContent = "Nuevo avistamiento";
    mover.addEventListener("click", () => moverBusqueda(m));   // está en js/comunidad.js
    // El mensaje para quien encuentre a la mascota (sale en su ficha y en el cartel): se puede cambiar cuando se quiera
    const mensaje = document.createElement("button");
    mensaje.type = "button";
    mensaje.className = "enlace i i-editar";
    mensaje.textContent = "Cambiar mensaje";
    mensaje.title = m.mensaje_perdida ? "Ahora: «" + m.mensaje_perdida + "»" : "Todavía no has escrito ningún mensaje";
    mensaje.addEventListener("click", () => cambiarMensajeBusqueda(m));
    const enlaces = document.createElement("div");
    enlaces.className = "modo-busqueda__enlaces";
    enlaces.append(mover, mensaje);
    boton.className = "boton boton--pequeno boton--verde i i-casa";
    boton.textContent = "¡Ya está en casa!";
    barra.append(fila, enlaces, boton);
  } else {
    barra.className = "modo-busqueda";
    const estado = document.createElement("p");
    estado.className = "modo-busqueda__en-casa i i-casa";
    estado.textContent = "En casa";
    boton.className = "boton boton--pequeno boton--alerta i i-buscar";
    boton.textContent = "Se ha perdido";
    boton.title = "Activa el modo búsqueda: avisamos a quien escanee su placa, a tus contactos de confianza y a la comunidad";
    barra.append(estado, boton);
  }
  boton.addEventListener("click", () => cambiarModoPerdida(m, boton));
  return barra;
}

// Activa o desactiva el modo perdida desde la lista
async function cambiarModoPerdida(m, etiqueta) {
  const activar = !m.modo_perdida;
  const cambios = { modo_perdida: activar };
  let volvio = null;   // al quitar el modo búsqueda: ¿ha vuelto a casa? (solo para estadísticas)
  if (!activar) {
    const respuesta = await preguntarSiHaVuelto(m);
    if (respuesta === "cancelar") return;
    volvio = respuesta === "volvio";
  }
  if (activar) {
    // Ventana con el mapa: dónde se perdió y si avisamos a la comunidad (js/comunidad.js)
    const donde = await preguntarDondeSePerdio(m);
    if (!donde) return;
    Object.assign(cambios, { busqueda_latitud: donde.latitud, busqueda_longitud: donde.longitud,
      avisar_comunidad: donde.avisar, mensaje_perdida: donde.mensaje });
  }
  etiqueta.disabled = true;
  const { error } = await bd.from("mascotas").update(cambios).eq("id", m.id);
  etiqueta.disabled = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  if (volvio !== null) bd.rpc("registrar_fin_busqueda", { p_mascota_id: m.id, p_volvio: volvio }).then(() => {});
  if (volvio === false) {
    mostrarAviso(aviso, "Modo búsqueda desactivado para " + m.nombre + ". Ojalá esté muy pronto en casa.");
    return cargarMascotas();
  }
  mostrarAviso(aviso, activar
    ? "Modo búsqueda activado para " + m.nombre + ". ¡Mucho ánimo, seguro que vuelve pronto!" +
      (cambios.avisar_comunidad ? " Estamos avisando a la Comunidad AlertaPatas de la zona." : "") +
      " Ya tienes su cartel para imprimir en el botón Cartel."
    : "¡Qué alegría! " + m.nombre + " ya está en casa.");
  cargarMascotas();
}

// «Cambiar mensaje» (mascota en búsqueda): el texto para quien encuentre a la mascota
async function cambiarMensajeBusqueda(m) {
  const ventana = document.getElementById("ventana-mensaje");
  const texto = ventana.querySelector("textarea");
  document.getElementById("mensaje-nombre").textContent = m.nombre;
  texto.value = m.mensaje_perdida || "";
  ventana.returnValue = "";
  const guardar = await new Promise((resolver) => {
    ventana.addEventListener("close", () => resolver(ventana.returnValue === "guardar"), { once: true });   // Esc = cancelar
    ventana.showModal();
    texto.focus();
  });
  if (!guardar) return;
  const { error } = await bd.from("mascotas").update({ mensaje_perdida: texto.value.trim() || null }).eq("id", m.id);
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarAviso(aviso, "Mensaje guardado");
  cargarMascotas();
}

// Ventana "¿Ha vuelto a casa?" → devuelve "volvio", "otro" o "cancelar"
function preguntarSiHaVuelto(m) {
  const ventana = document.getElementById("ventana-vuelta");
  cerrarInfo("nota-vuelta");
  document.getElementById("vuelta-titulo").textContent = "¿" + m.nombre + " ha vuelto a casa?";
  ventana.returnValue = "cancelar";
  return new Promise((resolver) => {
    ventana.addEventListener("close", () => resolver(ventana.returnValue || "cancelar"), { once: true });
    ventana.showModal();
  });
}

// ---------- 4. OTROS DATOS (los que añade el usuario) ----------
const listaExtra = document.getElementById("lista-extra");

function anadirFilaExtra(dato = { nombre: "", valor: "", visibilidad: "confianza" }) {
  const fila = document.createElement("div");
  fila.className = "extra";

  const cabecera = document.createElement("div");
  cabecera.className = "campo__cabecera";
  const nombre = document.createElement("input");
  nombre.type = "text";
  nombre.className = "extra__nombre";
  nombre.placeholder = "Nombre del dato (ej.: Nº de chip)";
  nombre.maxLength = 60;
  nombre.required = true;
  nombre.value = dato.nombre;
  const quien = crearBotonQuien(dato.visibilidad || "confianza");
  cabecera.append(nombre, quien);

  const valor = document.createElement("textarea");
  valor.className = "extra__valor";
  valor.rows = 2;
  valor.maxLength = 1000;
  valor.placeholder = "Escribe aquí la información";
  valor.value = dato.valor;

  const quitar = document.createElement("button");
  quitar.type = "button";
  quitar.className = "enlace enlace--peligro";
  quitar.textContent = "Borrar este dato";
  quitar.addEventListener("click", () => { fila.remove(); actualizarBotonExtra(); });

  fila.append(cabecera, valor, quitar);
  listaExtra.append(fila);
  actualizarBotonExtra();
  return nombre;
}
function actualizarBotonExtra() {
  document.getElementById("boton-anadir-extra").hidden = listaExtra.children.length >= 20;
}
document.getElementById("boton-anadir-extra").addEventListener("click", () => anadirFilaExtra().focus());

function leerExtras() {
  return [...listaExtra.querySelectorAll(".extra")]
    .map((fila) => ({
      nombre: fila.querySelector(".extra__nombre").value.trim(),
      valor: fila.querySelector(".extra__valor").value.trim(),
      visibilidad: fila.querySelector(".quien").dataset.valor,
    }))
    .filter((d) => d.nombre !== "");
}

// ---------- 5. FOTOS ----------
// Dos huecos independientes:
//  · Foto de perfil (opcional, solo una): la mascota. Sale en su ficha (al escanear la placa),
//    en el cartel de búsqueda, en las alertas y en la Comunidad, y siempre la ve todo el mundo.
//  · Imágenes adicionales: cada una dice qué muestra (medicina, comida…) y quién la ve.
// Se guarda en cada foto «perfil: true/false» (la de perfil, la primera de la lista).
// Tocar una foto la cambia por otra (por ejemplo, si cambia su medicina).
const listaFotos = document.getElementById("lista-fotos");
const huecoPerfil = document.getElementById("foto-perfil");
const entradaFoto = document.getElementById("f-foto");               // + Añadir imagen adicional
const entradaPerfil = document.getElementById("f-foto-perfil");      // + Añadir foto de perfil
const entradaCambiar = document.getElementById("f-foto-cambiar");    // tocar una foto para cambiarla
let fotoACambiar = null;

// El límite de fotos lo decide el panel de administración (cuenta la de perfil y las adicionales)
bd.from("ajustes").select("valor").eq("clave", "mascota_fotos_max").maybeSingle().then(({ data }) => {
  if (data) maxFotos = Number(data.valor) || maxFotos;
  document.getElementById("fotos-limite").textContent = "(hasta " + maxFotos + ", opcional)";
  if (!formMascota.hidden) pintarFotos();
});

// Avisa al formulario de que algo ha cambiado (para el aviso de cambios sin guardar)
const fichaCambiada = () => formMascota.dispatchEvent(new Event("input", { bubbles: true }));

const perfilDeLaFicha = () => fotosFicha.find((f) => f.perfil) || null;

function crearSelectorTipo(foto, detalle) {
  const select = document.createElement("select");
  select.className = "foto__tipo";
  select.setAttribute("aria-label", "¿Qué muestra?");
  TIPOS_FOTO.forEach(([valor, texto, emoji]) => select.append(new Option(emoji + " " + texto, valor)));
  select.value = foto.tipo;
  select.addEventListener("change", () => {
    foto.tipo = select.value;
    pintarFotos();   // «Hacer foto de perfil» solo sale en las de tipo 🐾 La mascota
    fichaCambiada();
  });
  return select;
}

// Una imagen adicional de la mascota pasa a ser la foto de perfil.
// Si ya había una, se intercambian: la antigua pasa a imágenes adicionales (como 🐾 La mascota).
function hacerFotoDePerfil(foto) {
  const antigua = perfilDeLaFicha();
  if (antigua) Object.assign(antigua, { perfil: false, tipo: "mascota" });
  foto.perfil = true;
  foto.visibilidad = "todos";
  pintarFotos({ animar: true });
  fichaCambiada();
}

// «Borrar foto»: primero pregunta (ventana con la foto en pequeño). Se borra de verdad al guardar la ficha.
// Nada se mueve solo: si se borra la de perfil, el hueco se queda vacío.
async function borrarFoto(foto) {
  let texto = "Se borrará del todo cuando pulses «Guardar ficha».";
  if (foto.perfil) texto += " Tu mascota se quedará sin foto de perfil.";
  if (!(await confirmarBorrarFoto(foto, texto))) return;
  if (foto.ruta) fotosABorrar.push(foto.ruta);
  fotosFicha.splice(fotosFicha.indexOf(foto), 1);
  pintarFotos({ animar: true });
  fichaCambiada();
}

function confirmarBorrarFoto(foto, texto) {
  const ventana = document.getElementById("ventana-borrar-foto");
  document.getElementById("borrar-foto-vista").src = foto.vista || "";
  document.getElementById("borrar-foto-texto").textContent = texto;
  return new Promise((resolver) => {
    ventana.returnValue = "";
    ventana.addEventListener("close", () => resolver(ventana.returnValue === "borrar"), { once: true });   // Esc = cancelar
    ventana.showModal();
  });
}

// La imagen, dentro de un botón: al tocarla se elige otra foto que la sustituye.
// Con ratón, «Cambiar foto» aparece al pasar por encima; en el móvil se ve siempre.
function crearImagenCambiable(foto, alt) {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "foto__cambiar";
  boton.title = "Toca para cambiar esta foto por otra";
  boton.setAttribute("aria-label", "Cambiar esta foto por otra");
  const img = document.createElement("img");
  img.src = foto.vista || "";
  img.alt = alt;
  const etiqueta = document.createElement("span");
  etiqueta.className = "foto__cambiar-texto";
  etiqueta.textContent = "Cambiar foto";
  boton.append(img, etiqueta);
  boton.addEventListener("click", () => {
    fotoACambiar = foto;
    entradaCambiar.click();
  });
  return boton;
}

function crearBotonBorrar(foto) {
  const borrar = document.createElement("button");
  borrar.type = "button";
  borrar.className = "enlace enlace--peligro";
  borrar.textContent = "Borrar foto";
  borrar.addEventListener("click", () => borrarFoto(foto));
  return borrar;
}

function pintarFotos({ animar = false } = {}) {
  // Para la animación: dónde estaba cada foto antes de volver a pintarlas
  const antes = new Map();
  if (animar) formMascota.querySelectorAll(".fotos--ficha .foto").forEach((caja) => antes.set(caja.foto, caja.getBoundingClientRect()));
  const caben = fotosFicha.length < maxFotos;

  // Foto de perfil
  huecoPerfil.innerHTML = "";
  const perfil = perfilDeLaFicha();
  if (perfil) {
    const caja = document.createElement("div");
    caja.className = "foto foto--principal";
    caja.foto = perfil;
    const quien = document.createElement("span");
    quien.className = "quien quien--fijo";
    quien.textContent = TEXTO_QUIEN.todos;
    quien.title = "La foto de perfil la ve todo el mundo: sirve para reconocer a tu mascota.";
    const pie = document.createElement("div");
    pie.className = "foto__pie";
    pie.append(quien, crearBotonBorrar(perfil));
    caja.append(crearImagenCambiable(perfil, "Foto de perfil"), pie);
    huecoPerfil.append(caja);
  }
  document.getElementById("boton-anadir-perfil").hidden = !!perfil || !caben;

  // Imágenes adicionales
  listaFotos.innerHTML = "";
  fotosFicha.filter((f) => !f.perfil).forEach((foto, i) => {
    const caja = document.createElement("div");
    caja.className = "foto";
    caja.foto = foto;

    const detalle = document.createElement("input");
    detalle.type = "text";
    detalle.maxLength = 120;
    detalle.value = foto.descripcion || "";
    detalle.setAttribute("aria-label", "Nombre o detalle");
    detalle.placeholder = TIPOS_FOTO.find(([v]) => v === foto.tipo)[3];
    detalle.addEventListener("input", () => (foto.descripcion = detalle.value));
    const tipo = crearSelectorTipo(foto, detalle);

    const pie = document.createElement("div");
    pie.className = "foto__pie";
    pie.append(crearBotonQuien(foto.visibilidad, (v) => { foto.visibilidad = v; fichaCambiada(); }), crearBotonBorrar(foto));

    caja.append(crearImagenCambiable(foto, foto.descripcion || "Imagen " + (i + 1)));
    // Solo una foto de la mascota puede ser la de perfil
    if (foto.tipo === "mascota") {
      const estrella = document.createElement("button");
      estrella.type = "button";
      estrella.className = "foto__estrella";
      estrella.textContent = "Hacer foto de perfil";
      estrella.addEventListener("click", () => hacerFotoDePerfil(foto));
      caja.append(estrella);
    }
    caja.append(tipo, detalle, pie);
    listaFotos.append(caja);
  });
  document.getElementById("boton-anadir-foto").hidden = !caben;
  programarVistaPrevia();

  // Animación: cada foto sale de donde estaba y se desliza a su sitio nuevo
  if (!animar || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  formMascota.querySelectorAll(".fotos--ficha .foto").forEach((caja) => {
    const desde = antes.get(caja.foto);
    if (!desde) return;
    const hasta = caja.getBoundingClientRect();
    const dx = desde.left - hasta.left, dy = desde.top - hasta.top;
    if (!dx && !dy) return;
    caja.animate(
      [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0, 0)" }],
      { duration: 450, easing: "cubic-bezier(.2,.8,.2,1)" });
    if (caja.classList.contains("foto--principal")) {
      caja.animate([{ boxShadow: "0 0 0 6px var(--amarillo)" }, { boxShadow: "0 0 0 0 transparent" }],
        { duration: 900, delay: 300, easing: "ease-out" });
    }
  });
}

// Hace la foto más pequeña (máx. 1600 px) antes de subirla.
// Así ocupa menos y, de paso, se borran los datos ocultos de la foto (como el GPS).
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

// Lee la foto elegida y la reduce. Devuelve null si no se puede leer.
async function leerFotoElegida(entrada) {
  const archivo = entrada.files[0];
  entrada.value = "";
  if (!archivo) return null;
  try {
    const reducida = await reducirFoto(archivo);
    return { archivo: reducida, vista: URL.createObjectURL(reducida) };
  } catch {
    mostrarAviso(aviso, "No hemos podido leer esa foto. Prueba con otra (JPG o PNG).", "error");
    return null;
  }
}

// + Añadir imagen adicional
entradaFoto.addEventListener("change", async () => {
  if (fotosFicha.length >= maxFotos) return;
  const nueva = await leerFotoElegida(entradaFoto);
  if (!nueva) return;
  fotosFicha.push({ ...nueva, perfil: false, tipo: "mascota", descripcion: "", visibilidad: "todos" });
  pintarFotos();
  fichaCambiada();
});

// + Añadir foto de perfil (va la primera)
entradaPerfil.addEventListener("change", async () => {
  if (fotosFicha.length >= maxFotos || perfilDeLaFicha()) return;
  const nueva = await leerFotoElegida(entradaPerfil);
  if (!nueva) return;
  fotosFicha.unshift({ ...nueva, perfil: true, tipo: "mascota", descripcion: "", visibilidad: "todos" });
  pintarFotos();
  fichaCambiada();
});

// Tocar una foto: se cambia por otra y se queda con lo demás (qué muestra, detalle, quién la ve).
// La antigua se borra al guardar.
entradaCambiar.addEventListener("change", async () => {
  const foto = fotoACambiar;
  fotoACambiar = null;
  if (!foto) return;
  const nueva = await leerFotoElegida(entradaCambiar);
  if (!nueva) return;
  if (foto.ruta) fotosABorrar.push(foto.ruta);
  delete foto.ruta;   // es una foto nueva: se sube al guardar
  Object.assign(foto, nueva);
  pintarFotos();
  fichaCambiada();
  mostrarAviso(aviso, "Foto cambiada. Pulsa «Guardar ficha» para guardarla.");
});

// ---------- 5b. LO QUE SE VE AL ESCANEAR SU PLACA (vista previa) ----------
// Una copia en pequeño de la página de su placa, hecha con lo que hay ahora en la ficha
// (aunque no esté guardado): foto de perfil, nombre, datos e imágenes Públicos y el teléfono.
// Dos pestañas: «Por defecto» y «Modo búsqueda» (aviso, mensaje y zona).
const NOMBRES_PLACA = {
  sexo: "Sexo", raza: "Raza", fecha_nacimiento: "Fecha de nacimiento", senas: "Cómo reconocerme",
  alergias: "Alergias", veterinario_nombre: "Mi veterinario", veterinario_telefono: "Teléfono del veterinario",
  dieta: "Dieta", cuidados: "Cuidados", medicacion: "Medicación",
};
const SEXOS_PLACA = { macho: "Macho", hembra: "Hembra", desconocido: "No se sabe" };
let vistaPlaca = "normal";

function crearEn(padre, etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto;
  padre.append(el);
  return el;
}

function pintarVistaPrevia() {
  const caja = document.getElementById("vista-placa-movil");
  if (formMascota.hidden) return;
  caja.innerHTML = "";
  const busqueda = vistaPlaca === "busqueda";
  const nombre = formMascota.nombre.value.trim() || "tu mascota";

  if (busqueda) {
    const banda = crearEn(caja, "div", "vista-placa__banda");
    crearEn(banda, "strong", "", "¡Ayúdame a volver a casa!");
    crearEn(banda, "span", "", "Mi familia me está buscando.");
    const mensaje = fichaAbierta && fichaAbierta.modo_perdida && fichaAbierta.mensaje_perdida;
    crearEn(banda, "em", "", mensaje ? "«" + mensaje + "»"
      : "(Aquí saldrá el mensaje que escribas al pulsar «Se ha perdido»)");
    crearEn(caja, "p", "vista-placa__zona", "Se perdió por esta zona (mapa con la zona aproximada)");
  }

  const presentacion = crearEn(caja, "div", "vista-placa__presentacion");
  const perfil = perfilDeLaFicha();
  if (perfil && perfil.vista) {
    const img = crearEn(presentacion, "img", "vista-placa__foto");
    img.src = perfil.vista;
    img.alt = "Foto de perfil";
  } else {
    crearEn(presentacion, "div", "vista-placa__emoji", emojiDeEspecie(formMascota.especie.value));
  }
  crearEn(presentacion, "strong", "", "Hola, soy " + nombre);

  // Teléfono de «Tus datos», según el desplegable
  const cuando = formMascota.telefono_en_placa.value;
  const telefono = formPerfil.telefono.value.trim();
  document.getElementById("falta-telefono").hidden = !!telefono || cuando === "nunca";
  const botones = crearEn(caja, "div", "vista-placa__botones");
  if (telefono && (cuando === "siempre" || (cuando === "perdida" && busqueda))) {
    crearEn(botones, "span", "vista-placa__boton", "Llamar a mi familia");
    crearEn(botones, "span", "vista-placa__boton", "WhatsApp");
  }
  crearEn(botones, "span", "vista-placa__boton vista-placa__boton--principal", "He encontrado a " + nombre);

  // Datos marcados Público (y los «otros datos» públicos)
  const datos = [];
  formMascota.querySelectorAll("button.quien[data-campo]").forEach((b) => {
    const campo = b.dataset.campo;
    let valor = formMascota[campo] ? formMascota[campo].value.trim() : "";
    if (b.dataset.valor !== "todos" || !valor) return;
    if (campo === "sexo") valor = SEXOS_PLACA[valor] || valor;
    if (campo === "fecha_nacimiento") valor = new Date(valor).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
    datos.push([NOMBRES_PLACA[campo] || campo, valor]);
  });
  leerExtras().filter((d) => d.visibilidad === "todos" && d.valor).forEach((d) => datos.push([d.nombre, d.valor]));
  if (datos.length) {
    crearEn(caja, "p", "vista-placa__titulo", "Lo que debes saber de mí");
    const lista = crearEn(caja, "dl", "vista-placa__datos");
    datos.forEach(([n, v]) => { crearEn(lista, "dt", "", n); crearEn(lista, "dd", "", v); });
  }

  // Imágenes adicionales públicas
  const publicas = fotosFicha.filter((f) => !f.perfil && f.visibilidad === "todos" && f.vista);
  if (publicas.length) {
    const fila = crearEn(caja, "div", "vista-placa__imagenes");
    publicas.forEach((f) => {
      const figura = crearEn(fila, "figure", "");
      const img = crearEn(figura, "img", "");
      img.src = f.vista;
      img.alt = "";
      crearEn(figura, "figcaption", "", pieDeFoto(f));
    });
  }
  if (!datos.length && !publicas.length) {
    crearEn(caja, "p", "vista-placa__vacio", "No hay datos ni imágenes marcados Público: solo se verán su nombre y el botón de aviso.");
  }
}

// Se repinta al tocar cualquier cosa de la ficha (un dato,/, una foto…)
let vistaPendiente = false;
function programarVistaPrevia() {
  if (vistaPendiente) return;
  vistaPendiente = true;
  requestAnimationFrame(() => { vistaPendiente = false; pintarVistaPrevia(); });
}
["input", "change", "click"].forEach((ev) => formMascota.addEventListener(ev, programarVistaPrevia));
document.querySelectorAll(".vista-placa__pestanas [data-vista]").forEach((b) => b.addEventListener("click", () => {
  vistaPlaca = b.dataset.vista;
  document.querySelectorAll(".vista-placa__pestanas [data-vista]").forEach((x) => x.setAttribute("aria-selected", x === b ? "true" : "false"));
  pintarVistaPrevia();
}));

// ---------- 6. ABRIR / CERRAR LA FICHA ----------
async function abrirFicha(mascota) {
  formMascota.reset();
  editandoId = mascota ? mascota.id : null;
  document.getElementById("titulo-ficha").textContent = mascota ? "Ficha de " + mascota.nombre : "Nueva mascota";
  document.getElementById("boton-borrar-mascota").hidden = !mascota;
  if (typeof pintarPropietarios === "function") pintarPropietarios(mascota);   // js/propietarios.js

  // Datos normales y su "quién lo ve"
  const visibilidad = { ...VISIBILIDAD_POR_DEFECTO, ...(mascota ? mascota.visibilidad : {}) };
  CAMPOS_TEXTO.forEach((campo) => (formMascota[campo].value = mascota ? mascota[campo] || "" : ""));
  // «Añadir más detalles» se abre solo si ya hay algo dentro; si no, queda plegado
  document.getElementById("mas-detalles").open = !!mascota && (["sexo", "raza", "fecha_nacimiento", "senas"].some((c) => mascota[c]) ||
    (mascota.campos_extra || []).length > 0 || (mascota.fotos || []).some((f) => !f.perfil));
  if (!mascota) formMascota.especie.value = "perro";
  if (!formMascota.telefono_en_placa.value) formMascota.telefono_en_placa.value = "perdida";
  fichaAbierta = mascota;
  formMascota.querySelectorAll("button.quien[data-campo]").forEach((boton) =>
    prepararBotonQuien(boton, visibilidad[boton.dataset.campo] || "confianza"));

  // Otros datos
  listaExtra.innerHTML = "";
  (mascota ? mascota.campos_extra : []).forEach((dato) => anadirFilaExtra(dato));
  actualizarBotonExtra();

  // Fotos
  fotosABorrar = [];
  const perfil = mascota ? fotoDePerfil(mascota.fotos) : null;   // js/especies.js
  fotosFicha = (mascota ? mascota.fotos : []).map((f) => ({ ...f, tipo: tipoDeFoto(f), perfil: f === perfil }));
  // La de perfil es siempre la mascota y la ve todo el mundo
  const nuevaPerfil = perfilDeLaFicha();
  if (nuevaPerfil) Object.assign(nuevaPerfil, { visibilidad: "todos", tipo: "mascota" });
  const enlaces = await enlacesDeFotos(fotosFicha.map((f) => f.ruta));
  fotosFicha.forEach((f) => (f.vista = enlaces[f.ruta]));
  pintarFotos();

  // Sus contactos de confianza (js/confianza.js)
  pintarConfianzaFicha(mascota ? mascota.id : null);

  mostrarSolo(formMascota);
  // Vista previa de la placa: empieza en «Por defecto»
  vistaPlaca = "normal";
  document.querySelectorAll(".vista-placa__pestanas [data-vista]").forEach((b) => b.setAttribute("aria-selected", b.dataset.vista === "normal" ? "true" : "false"));
  pintarVistaPrevia();
  aviso.hidden = true;
  formMascota.scrollIntoView({ behavior: "smooth" });
}

function cerrarFicha() {
  cambiosGuardados(formMascota);   // guardada, borrada o cancelada: ya no hay nada pendiente (js/app.js)
  mostrarTodo();
  editandoId = null;
}

// ---------- APARTADOS (la barra de abajo: Tu plan, Alertas y Ajustes) ----------
// Solo se ve un apartado cada vez. Las fichas (editar mascota o ver una que te confían)
// tapan el apartado mientras están abiertas y, al cerrarlas, se vuelve a él.
const PESTANAS = ["plan", "alertas", "ajustes"];
// Nombres antiguos (enlaces guardados, emails): a qué apartado van ahora
const PESTANAS_ANTIGUAS = { mascotas: "plan", confianza: "plan", comunidad: "ajustes", cuenta: "ajustes" };
let pestanaActual = "plan";

function elegirPestana(nombre, { subir = true } = {}) {
  nombre = PESTANAS_ANTIGUAS[nombre] || nombre;
  if (!PESTANAS.includes(nombre)) nombre = "plan";
  pestanaActual = nombre;
  formMascota.hidden = true;
  document.getElementById("ver-ficha").hidden = true;
  PESTANAS.forEach((p) => (document.getElementById("apartado-" + p).hidden = p !== nombre));
  document.getElementById("saludo").hidden = nombre !== "plan";   // «Hola, …» solo en Tu plan; Ajustes lleva su título
  document.querySelectorAll("#barra-pestanas button").forEach((b) => {
    if (b.dataset.pestana === nombre) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  // La dirección guarda el apartado (#alertas…): al recargar, sigues en el mismo sitio
  history.replaceState(null, "", nombre === "plan" ? location.pathname + location.search : "#" + nombre);
  if (nombre === "ajustes") prepararBloqueApp();
  // El mapa de zonas solo se puede dibujar con el apartado a la vista (js/comunidad.js)
  if (nombre === "ajustes" && formComunidad.activo.checked) prepararMapaComunidad();
  mostrarInvitacionComunidad();   // el recuadro «Únete a la Comunidad» no sale en el propio apartado (js/comunidad.js)
  actualizarContadorAlertas();
  if (subir) window.scrollTo({ top: 0, behavior: "smooth" });
}
document.querySelectorAll("#barra-pestanas button").forEach((b) =>
  b.addEventListener("click", () => elegirPestana(b.dataset.pestana)));
document.getElementById("franja-alertas").addEventListener("click", () => elegirPestana("alertas"));

// ¿Con qué apartado se abre la página? (#alertas…, o los enlaces de los emails:
// #bloque-avisos → Alertas, #bloque-comunidad → Comunidad; ?comunidad=1 es «Quiero ayudar» de la portada)
function pestanaDeLaDireccion() {
  const hash = location.hash.replace("#", "");
  if (hash === "bloque-avisos") return "alertas";
  if (hash === "bloque-comunidad") return "ajustes";
  if (PESTANAS.includes(hash) || PESTANAS_ANTIGUAS[hash]) return PESTANAS_ANTIGUAS[hash] || hash;
  return new URLSearchParams(location.search).has("comunidad") ? "ajustes" : "plan";
}

// Si cambia la dirección con la página abierta (p. ej. otro enlace a #alertas)
window.addEventListener("hashchange", () => { if (usuarioId) elegirPestana(pestanaDeLaDireccion()); });

// Número rojo en «Alertas» y franja amarilla con las alertas sin leer
function actualizarContadorAlertas() {
  const sinLeer = (typeof avisos === "undefined" ? [] : avisos).filter((a) => !a.leido).length;   // avisos: js/avisos.js
  const contador = document.getElementById("contador-alertas");
  contador.hidden = sinLeer === 0;
  contador.textContent = sinLeer > 9 ? "9+" : sinLeer;
  document.querySelector('#barra-pestanas [data-pestana="alertas"]')
    .setAttribute("aria-label", sinLeer ? "Alertas: " + sinLeer + " sin leer" : "Alertas");
  const franja = document.getElementById("franja-alertas");
  franja.hidden = sinLeer === 0 || pestanaActual === "alertas" || !formMascota.hidden || !document.getElementById("ver-ficha").hidden;
  document.getElementById("franja-alertas-texto").textContent =
    sinLeer === 1 ? "Tienes 1 alerta nueva" : "Tienes " + sinLeer + " alertas nuevas";
}

// Muestra solo una ficha (tapa el apartado) u otra vez el apartado en el que estabas
function mostrarSolo(parte) {
  PESTANAS.forEach((p) => (document.getElementById("apartado-" + p).hidden = true));
  formMascota.hidden = true;
  document.getElementById("ver-ficha").hidden = true;
  parte.hidden = false;
  actualizarContadorAlertas();
}
function mostrarTodo() {
  elegirPestana(pestanaActual, { subir: false });
}

document.getElementById("boton-anadir").addEventListener("click", () => abrirFicha(null));
document.getElementById("boton-cancelar").addEventListener("click", cerrarFicha);
// Cambiar de apartado (la barra de abajo o la franja «Tienes alertas nuevas») con algo sin guardar:
// se pregunta antes (js/app.js). Si elige «Salir sin guardar», volvemos a poner lo que estaba guardado.
document.getElementById("franja-alertas").dataset.descarta = "form-mascota form-perfil form-comunidad form-persona";
formPerfil.addEventListener("cambios-descartados", cargarPerfil);
formComunidad.addEventListener("cambios-descartados", cargarComunidad);   // js/comunidad.js
document.getElementById("form-persona").addEventListener("cambios-descartados", (e) => (e.target.hidden = true));

// ---------- 7. GUARDAR LA FICHA ----------
formMascota.addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = formMascota.querySelector("button[type=submit]");
  boton.disabled = true;
  boton.textContent = "Guardando…";
  try {
    await guardarFicha();
  } finally {
    boton.disabled = false;
    boton.textContent = "Guardar ficha";
  }
});

async function guardarFicha() {
  // Antes de nada, comprobamos que la sesión sigue abierta (si no, fallaría al guardar)
  if (!(await sesionActiva())) return sesionCerrada();
  const ficha = {};
  CAMPOS_TEXTO.forEach((campo) => {
    const valor = formMascota[campo].value.trim();
    ficha[campo] = valor === "" ? null : valor; // vacío = sin dato
  });
  ficha.visibilidad = {};
  formMascota.querySelectorAll("button.quien[data-campo]").forEach((b) => (ficha.visibilidad[b.dataset.campo] = b.dataset.valor));
  ficha.campos_extra = leerExtras();

  // Una mascota nueva necesita su id ya, para guardar sus fotos en su carpeta
  const id = editandoId || crypto.randomUUID();

  // Subimos las fotos nuevas
  ficha.fotos = [];
  // La de perfil (si hay) va la primera
  const ordenadas = [...fotosFicha.filter((f) => f.perfil), ...fotosFicha.filter((f) => !f.perfil)];
  for (const foto of ordenadas) {
    let ruta = foto.ruta;
    if (!ruta) {
      ruta = usuarioId + "/" + id + "/" + crypto.randomUUID() + ".jpg";
      const { error } = await bd.storage.from(CARPETA_FOTOS).upload(ruta, foto.archivo, { contentType: "image/jpeg" });
      if (error) return mostrarAviso(aviso, "No se ha podido subir una foto: " + traducirError(error), "error");
      foto.ruta = ruta; // si luego falla otra cosa, no la volvemos a subir
    }
    ficha.fotos.push(foto.perfil
      ? { ruta, perfil: true, tipo: "mascota", descripcion: "", visibilidad: "todos" }   // la mascota, la ve todo el mundo
      : { ruta, perfil: false, tipo: foto.tipo, descripcion: (foto.descripcion || "").trim(), visibilidad: foto.visibilidad });
  }

  const { error } = editandoId
    ? await bd.from("mascotas").update(ficha).eq("id", id)
    : await bd.from("mascotas").insert({ ...ficha, id });
  if (error) return mostrarAviso(aviso, traducirError(error), "error");

  // Borramos de verdad las fotos que se quitaron
  if (fotosABorrar.length) await bd.storage.from(CARPETA_FOTOS).remove(fotosABorrar);

  // Quién la cuida (js/confianza.js)
  const sinQuitar = await guardarConfianzaFicha(id);

  cerrarFicha();
  mostrarAviso(aviso, "Ficha de " + ficha.nombre + " guardada" + (sinQuitar.length
    ? ". " + listaNombres(sinQuitar) + " sigue cuidando de " + ficha.nombre +
      " porque es la única mascota que cuida: si ya no quieres que sea tu contacto de confianza, pulsa «Quitar» en su tarjeta."
    : ""));
  await cargarMascotas();
  cargarPersonas();   // las tarjetas de personas muestran tus mascotas
}

// ---------- 8. BORRAR UNA MASCOTA ----------
document.getElementById("boton-borrar-mascota").addEventListener("click", async () => {
  const m = mascotas.find((x) => x.id === editandoId);
  if (!confirm("¿Seguro que quieres borrar la ficha de " + m.nombre + "?")) return;
  const { error } = await bd.from("mascotas").delete().eq("id", editandoId);
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  if (m.fotos.length) await bd.storage.from(CARPETA_FOTOS).remove(m.fotos.map((f) => f.ruta));
  cerrarFicha();
  mostrarAviso(aviso, "Ficha borrada.");
  await cargarMascotas();
  cargarPersonas();
});

// ---------- PDF para imprimir (las funciones están en js/pdfs.js) ----------
// «Aún no tienes teléfono guardado» (en la ficha): se guarda en «Tus datos» sin salir de la ficha
document.getElementById("guardar-telefono-rapido").addEventListener("click", async (e) => {
  const campo = document.getElementById("telefono-rapido");
  const telefono = campo.value.trim();
  if (telefonoParaWhatsApp(telefono) === "" && telefono.replace(/\D/g, "").length < 9) {   // js/conexion.js
    campo.focus();
    return mostrarAviso(aviso, "Escribe un teléfono completo, por ejemplo 600 123 456.", "error");
  }
  e.currentTarget.disabled = true;
  const { error } = await bd.from("propietarios").update({ telefono }).eq("id", usuarioId);
  e.currentTarget.disabled = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  formPerfil.telefono.value = telefono;
  cambiosGuardados(formPerfil);
  campo.value = "";
  pintarVistaPrevia();
  mostrarAviso(aviso, "Teléfono guardado. Ya sale en la placa cuando toca.");
});

document.getElementById("boton-pdf-puerta").addEventListener("click", () =>
  pdfCartelPuerta(mascotas, cartelQr === "ninguno" || !codigoCartel ? null : DOMINIO + "/c/" + codigoCartel));

// ¿La placa para puerta lleva QR y qué enseña? Se guarda al tocar (sin botón Guardar)
document.querySelectorAll('#opciones-cartel-qr input').forEach((input) => {
  input.addEventListener("change", async () => {
    const antes = cartelQr;
    const { error } = await bd.from("propietarios").update({ cartel_qr: input.value }).eq("id", usuarioId);
    if (error) {
      document.querySelector('#opciones-cartel-qr input[value="' + antes + '"]').checked = true;
      return mostrarAviso(aviso, traducirError(error), "error");
    }
    cartelQr = input.value;
    const reimprimir = (antes === "ninguno") !== (cartelQr === "ninguno");
    mostrarAviso(aviso, "Guardado." + (reimprimir ? " Descarga la placa para puerta otra vez e imprímela: ahora " + (cartelQr === "ninguno" ? "sale sin QR." : "lleva QR.") : ""));
  });
});
document.getElementById("boton-pdf-tarjeta").addEventListener("click", () => pdfTarjetaYLlavero(codigoTarjeta, formPerfil.nombre.value.trim()));

// ---------- SESIÓN CADUCADA ----------
// Si la sesión se ha cerrado sola (p. ej. el móvil estuvo mucho rato en segundo plano),
// avisamos y llevamos a la página de entrar, que luego devuelve aquí.
function sesionCerrada() {
  mostrarAviso(aviso, "Tu sesión se ha cerrado por seguridad. Te llevamos a entrar de nuevo…", "error");
  setTimeout(() => (location.href = "entrar.html?volver=mi-cuenta.html"), 3000);
}
// Al volver a la pestaña o a la app, renovamos la sesión si hace falta
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !usuarioId) return;
  if (!(await sesionActiva())) sesionCerrada();
});

// ---------- 9. CERRAR SESIÓN ----------
document.getElementById("boton-salir").addEventListener("click", async () => {
  await bd.auth.signOut();
  location.href = "/";
});

// ---------- 10. BORRAR LA CUENTA ----------
document.getElementById("boton-borrar-cuenta").addEventListener("click", async () => {
  const respuesta = prompt("Esto borra tu cuenta, todas tus mascotas y sus fotos para siempre.\nEscribe BORRAR para confirmar:");
  if (respuesta !== "BORRAR") return;
  // Primero las fotos (la base de datos no puede borrarlas sola)
  const rutas = mascotas.flatMap((m) => m.fotos.map((f) => f.ruta));
  if (rutas.length) await bd.storage.from(CARPETA_FOTOS).remove(rutas);
  const { error } = await bd.rpc("borrar_mi_cuenta");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  await bd.auth.signOut();
  alert("Tu cuenta se ha borrado. ¡Gracias por haber usado AlertaPatas!");
  location.href = "/";
});

// ---------- Instalar la app (las funciones están en js/app.js) ----------
function prepararBloqueApp() {
  const bloque = document.getElementById("bloque-app");
  if (appYaInstalada()) { bloque.hidden = true; return; }
  bloque.hidden = false;
  const puedeInstalar = !!avisoInstalar;
  document.getElementById("boton-instalar").hidden = !puedeInstalar;
  document.getElementById("instrucciones-iphone").hidden = puedeInstalar || !esIphone();
  document.getElementById("instrucciones-otras").hidden = puedeInstalar || esIphone();
}
document.addEventListener("app-instalable", prepararBloqueApp);
document.getElementById("boton-instalar").addEventListener("click", async () => {
  if (await instalarApp()) mostrarAviso(aviso, "¡Listo! Ya tienes AlertaPatas en tu pantalla de inicio");
  prepararBloqueApp();
});
prepararBloqueApp();

empezar();
