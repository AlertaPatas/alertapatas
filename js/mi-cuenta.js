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
let correoSesionCuenta = "";
const planDatos = { perfil: false, mascotas: false, contactos: false, cuidadas: false };
let planCargaTerminada = false;
let mascotas = [];          // las mascotas cargadas de la base de datos
let idBorradorFicha = null; // se conserva si se pierde la respuesta del primer guardado
let baseFichaServidor = null, baseFichaFormulario = null, intentoAltaFicha = null;
let editandoId = null;      // id de la mascota que se está editando (null = nueva)
let fotosFicha = [];        // fotos de la ficha abierta: {ruta?, archivo?, vista, perfil, tipo, descripcion, visibilidad}
                            // perfil: true en la foto de perfil (como mucho una)
let fotosABorrar = [];      // rutas de fotos quitadas, se borran al guardar
let estadoVinculos = false;
let productosFisicos = [];
let revocacionDisponible = false;
let placasActivadas = new Map();   // mascota_id → código de la placa del kit activada
let fichaAbierta = null;    // la mascota de la ficha abierta (null si es nueva)
let turnoPintarMascotas = 0;
let turnoCargarMascotas = 0;
let aperturaFicha = 0;
let retornoFicha = null;

// Los campos de la ficha (tienen el mismo nombre en el formulario y en la base de datos)
const CAMPOS_TEXTO = ["nombre", "especie", "sexo", "raza", "fecha_nacimiento", "senas", "alergias",
  "veterinario_nombre", "veterinario_telefono", "dieta", "cuidados", "medicacion", "telefono_en_placa", "microchip"];
// (El modo búsqueda y su mensaje no están en la ficha: se ponen con «Se ha perdido» en la lista)
let codigoTarjeta = null;   // código del QR de tu tarjeta (se carga con tus datos)
// Las casas con cartel. La primera (id null) está en la tabla «propietarios»; las demás, en «casas_v2» (SQL 81, js/casas.js).
// mascotas: ids que viven en ella; null = aún no ha elegido (salen todas).
let casas = [{ id: null, nombre: null, codigo: null, mascotas: null }];
let casaActual = casas[0];     // la que se está viendo en Kit
let cartelQr = "avisar";       // qué enseña el QR: vale para todas las casas

// Quién ve cada dato si el usuario no lo cambia (SQL 31). Tres niveles:
//   "todos"     = Público: cualquiera que escanee la placa, siempre
//   "busqueda"  = Modo búsqueda: cualquiera, pero solo con el modo búsqueda activado
//   "confianza" = Privado: solo propietarios y contactos de confianza
// Lo que ayuda a quien la encuentra ANTES de que actives el modo búsqueda va en Público.
const VISIBILIDAD_POR_DEFECTO = {
  sexo: "todos", raza: "todos", senas: "todos", alergias: "todos",
  veterinario_nombre: "todos", veterinario_telefono: "todos",
  medicacion: "busqueda", dieta: "busqueda", cuidados: "busqueda",
  fecha_nacimiento: "confianza", microchip: "confianza",
};
const NIVELES_QUIEN = [
  { valor: "todos", texto: "Cualquiera", explica: "Lo ve cualquiera que escanee su placa." },
  { valor: "busqueda", texto: "Cualquiera, si se pierde", explica: "Lo ve cualquiera que escanee su placa, pero solo mientras se busca a tu mascota." },
  { valor: "confianza", texto: "Solo mis contactos", explica: "Solo lo veis tú, tu familia y tus contactos de confianza." },
];
const TEXTO_QUIEN = Object.fromEntries(NIVELES_QUIEN.map((n) => [n.valor, n.texto]));
const visiblePara = (valor, enBusqueda) => valor === "todos" || (enBusqueda && valor === "busqueda");

// ---------- Rellenar la lista de especies ----------
const selectEspecie = formMascota.especie;
for (const [grupo, lista] of Object.entries(ESPECIES)) {
  const optgroup = document.createElement("optgroup");
  optgroup.label = grupo;
  lista.forEach(([valor, texto, emoji]) => optgroup.append(new Option(emoji + " " + texto, valor)));
  selectEspecie.append(optgroup);
}

// ---------- Botones "quién lo ve" ----------
// Al tocar el botón se abre un menú con los 3 niveles, cada uno con su explicación
// (con tres opciones, ir cambiando a cada toque despista).
function prepararBotonQuien(boton, valor) {
  if (!TEXTO_QUIEN[valor]) valor = "confianza";
  boton.dataset.valor = valor;
  boton.textContent = TEXTO_QUIEN[valor];
  boton.classList.toggle("quien--busqueda", valor === "busqueda");
  boton.classList.toggle("quien--confianza", valor === "confianza");
  boton.setAttribute("aria-haspopup", "menu");
  boton.title = NIVELES_QUIEN.find((n) => n.valor === valor).explica + " Toca para cambiarlo.";
}

const menuQuien = document.createElement("div");
menuQuien.className = "menu-quien";
menuQuien.setAttribute("role", "menu");
menuQuien.hidden = true;
document.body.append(menuQuien);
let botonDelMenu = null, alElegirMenu = null;

function cerrarMenuQuien() {
  menuQuien.hidden = true;
  if (botonDelMenu) botonDelMenu.setAttribute("aria-expanded", "false");
  botonDelMenu = null;
}
function abrirMenuQuien(boton, alElegir) {
  if (botonDelMenu === boton) return cerrarMenuQuien();
  botonDelMenu = boton;
  alElegirMenu = alElegir;
  boton.setAttribute("aria-expanded", "true");
  menuQuien.innerHTML = "";
  NIVELES_QUIEN.forEach((n) => {
    const opcion = document.createElement("button");
    opcion.type = "button";
    opcion.setAttribute("role", "menuitemradio");
    opcion.setAttribute("aria-checked", String(boton.dataset.valor === n.valor));
    opcion.className = "menu-quien__opcion menu-quien__opcion--" + n.valor;
    const titulo = document.createElement("strong");
    titulo.textContent = n.texto;
    const linea = document.createElement("span");
    linea.textContent = n.explica;
    opcion.append(titulo, linea);
    opcion.addEventListener("click", (e) => {
      e.stopPropagation();
      const cambia = boton.dataset.valor !== n.valor;
      prepararBotonQuien(boton, n.valor);
      const elegir = alElegirMenu;
      cerrarMenuQuien();
      boton.focus();
      if (cambia) { if (elegir) elegir(n.valor); fichaCambiada(); }
    });
    menuQuien.append(opcion);
  });
  menuQuien.hidden = false;
  // Debajo del botón, sin salirse de la pantalla
  const r = boton.getBoundingClientRect();
  const ancho = Math.min(320, window.innerWidth - 24);
  menuQuien.style.width = ancho + "px";
  menuQuien.style.left = Math.max(12, Math.min(r.right - ancho, window.innerWidth - ancho - 12)) + window.scrollX + "px";
  const alto = menuQuien.offsetHeight;
  const abajo = r.bottom + 6 + alto < window.innerHeight - 90;   // 90: la barra de abajo
  menuQuien.style.top = (abajo ? r.bottom + 6 : Math.max(12, r.top - 6 - alto)) + window.scrollY + "px";
  menuQuien.querySelector('[aria-checked="true"]').focus();
}
document.addEventListener("click", (e) => {
  if (!menuQuien.hidden && !menuQuien.contains(e.target) && e.target !== botonDelMenu) cerrarMenuQuien();
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menuQuien.hidden) { const b = botonDelMenu; cerrarMenuQuien(); if (b) b.focus(); } });
window.addEventListener("resize", cerrarMenuQuien);

// «Comida · Solo mis contactos»: con un lector de pantalla, cada botón dice de qué dato es
let numeroQuien = 0;
function nombrarQuien(boton, titulo) {
  titulo.id ||= "quien-dato-" + ++numeroQuien;
  boton.id ||= "quien-boton-" + numeroQuien;
  boton.setAttribute("aria-labelledby", titulo.id + " " + boton.id);
  return boton;
}
function crearBotonQuien(valor, alCambiar) {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "quien";
  prepararBotonQuien(boton, valor);
  boton.addEventListener("click", (e) => { e.stopPropagation(); abrirMenuQuien(boton, alCambiar); });
  return boton;
}
formMascota.querySelectorAll("button.quien[data-campo]").forEach((boton) => {
  boton.addEventListener("click", (e) => { e.stopPropagation(); abrirMenuQuien(boton); });
  nombrarQuien(boton, boton.closest("li").querySelector("span"));
});

// ---------- 1. ¿HA ENTRADO? ----------
const estadoCuenta = document.getElementById("estado-cuenta");
document.getElementById("estado-cuenta-reintentar").addEventListener("click", () => location.reload());
async function empezar() {
  if (await comprobarBajaPendiente()) return;
  let data;
  try {
    const resultado = await bd.auth.getSession();
    if (resultado.error) throw resultado.error;
    data = resultado.data;
  } catch {
    document.getElementById("estado-cuenta-titulo").textContent = "No hemos podido comprobar tu cuenta";
    document.getElementById("estado-cuenta-texto").textContent = "Comprueba la conexión e inténtalo de nuevo.";
    document.getElementById("estado-cuenta-reintentar").hidden = false;
    return;
  }
  if (!data?.session) {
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
  estadoCuenta.hidden = true;
  document.getElementById("panel").hidden = false;
  const usuario = data.session.user;
  correoSesionCuenta = usuario.is_anonymous ? "" : (usuario.email || "");
  formPerfil.email.value = usuario.email || usuario.new_email || "";
  if (usuario.is_anonymous) mostrarCuentaProvisional(usuario);
  // cargarPersonas y cargarCuidadas están en js/confianza.js
  // cargarAvisos está en js/avisos.js · cargarComunidad, en js/comunidad.js
  // Lo que aceptaste solo con tu email antes de tener cuenta, o sin entrar en ella (SQL 72). Si falla, se repite la próxima vez.
  try { await bd.rpc("vincular_mis_contactos_v2"); } catch { /* no impide entrar */ }
  const cargas = await Promise.allSettled([cargarPerfil(), cargarMascotas(), cargarPersonas(), cargarCuidadas(), cargarSolicitudesConfianza(), cargarNovedades(), cargarAvisos(), cargarComunidad(), comprobarCoberturaIndividual()]);
  if (cargas.some(c => c.status === "rejected")) mostrarAviso(aviso, "No hemos podido cargar todos tus datos. Recarga para comprobarlos.", "error");
  planCargaTerminada = true;
  pintarPersonas();   // otra vez, ya con tus mascotas cargadas (cada persona muestra cuáles cuida)
  if (typeof apuntarInvitacion === "function") apuntarInvitacion().then(cargarInvitaciones);   // js/invitar.js
  const buscar = new URLSearchParams(location.search).get("buscar");   // «¿A quién buscamos?» (js/perdida.js)
  if (buscar) history.replaceState(history.state, "", location.pathname);
  elegirPestana(pestanaDeLaDireccion(), { subir: false, historial: "reemplazar" });
  const perdida = buscar && mascotas.find((m) => m.id === buscar && !m.modo_perdida);
  if (perdida) cambiarModoPerdida(perdida, document.createElement("button"));
  // La cuida como contacto de confianza: la misma búsqueda que su botón «Se ha perdido» (js/confianza.js)
  const confiada = buscar && !perdida && cuidadas.find((m) => m.id === buscar && !m.modo_perdida && misPapeles.some((p) => mascotasDe(p).includes(m.id)));
  if (confiada) empezarBusquedaContacto(confiada, document.createElement("button"));
  if (typeof vigilarAlertaActiva === "function") vigilarAlertaActiva();   // «Estoy bien» (js/estoy-bien.js)
  if (typeof vigilarEncargos === "function") vigilarEncargos();   // «Te estás encargando de…» (js/encargos.js)
  if (typeof cargarPruebas === "function") cargarPruebas();   // «Hacer un simulacro» (js/probar-plan.js)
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

// Cuándo se elimina sola si no se confirma el email: los mismos plazos que el SQL 92 y privacidad.html
function pintarPlazoProvisional() {
  document.getElementById("provisional-plazo").textContent = mascotas.length
    ? "Si no lo confirmas, eliminaremos tu cuenta tras 90 días sin usarla, o tras 6 meses si la búsqueda sigue activa."
    : "Si no lo confirmas, eliminaremos tu cuenta tras 7 días sin usarla.";
}

// ---------- 2. TUS DATOS ----------
const estadoPerfil = document.getElementById("estado-perfil");
const reintentarPerfil = document.getElementById("reintentar-perfil");
const guardarPerfilBoton = formPerfil.querySelector("button[type=submit]");
let perfilCargando = false, perfilGuardando = false;
reintentarPerfil.addEventListener("click", cargarPerfil);
// Sin nombre (cuenta provisional) se queda en «Hola», sin coma suelta
function pintarSaludo(nombre) {
  document.getElementById("saludo-hola").textContent = nombre ? "Hola," : "Hola";
  document.getElementById("saludo-nombre").textContent = nombre || "";
}
async function cargarPerfil() {
  if (perfilCargando || perfilGuardando) return;
  perfilCargando = true;
  guardarPerfilBoton.disabled = reintentarPerfil.disabled = true;
  formPerfil.nombre.disabled = formPerfil.telefono.disabled = true;
  estadoPerfil.textContent = "Comprobando tus datos…";
  try {
    const { data, error } = await bd.from("propietarios").select("nombre, telefono, codigo_tarjeta, espera_cadena_min, codigo_cartel, cartel_qr, cartel_mascotas, tarjeta_preparada, tarjeta_comprobada, alertas_meses").eq("id", usuarioId).single();
    if (error || !data) throw error || Error();
    formPerfil.nombre.value = data.nombre || "";
    formPerfil.telefono.value = data.telefono || "";
    planDatos.perfil = true;
    codigoTarjeta = data.codigo_tarjeta;
    tarjetaPreparadaEnCuenta = data.tarjeta_preparada;
    tarjetaComprobadaEnCuenta = data.tarjeta_comprobada;
    // Preparada en este aparato antes de guardarse en la cuenta: se sube ahora
    if (codigoTarjeta && tarjetaPreparadaEnCuenta !== codigoTarjeta && leerMarca(claveTarjetaLista())) marcarTarjetaPreparada(codigoTarjeta);
    cartelQr = data.cartel_qr || "avisar";
    Object.assign(casas[0], { codigo: data.codigo_cartel, mascotas: Array.isArray(data.cartel_mascotas) ? data.cartel_mascotas : null });
    if (typeof cargarCasas === "function") cargarCasas();   // js/casas.js
    pintarMascotasCartel();
    const opcionQr = document.querySelector('#opciones-cartel-qr input[value="' + cartelQr + '"]');
    if (opcionQr) opcionQr.checked = true;
    if (typeof actualizarVistaCartel === "function") actualizarVistaCartel();
    if (typeof mostrarEspera === "function") mostrarEspera(data.espera_cadena_min);
    if (typeof mostrarMesesAlertas === "function") mostrarMesesAlertas(data.alertas_meses);   // js/avisos.js
    cambiosGuardados(formPerfil);
    pintarSaludo(data.nombre);
    estadoPerfil.textContent = "";
    reintentarPerfil.hidden = true;
    guardarPerfilBoton.disabled = false;
    formPerfil.nombre.disabled = formPerfil.telefono.disabled = false;
  } catch {
    planDatos.perfil = false;
    estadoPerfil.textContent = "No hemos podido cargar tus datos. Reintenta antes de editarlos.";
    reintentarPerfil.hidden = false;
  } finally {
    perfilCargando = reintentarPerfil.disabled = false;
    if (typeof actualizarPlan === "function") actualizarPlan();
    if (typeof pintarResumenAjustes === "function") pintarResumenAjustes();
  }
}

formPerfil.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (perfilGuardando || perfilCargando || !planDatos.perfil) return;
  const nombre = formPerfil.nombre.value.trim(), telefono = formPerfil.telefono.value.trim() || null;
  if (!nombre) { formPerfil.nombre.focus(); return mostrarAviso(aviso,"Escribe tu nombre.","error"); }
  if (telefono && !telefonoParaWhatsApp(telefono)) { formPerfil.telefono.focus(); return mostrarAviso(aviso,"Escribe un teléfono completo, por ejemplo 600 123 456 o +34 600 123 456.","error"); }
  perfilGuardando = guardarPerfilBoton.disabled = true;
  formPerfil.nombre.disabled = formPerfil.telefono.disabled = true;
  guardarPerfilBoton.textContent = "Guardando…";
  try {
    const { data, error } = await bd.from("propietarios").update({ nombre, telefono }).eq("id", usuarioId).select("nombre,telefono").single();
    if (error || !data) throw error || Error();
    formPerfil.nombre.value = data.nombre || "";
    formPerfil.telefono.value = data.telefono || "";
    cambiosGuardados(formPerfil);
    pintarSaludo(data.nombre);
    mostrarAviso(aviso,"Tus datos se han guardado");
    if (typeof pintarResumenAjustes === "function") pintarResumenAjustes();
    if (typeof actualizarPlan === "function") actualizarPlan();
  } catch {
    mostrarAviso(aviso, "No hemos podido confirmar que se hayan guardado tus datos. Reintenta.", "error");
  } finally {
    perfilGuardando = guardarPerfilBoton.disabled = false;
    formPerfil.nombre.disabled = formPerfil.telefono.disabled = false;
    guardarPerfilBoton.textContent = "Guardar mis datos";
  }
});

// ---------- 3. LISTA DE MASCOTAS ----------
let solicitudes = new Map();   // alertas a la Comunidad que esperan revisión
async function cargarMascotas() {
  const turno = ++turnoCargarMascotas;
  // Tus mascotas: las que creaste y las que compartes como propietario (SQL 21, js/propietarios.js)
  let compartidas;
  try { compartidas = typeof idsCompartidas === "function" ? await idsCompartidas() : []; }
  catch {
    if (turno !== turnoCargarMascotas) return false;
    planDatos.mascotas = false;
    document.getElementById("sin-mascotas").hidden = true;
    document.getElementById("todas-en-busqueda").hidden = true;
    document.getElementById("mascotas-error-carga").hidden = false;
    return false;
  }
  const filtro = "propietario_id.eq." + usuarioId + (compartidas.length ? ",id.in.(" + compartidas.join(",") + ")" : "");
  const { data, error } = await bd.from("mascotas").select("*").or(filtro).order("creado_en");
  if (turno !== turnoCargarMascotas) return false;
  if (error) {
    planDatos.mascotas = false;
    document.getElementById("sin-mascotas").hidden = true;
    document.getElementById("todas-en-busqueda").hidden = true;
    document.getElementById("mascotas-error-carga").hidden = false;
    return false;
  }
  // Placas del kit ya activadas para cada mascota (SQL 22): las necesita «Su placa» y la ficha completa
  let resultadoPlacas = await bd.from("codigos_fisicos").select("codigo, mascota_id, activado_en, tipo, usuario_id, revocado_en, liberado_en, forma, nombre");
  if (["42703","PGRST204"].includes(resultadoPlacas.error?.code))   // sin el SQL 95
    resultadoPlacas = await bd.from("codigos_fisicos").select("codigo, mascota_id, activado_en, tipo, usuario_id, revocado_en, liberado_en");
  if (["42703","PGRST204"].includes(resultadoPlacas.error?.code))
    resultadoPlacas = await bd.from("codigos_fisicos").select("codigo, mascota_id, activado_en, tipo, usuario_id, revocado_en");
  const columnaAusente = ["42703","PGRST204"].includes(resultadoPlacas.error?.code);
  if (columnaAusente) resultadoPlacas = await bd.from("codigos_fisicos").select("codigo, mascota_id, activado_en, tipo, usuario_id");
  const { data: placas, error: errorPlacas } = resultadoPlacas;
  if (turno !== turnoCargarMascotas) return false;
  planDatos.mascotas = true;
  document.getElementById("mascotas-error-carga").hidden = true;
  mascotas = data || [];
  pintarPlazoProvisional();
  estadoVinculos = !errorPlacas;
  revocacionDisponible = !columnaAusente && !errorPlacas;
  productosFisicos = (placas || []).filter(p => p.activado_en && (p.tipo === "placa"
    ? mascotas.some(m => m.id === p.mascota_id) || (!p.mascota_id && p.usuario_id === usuarioId && (p.liberado_en || p.revocado_en)) : p.usuario_id === usuarioId));
  placasActivadas = new Map(productosFisicos.filter(p => p.tipo === "placa" && p.mascota_id && !p.revocado_en).map(p => [p.mascota_id, p.codigo]));
  pintarVinculosKit();
  // Las dos salen a la vez: solicitudesComunidad está en js/conexion.js, y cargarBusquedasContacto, en js/confianza.js
  [solicitudes] = await Promise.all([solicitudesComunidad(mascotas),
    typeof cargarBusquedasContacto === "function" && cargarBusquedasContacto(mascotas)]);
  if (turno !== turnoCargarMascotas) return false;
  await pintarMascotas();
  return turno === turnoCargarMascotas;
}

document.getElementById("mascotas-reintentar").addEventListener("click", async e => {
  const boton = e.currentTarget;
  boton.disabled = true;
  try {
    await Promise.allSettled([cargarMascotas(), cargarCuidadas()]);
    pintarPersonas();
    actualizarPlan();
  } finally { boton.disabled = false; }
});

// Enlaces de las fotos: enlacesDeFotos (js/conexion.js)
async function pintarMascotas() {
  const turno = ++turnoPintarMascotas;
  const actuales = mascotas.slice();
  const lista = document.getElementById("lista-mascotas");
  const listaBusqueda = document.getElementById("lista-mascotas-busqueda");
  const activas = actuales.filter(m => m.modo_perdida).length;
  // Su foto de perfil (fotoDePerfil: js/especies.js); si no tiene, el emoji de su especie
  const portadas = await enlacesDeFotos(actuales.map((m) => fotoDePerfil(m.fotos)).filter(Boolean).map((f) => f.ruta)).catch(() => ({}));
  if (turno !== turnoPintarMascotas) return;
  const normales = document.createDocumentFragment(), busquedas = document.createDocumentFragment();

  actuales.forEach((m) => {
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
      icono.append(ampliable(img, m.nombre));   // js/visor-fotos.js
    } else {
      icono.textContent = emojiDeEspecie(m.especie);
    }

    const texto = document.createElement("div");
    const nombre = document.createElement("h3");
    nombre.textContent = m.nombre;
    const cobertura = document.createElement("p");
    cobertura.className = "mascota__cobertura";
    cobertura.dataset.planMascota = m.id;
    cobertura.textContent = "Comprobando contacto de confianza…";
    texto.append(nombre, cobertura);   // sin tipo ni raza: es tu mascota, y están en «Ver ficha»

    const editar = document.createElement("button");
    editar.className = "boton boton--pequeno boton--secundario";
    editar.textContent = "Ver ficha";
    editar.dataset.abrirMascota = m.id;
    editar.addEventListener("click", () => abrirFicha(m));

    const botones = document.createElement("div");
    botones.className = "mascota__botones";
    botones.append(editar);

    // En casa: «Ver ficha» y «Se ha perdido», juntos
    // En búsqueda: primero el recuadro con todo lo de la búsqueda, y «Ver ficha» al final
    if (m.modo_perdida) tarjeta.append(icono, texto, barraModoBusqueda(m), botones);
    else { botones.append(barraModoBusqueda(m)); tarjeta.append(icono, texto, botones); }
    (m.modo_perdida ? busquedas : normales).append(tarjeta);
  });
  const focoMascota = document.activeElement?.dataset.abrirMascota;
  lista.replaceChildren(normales);
  listaBusqueda.replaceChildren(busquedas);
  document.getElementById("bloque-busquedas-activas").hidden = activas === 0;
  document.getElementById("titulo-mis-mascotas").textContent = activas ? "Otras mascotas" : "Mis mascotas";
  document.getElementById("todas-en-busqueda").hidden = !activas || activas !== actuales.length;
  document.getElementById("sin-mascotas").hidden = !planDatos.mascotas || actuales.length > 0;
  if (focoMascota) {
    const nuevo = [...document.querySelectorAll("[data-abrir-mascota]")].find(b => b.dataset.abrirMascota === focoMascota);
    if (nuevo?.getClientRects().length) nuevo.focus({ preventScroll: true });
  }
  pintarBotonesPlacas();
  if (typeof pintarMascotasCartel === "function") pintarMascotasCartel();
  if (typeof actualizarVistaCartel === "function") actualizarVistaCartel();
  pintarAvisosSinFoto();
  if (typeof pintarBusquedasEnAlertas === "function") pintarBusquedasEnAlertas();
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
      if (!(await abrirFicha(m, "basico"))) return;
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

// Kit tiene dos partes: lo comprado (cada pieza, con su QR) y lo impreso en casa (un QR con todas sus copias)
let parteKit = null;   // la que ha elegido la persona; sin elegir, lo comprado si tiene algo
function pintarPartesKit() {
  const hay = productosFisicos.some(p => !p.revocado_en), tiene = tipo => productosFisicos.some(p => p.tipo === tipo && !p.revocado_en);
  const parte = !mascotas.length ? "comprado" : !hay ? "impreso" : parteKit || "comprado";
  const poner = (id, oculto) => { document.getElementById(id).hidden = oculto; };
  poner("kit-partes", !hay || !mascotas.length);
  // Para quién es cada cosa, en singular o en plural
  const titulos = { mascotas: mascotas.length > 1 ? "Para tus mascotas" : "Para tu mascota", casas: casas.length > 1 ? "Para tus casas" : "Para tu casa" };
  document.querySelectorAll("#kit-detalles [data-para]").forEach(e => { e.textContent = titulos[e.dataset.para]; });
  // Y cada cosa, según las que haya: en lo comprado, las piezas (y las mascotas, que salen todas); en lo impreso, las mascotas y las casas
  const piezas = tipo => productosFisicos.filter(p => p.tipo === tipo && !p.revocado_en).length;
  const cuantas = { "placas-kit": Math.max(piezas("placa"), mascotas.length), "carteles-kit": piezas("cartel"), "placas-papel": mascotas.length, "carteles-papel": casas.length };
  document.querySelectorAll("#kit-detalles [data-cuantos]").forEach(e => {
    const varios = cuantas[e.dataset.cuantos] > 1;
    e.textContent = e.dataset.cuantos.startsWith("placas") ? (varios ? "Placas" : "Placa") : varios ? "Carteles" : "Cartel";
  });
  document.querySelectorAll("#kit-partes [data-parte]").forEach(b => b.setAttribute("aria-selected", b.dataset.parte === parte ? "true" : "false"));
  poner("kit-comprado", parte !== "comprado"); poner("kit-impreso", parte !== "impreso");
  poner("kit-c-tarjetas", !tiene("tarjeta")); poner("kit-c-placas", !tiene("placa")); poner("kit-c-cartel", !tiene("cartel"));
  document.querySelector("#kit-comprado .kit-intro").hidden = !hay;
  if (typeof colocarCartel === "function") colocarCartel();   // js/casas.js
  // Activar otra: al final de lo comprado; sin nada comprado, al final de lo de imprimir
  const activar = document.getElementById("kit-fisico"), donde = document.getElementById("kit-" + parte);
  if (hay && parte === "impreso") document.getElementById("kit-comprado").append(activar);
  else if (activar.parentElement !== donde) donde.append(activar);
}
function elegirParteKit(parte) { parteKit = parte; pintarPartesKit(); }
document.querySelectorAll("#kit-partes [data-parte]").forEach(b => b.addEventListener("click", () => elegirParteKit(b.dataset.parte)));
document.getElementById("kit-partes").addEventListener("keydown", e => {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  const otra = [...e.currentTarget.querySelectorAll("[data-parte]")].find(b => b !== document.activeElement);
  otra.focus(); otra.click();
});
function pintarVinculosKit() {
  pintarProductosVinculados();
  pintarPartesKit();
}
// Una fila que se abre al tocarla: cara o icono, nombre, estado y lo que se puede hacer
function filaKit({ clave, icono, cara, nombre, estado, clase = "", abierta = false }) {
  const fila = document.createElement("details"), cabecera = document.createElement("summary"), titulo = document.createElement("strong"),
    nota = document.createElement("p"), dibujo = document.createElement("span"), enlaces = document.createElement("div");
  fila.className = "kit-mascota kit-mascota--plegable"; fila.dataset.producto = clave; fila.open = abierta;
  cabecera.className = "kit-mascota__cabecera";
  titulo.textContent = nombre;
  nota.className = "grupo__nota kit-estado" + (clase ? " kit-estado--" + clase : ""); nota.textContent = estado;
  dibujo.className = "kit-cara" + (icono ? " i i-solo " + icono : ""); if (cara) dibujo.textContent = cara;
  dibujo.ariaHidden = "true";
  enlaces.className = "kit-enlaces";
  cabecera.append(titulo, nota, dibujo);
  fila.append(cabecera, enlaces);
  return { fila, enlaces, dibujo, nota };
}
const enlaceKit = (texto, alPulsar) => { const b = document.createElement("button"); b.type = "button"; b.className = "enlace"; b.textContent = texto; b.addEventListener("click", alPulsar); return b; };
const codigoKit = p => { const n = document.createElement("span"); n.className = "grupo__nota kit-codigo"; n.textContent = "Código: " + p.codigo; return n; };
const FORMAS_PIEZA = { tarjeta: "Tarjeta", llavero: "Llavero" };
function nombreProducto(p) {
  if (p.tipo === "placa") return p.mascota_id ? "Placa · " + (mascotas.find(m => m.id === p.mascota_id)?.nombre || "Mascota") : "Placa para mascota";
  return p.tipo === "tarjeta" ? [FORMAS_PIEZA[p.forma] || "Tarjeta o llavero", p.nombre].filter(Boolean).join(" · ")
    : "Cartel de emergencia" + (casas.length > 1 && !p.revocado_en ? " · " + (casaDelCartel(p.codigo)?.nombre || "Elige su casa") : "");
}
const mascotasDelCartel = casa => casa && typeof mascotasDeCasa === "function" ? mascotasDeCasa(casa) : "Activo";   // js/casas.js
function pintarProductosVinculados() {
  const cajas = { tarjeta: document.getElementById("kit-tarjeta-fisica"), cartel: document.getElementById("kit-cartel-fisico") };
  const retirados = document.getElementById("kit-productos-retirados");
  const abiertas = new Set(Object.values(cajas).flatMap(c => [...c.children]).filter(f => f.open).map(f => f.dataset.producto));   // al repintar no se cierra
  if (typeof aparcarCartel === "function") aparcarCartel();   // js/casas.js: su bloque puede estar dentro de una de estas filas
  cajas.tarjeta.replaceChildren(); cajas.cartel.replaceChildren(); retirados.replaceChildren();
  document.getElementById("kit-retirados").hidden = !productosFisicos.some(p => p.revocado_en);
  document.getElementById("kit-vinculos-estado").textContent = !estadoVinculos ? "No hemos podido comprobar tus productos. Recarga para consultar su estado." : "";
  productosFisicos.filter(p => p.revocado_en).forEach(p => {
    const fila = document.createElement("article"), nombre = document.createElement("strong"), info = document.createElement("p");
    fila.className = "kit-mascota"; info.className = "grupo__nota";
    nombre.textContent = nombreProducto(p); info.textContent = "Ya no funciona · " + p.codigo;
    fila.append(nombre, info); retirados.append(fila);
  });
  productosFisicos.filter(p => p.tipo !== "placa" && !p.revocado_en).forEach(p => {
    const mia = p.usuario_id === usuarioId, tarjeta = p.tipo === "tarjeta", sinCasa = !tarjeta && cartelesSinCasa.has(p.codigo),   // js/casas.js
      sinSitio = tarjeta && !p.nombre && productosFisicos.filter(x => x.tipo === "tarjeta" && !x.revocado_en).length > 1;   // con una sola no hace falta
    const { fila, enlaces } = filaKit({ clave: p.codigo, abierta: abiertas.has(p.codigo),
      icono: !tarjeta ? "i-casa" : ({ tarjeta: "i-tarjeta", llavero: "i-llave" })[p.forma] || "i-ayuda",
      // Arriba, qué es; debajo, dónde va. En el cartel, su casa y las mascotas que viven en ella
      nombre: tarjeta ? FORMAS_PIEZA[p.forma] || "Tarjeta o llavero" : sinCasa ? "Cartel" : casaDelCartel(p.codigo)?.nombre || casas[0]?.nombre || "Mi casa",
      estado: tarjeta ? p.nombre || (!sinSitio ? "Activa" : p.forma === "llavero" ? "¿Dónde lo llevas?" : "¿Dónde la llevas?") : sinCasa ? "¿En qué casa está?" : mascotasDelCartel(casaDelCartel(p.codigo) || casas[0]),
      clase: (tarjeta ? sinSitio : sinCasa) ? "falta" : "" });
    if (!tarjeta && (casas.length > 1 || sinCasa)) enlaces.before(selectorCasa(p));
    if (mia && tarjeta) enlaces.append(enlaceKit(p.nombre ? "Cambiar de sitio" : "Elegir sitio", () => abrirPieza(p)));
    if (mia && revocacionDisponible) enlaces.append(enlaceKit(p.forma === "llavero" ? "Lo he perdido o ya no lo uso" : tarjeta ? "La he perdido o ya no la uso" : "Ya no uso este cartel", () => abrirRetirada(p.codigo)));
    enlaces.append(codigoKit(p));
    if (!tarjeta && mia && !sinCasa && typeof prepararFilaCasa === "function") prepararFilaCasa(fila, casaDelCartel(p.codigo), enlaces);
    cajas[p.tipo].append(fila);
  });
  if (typeof colocarCartel === "function") colocarCartel();
}
// Dónde se lleva (js/pieza.js, SQL 95)
let piezaAbierta = null, leerPieza = null, guardandoPieza = false;
function abrirPieza(p) {
  const ventana = document.getElementById("ventana-pieza");
  if (ventana.open || guardandoPieza) return;
  piezaAbierta = p;
  document.getElementById("pieza-titulo").textContent = tituloPieza(p.forma);
  leerPieza = preguntarPieza(document.getElementById("pieza-preguntas"), p);
  document.getElementById("pieza-aviso").hidden = true;
  ventana.showModal();
}
document.getElementById("pieza-cancelar").addEventListener("click", () => { if (!guardandoPieza) document.getElementById("ventana-pieza").close(); });
document.getElementById("ventana-pieza").addEventListener("cancel", e => { if (guardandoPieza) e.preventDefault(); });
document.getElementById("form-pieza").addEventListener("submit", async e => {
  e.preventDefault();
  if (guardandoPieza || !piezaAbierta) return;
  const dicho = leerPieza(), boton = document.getElementById("pieza-guardar"), codigo = piezaAbierta.codigo;
  guardandoPieza = boton.disabled = true;
  try {
    await guardarPieza(codigo, dicho);
    productosFisicos = productosFisicos.map(p => p.codigo === codigo ? { ...p, ...dicho } : p);
    document.getElementById("ventana-pieza").close();
    pintarProductosVinculados();
  } catch { mostrarAviso(document.getElementById("pieza-aviso"), "No hemos podido guardarlo. Inténtalo de nuevo.", "error"); }
  finally { guardandoPieza = boton.disabled = false; }
});
let productoARetirar = null, retiradaEnCurso = false;
const dialogoRetirar = document.getElementById("ventana-revocar-producto");
function abrirRetirada(codigo) {
  if (retiradaEnCurso || !revocacionDisponible || dialogoRetirar.open) return;
  const p = productosFisicos.find(x => x.codigo === codigo && !x.revocado_en);
  if (!p) return;
  productoARetirar = p.codigo;
  document.getElementById("revocar-producto-titulo").textContent = p.tipo === "placa" ? "Eliminar placa" : p.tipo === "tarjeta" ? ({ tarjeta: "Eliminar tarjeta", llavero: "Eliminar llavero" })[p.forma] || "Eliminar tarjeta o llavero" : "Eliminar cartel";
  document.getElementById("revocar-producto-nombre").textContent = nombreProducto(p) + " · " + p.codigo;
  // Una placa puesta solo se anula si se ha perdido
  const m = p.tipo === "placa" && mascotas.find(x => x.id === p.mascota_id), buscando = document.getElementById("revocar-producto-busqueda");
  if (m) document.getElementById("revocar-producto-titulo").textContent = m.nombre + " ha perdido su placa";
  document.getElementById("revocar-producto-nota").textContent = m ? "Si crees que puede aparecer, espera: quien la encuentre podrá avisarte. Si solo quieres quitársela, elige «Ya no la lleva»."
    : "Hazlo solo si se ha perdido o ya no se usa. No se podrá volver a activar.";
  document.getElementById("revocar-producto-confirmar").textContent = m ? "Anular esta placa" : "Eliminar para siempre";
  buscando.hidden = !m?.modo_perdida;
  buscando.textContent = m ? "Estás buscando a " + m.nombre + ". Si lleva esta placa y alguien la escanea, no podrá avisarte." : "";
  document.getElementById("revocar-producto-aviso").hidden = true;
  document.getElementById("revocar-producto-confirmar").disabled = false;
  dialogoRetirar.showModal();
  document.getElementById("revocar-producto-cancelar").focus();
}
dialogoRetirar.addEventListener("cancel", e => { if (retiradaEnCurso) e.preventDefault(); });
dialogoRetirar.addEventListener("close", () => { productoARetirar = null; });
document.getElementById("revocar-producto-confirmar").addEventListener("click", async () => {
  if (retiradaEnCurso || !productoARetirar || !revocacionDisponible) return;
  const codigo = productoARetirar, perdida = productosFisicos.find(p => p.codigo === codigo && p.tipo === "placa" && p.mascota_id), suya = perdida && mascotas.find(m => m.id === perdida.mascota_id);
  const confirmar = document.getElementById("revocar-producto-confirmar");
  const cancelar = document.getElementById("revocar-producto-cancelar");
  const mensaje = document.getElementById("revocar-producto-aviso");
  retiradaEnCurso = confirmar.disabled = cancelar.disabled = true;
  try {
    let instante = null;
    try {
      const { data, error } = await bd.rpc("revocar_producto", { p_codigo: codigo });
      if (!error && typeof data === "string" && Number.isFinite(Date.parse(data))) instante = data;
    } catch {}
    if (!instante) {
      // Una respuesta HTTP perdida no debe hacer aparecer activo un QR que se retiró.
      const {data,error} = await bd.from("codigos_fisicos").select("revocado_en").eq("codigo", codigo).maybeSingle();
      if (error || !data?.revocado_en) throw Error();
      instante = data.revocado_en;
    }
    // Invalidar una carga anterior y actualizar la lista con el resultado confirmado.
    ++turnoCargarMascotas;
    productosFisicos = productosFisicos.map(p => p.codigo === codigo ? {...p,revocado_en:instante} : p);
    placasActivadas = new Map(productosFisicos.filter(p => p.tipo === "placa" && p.mascota_id && !p.revocado_en).map(p => [p.mascota_id,p.codigo]));
    dialogoRetirar.close();
    if (!suya) mostrarAviso(aviso, "Eliminado. Lo demás sigue funcionando.");
    await plegarAlBorrar([...document.querySelectorAll("#kit-detalles [data-producto]")].find(f => f.dataset.producto === codigo));   // js/conexion.js
    if (suya?.placa === "kit" && !placasActivadas.has(suya.id)) await guardarPlaca(suya, null);   // ya no lleva la comprada
    pintarVinculosKit(); pintarBotonesPlacas(); actualizarPlan();
    if (suya) ofrecerOtraPlaca(suya);
  } catch {
    mostrarAviso(mensaje,"No hemos podido confirmar la retirada. Reintenta o recarga para comprobar su estado.","error");
  } finally { retiradaEnCurso = confirmar.disabled = cancelar.disabled = false; }
});
// Anulada por pérdida: que no se quede sin ninguna. Si lleva otra comprada, no hace falta
function ofrecerOtraPlaca(m) {
  if (placasActivadas.has(m.id)) return mostrarAviso(aviso, "Placa anulada. " + m.nombre + " sigue llevando la otra.");
  const ventana = document.getElementById("ventana-placa-perdida");
  document.getElementById("placa-perdida-titulo").textContent = "Placa anulada";
  document.getElementById("placa-perdida-texto").textContent = m.nombre + " se ha quedado sin placa. Imprime una gratis para que la lleve mientras consigues otra.";
  ventana.returnValue = "";
  ventana.addEventListener("close", () => { if (ventana.returnValue === "imprimir") imprimirPlaca(m); }, { once: true });
  ventana.showModal();
}
// Descargarla es ponérsela: no hay que marcar nada aparte
async function imprimirPlaca(m, boton = document.createElement("button")) {
  const opciones = await elegirOpcionesPlaca(m);
  if (opciones && await descargarKit(boton, () => pdfPlaca(m, opciones.telefono)) && !llevaPlaca(m)) guardarPlaca(m, "impresa");
}
// Una fila por mascota, diferenciando un QR descargable de una medalla física vinculada.
const llevaPlaca = m => placasActivadas.has(m.id) || m.placa === "impresa";
const estadoDePlaca = m => placasActivadas.has(m.id) ? "Lleva su placa comprada" : m.placa === "impresa" ? "Lleva su placa impresa"
  : m.placa === "kit" ? "Falta activar su placa" : m.placa === "sin_placa" ? "No necesita placa" : "Aún no tiene placa";
async function descargarKit(boton, generar) {
  if (boton.disabled) return false;
  const mensaje = document.getElementById("aviso-kit");
  boton.disabled = true;
  mensaje.hidden = true;
  try {
    await generar();
    mostrarAviso(mensaje, "PDF generado. Imprime al 100 % y comprueba el QR con la cámara.");
    return true;
  } catch {
    mostrarAviso(mensaje, "No hemos podido generar el PDF. Inténtalo de nuevo.", "error");
    return false;
  } finally { boton.disabled = false; }
}
// Antes de descargar la placa se pregunta si se imprime el teléfono. Devuelve null si se cancela.
async function elegirOpcionesPlaca(m) {
  const ventana = document.getElementById("ventana-placa");
  const casilla = document.getElementById("placa-con-telefono");
  const telefono = formPerfil.telefono.value.trim();
  document.getElementById("ventana-placa-nombre").textContent = m.nombre;
  document.getElementById("placa-telefono-numero").textContent = telefono;
  casilla.checked = false;
  casilla.disabled = !telefono;
  document.getElementById("placa-telefono-nota").textContent = telefono
    ? "Podrán llamarte aunque no sepan usar el QR. Cualquiera que vea la placa podrá leerlo y, si cambias de número, tendrás que imprimirla otra vez."
    : "Para poder imprimirlo, guarda antes tu teléfono en Ajustes.";
  ventana.returnValue = "";
  const descargar = await new Promise((resolver) => {
    ventana.addEventListener("close", () => resolver(ventana.returnValue === "descargar"), { once: true });   // Esc = cancelar
    ventana.showModal();
  });
  return descargar ? { telefono: casilla.checked && telefono ? telefono : null } : null;
}
const crearBoton = (clase, texto, alPulsar) => {
  const boton = document.createElement("button");
  boton.type = "button"; boton.className = clase; boton.textContent = texto;
  boton.addEventListener("click", alPulsar);
  return boton;
};
// Sin placa: marcada, deja de recordarse; al ponerle una se desmarca sola
function casillaPlaca(m) {
  const etiqueta = document.createElement("label"), casilla = document.createElement("input"), texto = document.createElement("span");
  etiqueta.className = "kit-casilla"; casilla.type = "checkbox"; casilla.dataset.sinPlaca = m.id; texto.textContent = "No necesita placa";
  casilla.checked = m.placa === "sin_placa";
  casilla.addEventListener("change", async () => {
    const lista = casilla.closest(".kit-mascotas").id;
    await guardarPlaca(m, casilla.checked ? "sin_placa" : null);
    [...document.getElementById(lista).querySelectorAll("[data-sin-placa]")].find(c => c.dataset.sinPlaca === m.id)?.focus({ preventScroll: true });
  });
  etiqueta.append(casilla, texto);
  return etiqueta;
}
// Todo lo de la placa como objeto está aquí; en la ficha solo se elige qué se ve al escanearla
function pintarBotonesPlacas() {
  const caja = document.getElementById("botones-placas");
  const abiertas = new Set([...caja.children].filter(f => f.open).map(f => f.dataset.mascota));   // al repintar no se cierra la que se está mirando
  pintarPlacasCompradas();
  caja.replaceChildren();
  mascotas.forEach(m => {
    // Cerrada: su foto y si lleva placa. Lo que se puede hacer, al tocarla
    const fila = document.createElement("details");
    fila.className = "kit-mascota kit-mascota--plegable";
    fila.dataset.mascota = m.id;
    fila.open = abiertas.has(m.id) || mascotas.length === 1;
    const cabecera = document.createElement("summary");
    cabecera.className = "kit-mascota__cabecera";
    const nombre = document.createElement("strong");
    nombre.textContent = m.nombre;
    const estado = document.createElement("p");
    estado.className = "grupo__nota kit-estado" + (!estadoVinculos ? "" : llevaPlaca(m) ? " kit-estado--si" : m.placa === "sin_placa" ? "" : " kit-estado--falta");
    estado.textContent = !estadoVinculos ? "No hemos podido comprobar su placa física"
      : placasActivadas.has(m.id) ? "Ya lleva la comprada" : estadoDePlaca(m);
    const foto = document.createElement("span");
    foto.className = "kit-cara"; foto.textContent = emojiDeEspecie(m.especie);
    cabecera.append(nombre, estado, foto);
    if (m.fotos?.length) ponerCaraPlaca(foto, m);
    fila.append(cabecera);
    const imprimir = (boton) => imprimirPlaca(m, boton), descargar = (e) => imprimir(e.currentTarget);
    const enlaces = document.createElement("div");
    enlaces.className = "kit-enlaces";
    enlaces.append(crearBoton("enlace", "Elegir qué se ve al escanearla", () => abrirFicha(m, "identificacion")));
    const anular = m.codigo_placa && m.propietario_id === usuarioId;
    const delKit = productosFisicos.filter(p => p.tipo === "placa" && p.mascota_id === m.id && !p.revocado_en);
    if (!delKit.length) {
      const acciones = document.createElement("div"), impresa = m.placa === "impresa";
      acciones.className = "kit-acciones";
      acciones.append(crearBoton("boton i i-documento" + (impresa || m.placa === "sin_placa" ? " boton--secundario" : ""), impresa ? "Descargarla otra vez" : "Descargar placa (PDF)", descargar));
      if (impresa) {
        enlaces.append(crearBoton("enlace", "Ya no la lleva", () => guardarPlaca(m, null)));
        if (anular) enlaces.append(crearBoton("enlace", "La ha perdido", () => abrirRotacionQr("placa", m, imprimir)));
      }
      fila.append(acciones, impresa ? enlaces : casillaPlaca(m));
    } else {
      // La comprada se gestiona en su parte; aquí solo queda llevar otra de papel
      enlaces.replaceChildren(crearBoton("enlace", "Imprimir otra de repuesto (PDF)", descargar));
      if (anular) enlaces.append(crearBoton("enlace", "Ha perdido la impresa", () => abrirRotacionQr("placa", m, imprimir)));
      fila.append(enlaces);
    }
    caja.append(fila);
  });
  const sinPlaca = mascotas.filter(m => !llevaPlaca(m) && m.placa !== "sin_placa").map(m => m.nombre);
  document.getElementById("kit-placas-estado").textContent = !estadoVinculos || !mascotas.length ? "Un QR para cada mascota"
    : sinPlaca.length ? "Sin placa: " + sinPlaca.join(" · ") : mascotas.every(llevaPlaca) ? "Todas llevan placa" : "Todo listo";
}
const carasPlacas = new Map();   // ruta de la foto → su enlace, para no pedirlo cada vez que se repinta
async function ponerCaraPlaca(hueco, m) {
  const perfil = fotoDePerfil(m.fotos);   // js/especies.js
  if (!perfil) return;
  if (!carasPlacas.has(perfil.ruta)) carasPlacas.set(perfil.ruta, enlacesDeFotos([perfil.ruta]).then(e => e[perfil.ruta]).catch(() => null));
  const enlace = await carasPlacas.get(perfil.ruta);
  if (!enlace) return void carasPlacas.delete(perfil.ruta);
  const img = document.createElement("img");
  img.alt = ""; img.src = enlace;
  img.addEventListener("error", () => { hueco.textContent = emojiDeEspecie(m.especie); });
  hueco.replaceChildren(img);
}
// La del kit se sabe sola (codigos_fisicos). Lo demás, en la columna placa (SQL 34): "impresa", "sin_placa" o nada todavía
async function guardarPlaca(m, placa) {
  const cajas = ["botones-placas", "placas-puestas"].map(id => document.getElementById(id));   // sale en los dos kits
  cajas.forEach(c => { c.inert = true; });
  try {
    const { data, error } = await bd.rpc("guardar_cambios_mascota_v2", { p_id: m.id, p_base: { placa: m.placa ?? null }, p_cambios: { placa } });
    if (error || !data?.ok) throw error || Error();
    m.placa = placa;
  } catch {
    mostrarAviso(aviso, "No hemos podido guardar qué placa lleva " + m.nombre + ". Recarga la página e inténtalo de nuevo.", "error");
  } finally { cajas.forEach(c => { c.inert = false; }); }
  pintarBotonesPlacas(); actualizarPlan();
}
// Placas compradas. Puesta o en espera (SQL 55 y 94). Perderla es otra cosa: se anula para siempre y sigue apuntada a su mascota,
// porque quien la pierde conservará las ventajas y quien la quita, no (regla de Jon, 31-dic).
function pintarPlacasCompradas() {
  const puestas = document.getElementById("placas-puestas"), espera = document.getElementById("placas-en-espera");
  const abiertas = new Set([...puestas.children, ...espera.children].filter(f => f.open).map(f => f.dataset.producto));
  const comprada = new Set(), libre = estadoVinculos && productosFisicos.find(p => p.tipo === "placa" && p.liberado_en && !p.revocado_en && !p.mascota_id && p.usuario_id === usuarioId);
  puestas.replaceChildren(); espera.replaceChildren();
  productosFisicos.filter(p => p.tipo === "placa" && !p.revocado_en).forEach(p => {
    const m = mascotas.find(x => x.id === p.mascota_id);
    if (m) {
      comprada.add(m.id);
      const { fila, enlaces, dibujo } = filaKit({ clave: p.codigo, cara: emojiDeEspecie(m.especie), nombre: m.nombre, estado: "Puesta", clase: "si", abierta: abiertas.has(p.codigo) });
      if (m.fotos?.length) ponerCaraPlaca(dibujo, m);
      enlaces.append(enlaceKit("Elegir qué se ve al escanearla", () => abrirFicha(m, "identificacion")));
      if (revocacionDisponible && (p.usuario_id === usuarioId || m.propietario_id === usuarioId)) enlaces.append(enlaceKit("Ya no la lleva", () => abrirQuitarPlaca(p, m)),
        enlaceKit("La ha perdido", () => abrirRetirada(p.codigo)));
      enlaces.append(codigoKit(p));
      puestas.append(fila);
    } else if (p.liberado_en) {
      const { fila, enlaces } = filaKit({ clave: p.codigo, icono: "i-huella", nombre: "Placa disponible", estado: "Pónsela a una mascota", clase: "libre", abierta: abiertas.has(p.codigo) });
      const acciones = document.createElement("div"), poner = document.createElement("a");
      acciones.className = "kit-acciones";
      poner.className = "boton"; poner.href = "/activar.html?c=" + encodeURIComponent(p.codigo); poner.textContent = "Ponérsela a una mascota";
      acciones.append(poner);
      enlaces.before(acciones);
      if (revocacionDisponible) enlaces.append(enlaceKit("Eliminar placa", () => abrirRetirada(p.codigo)));
      enlaces.append(codigoKit(p));
      espera.append(fila);
    }
  });
  // Las demás mascotas también salen: cómo están y qué se puede hacer
  if (estadoVinculos) mascotas.filter(m => !comprada.has(m.id)).forEach(m => {
    const { fila, enlaces, dibujo } = filaKit({ clave: "sin-" + m.id, cara: emojiDeEspecie(m.especie), nombre: m.nombre, estado: estadoDePlaca(m), abierta: abiertas.has("sin-" + m.id) });
    if (m.fotos?.length) ponerCaraPlaca(dibujo, m);
    if (libre) {
      const acciones = document.createElement("div"), poner = document.createElement("a");
      acciones.className = "kit-acciones";
      poner.className = "boton"; poner.href = "/activar.html?c=" + encodeURIComponent(libre.codigo) + "&m=" + encodeURIComponent(m.id); poner.textContent = "Ponerle la placa disponible";
      acciones.append(poner);
      enlaces.before(acciones);
    }
    enlaces.append(enlaceKit(m.placa === "impresa" ? "Ver su placa impresa" : "Imprimir su placa", () => {
      irABloquePlan("kit-placas");   // js/plan.js
      const suya = [...document.getElementById("botones-placas").children].find(f => f.dataset.mascota === m.id);
      if (suya) { suya.open = true; suya.querySelector("summary").focus({ preventScroll: true }); suya.scrollIntoView({ behavior: "smooth", block: "center" }); }
    }));
    if (m.placa !== "impresa") fila.append(casillaPlaca(m));
    puestas.append(fila);
  });
}
let placaAQuitar = null, quitandoPlaca = false;
const dialogoQuitar = document.getElementById("ventana-quitar-placa");
function abrirQuitarPlaca(p, m) {
  if (quitandoPlaca || dialogoQuitar.open) return;
  placaAQuitar = { codigo: p.codigo, mascota: m };
  document.getElementById("quitar-placa-titulo").textContent = "Quitar la placa de " + m.nombre;
  document.getElementById("quitar-placa-titulo").textContent = m.nombre + " ya no lleva su placa";
  document.getElementById("quitar-placa-explicacion").textContent = "Al escanearla ya no saldrá la ficha de " + m.nombre + ". Se queda en tu cuenta, disponible, y podrás volver a ponerla cuando quieras, a la misma mascota o a otra. Si se ha perdido, cancela y elige «La ha perdido».";
  const buscando = document.getElementById("quitar-placa-busqueda");
  buscando.hidden = !m.modo_perdida;
  buscando.textContent = "Estás buscando a " + m.nombre + ". Si lleva esta placa y alguien la escanea, no podrá avisarte.";
  document.getElementById("quitar-placa-aviso").hidden = true;
  dialogoQuitar.showModal();
  document.getElementById("quitar-placa-cancelar").focus();
}
dialogoQuitar.addEventListener("cancel", e => { if (quitandoPlaca) e.preventDefault(); });
dialogoQuitar.addEventListener("close", () => { placaAQuitar = null; });
document.getElementById("quitar-placa-confirmar").addEventListener("click", async () => {
  if (quitandoPlaca || !placaAQuitar) return;
  const { codigo, mascota: m } = placaAQuitar;
  const botones = ["quitar-placa-confirmar", "quitar-placa-cancelar"].map(id => document.getElementById(id));
  quitandoPlaca = true; botones.forEach(b => b.disabled = true);
  try {
    let instante = null;
    try {
      const { data, error } = await bd.rpc("quitar_placa_v2", { p_codigo: codigo });
      if (!error && typeof data === "string" && Number.isFinite(Date.parse(data))) instante = data;
    } catch {}
    if (!instante) {   // quizá solo se perdió la respuesta
      const { data, error } = await bd.from("codigos_fisicos").select("liberado_en, revocado_en").eq("codigo", codigo).maybeSingle();
      if (error || !data?.liberado_en || data.revocado_en) throw Error();
      instante = data.liberado_en;
    }
    quitandoPlaca = false;
    dialogoQuitar.close();
    mostrarAviso(aviso, m.nombre + " ya no lleva esa placa. Está disponible para otra mascota.");
    ++turnoCargarMascotas;
    await cargarMascotas();
    pintarVinculosKit(); pintarBotonesPlacas(); actualizarPlan();
  } catch {
    mostrarAviso(document.getElementById("quitar-placa-aviso"), "No hemos podido quitarla. Inténtalo de nuevo o recarga la página.", "error");
  } finally { quitandoPlaca = false; botones.forEach(b => b.disabled = false); }
});
function abrirActivacionKit() {
  const campo = document.getElementById("codigo-producto-kit");
  const mensaje = document.getElementById("aviso-codigo-kit");
  const codigo = campo.value.trim();
  if (!/^[A-Za-z0-9]{1,16}$/.test(codigo)) {
    mensaje.textContent = "Revisa el código: solo letras y números, hasta 16 caracteres.";
    campo.focus();
    return;
  }
  location.assign("/activar.html?c=" + encodeURIComponent(codigo.toUpperCase()));
}
document.getElementById("activar-producto-kit").addEventListener("click", abrirActivacionKit);
document.getElementById("codigo-producto-kit").addEventListener("keydown", e => {
  if (e.key === "Enter") { e.preventDefault(); abrirActivacionKit(); }
});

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
// Pregunta la zona que saldrá en el cartel y dice si llevará el teléfono. Devuelve null si se cancela.
async function elegirZonaCartel(m, telefono) {
  const ventana = document.getElementById("ventana-cartel-busqueda");
  const campo = document.getElementById("cartel-zona");
  document.getElementById("ventana-cartel-nombre").textContent = m.nombre;
  const zona = prepararZonaCartel(m, campo);   // js/buscar-direccion.js: la del mapa, o la que se dejó escrita
  document.getElementById("cartel-telefono-nota").textContent = telefono ? "Saldrá tu teléfono: " + telefono + "."
    : m.llevoBusqueda ? "Saldrá sin teléfono, porque has elegido no mostrar el tuyo."
    : m.propietario_id !== usuarioId ? "Saldrá sin teléfono, porque la ficha está en la cuenta de otra persona."
    : m.telefono_en_placa === "nunca" ? "Saldrá sin teléfono, porque en su ficha elegiste «Solo mis contactos»."
    : "Saldrá sin teléfono. Si quieres que te llamen, guárdalo antes en Ajustes.";
  ventana.returnValue = "";
  const descargar = await new Promise((resolver) => {
    ventana.addEventListener("close", () => resolver(ventana.returnValue === "descargar"), { once: true });   // Esc = cancelar
    ventana.showModal();
  });
  if (!descargar) return null;
  await zona.lista;
  zona.guardar();
  return campo.value.trim();
}
async function descargarCartelBusqueda(m, boton) {
  const telefono = m.llevoBusqueda ? busquedasContacto.get(m.id)?.telefono || null : m.telefono_en_placa === "nunca" || m.propietario_id !== usuarioId ? null : formPerfil.telefono.value.trim() || null;
  const lugar = await elegirZonaCartel(m, telefono);
  if (lugar === null) return;
  boton.disabled = true;
  try {
    const perfil = fotoDePerfil(m.fotos);
    const fotoPublica = perfil && ["todos","busqueda"].includes(perfil.visibilidad) ? perfil : null;
    const enlaces = fotoPublica ? await enlacesDeFotos([fotoPublica.ruta]) : {};
    await pdfCartelBusqueda({ mascota: m, telefono, lugar, foto: fotoPublica ? enlaces[fotoPublica.ruta] : null });
  } catch(error) {
    mostrarAviso(aviso, error?.message === "CARTEL_TEXTO_NO_COMPATIBLE"
      ? "El cartel no admite algunos caracteres del texto. No hemos creado un cartel incorrecto. Revisa el nombre y el mensaje."
      : error?.message === "CARTEL_TEXTO_LARGO"
      ? "El mensaje o las señas son demasiado largos para el cartel. Acórtalos sin quitar información importante y vuelve a descargarlo."
      : "No hemos podido crear el cartel. Pulsa Cartel para reintentar.", "error");
  } finally { boton.disabled = false; }
}

function estadoPublicacionMapa(m, ahora = Date.now()) {
  if (m.difusion_bloqueada_en) return { texto:"La difusión pública está retirada. La placa física y los avisos privados siguen disponibles.", renovar:false };
  if (!m.avisar_comunidad || m.zona_latitud == null || m.zona_longitud == null) return null;
  const inicio = Date.parse(m.mapa_renovado_en || m.perdida_desde);
  if (!Number.isFinite(inicio)) return null;
  const vence = inicio + 30 * 86400000;
  if (vence <= ahora) return {texto:"Han pasado 30 días. La búsqueda sigue activa, pero ya no aparece en el mapa.",renovar:true};
  const fecha = new Date(vence).toLocaleDateString("es-ES",{day:"numeric",month:"long"});
  return {texto:"Publicación en el mapa hasta el " + fecha + ".",renovar:vence-ahora <= 5*86400000};
}
async function renovarPublicacionMapa(m, boton) {
  if (boton.disabled) return;
  boton.disabled = true;
  try {
    const {data,error} = await bd.rpc("renovar_mapa_busqueda_v2",{p_mascota:m.id});
    if (error || !data) throw error || new Error("Respuesta incompleta");
    const cargada = await (m.llevoBusqueda ? cargarCuidadas() : cargarMascotas()) !== false;
    mostrarAviso(aviso,cargada ? "Vigencia del mapa actualizada. La búsqueda continúa sin reenviar avisos." : "Vigencia guardada. Recarga para comprobar el mapa.");
  } catch(error) { mostrarAviso(aviso,traducirError(error),"error"); }
  finally { boton.disabled = false; }
}

// Lo del modo búsqueda en cada tarjeta, todo en un mismo sitio:
//   en casa     → "En casa" + botón "Se ha perdido"
//   en búsqueda → recuadro "Buscando a…" con Compartir, Cartel,
//                 "Nuevo avistamiento" y "Finalizar la búsqueda" (luego: ¿ya está en casa u otro motivo?)
function barraModoBusqueda(m) {
  const barra = document.createElement("div");
  const boton = document.createElement("button");
  boton.type = "button";
  if (m.modo_perdida) {
    barra.className = "modo-busqueda modo-busqueda--activo";
    const titulo = document.createElement("p");
    titulo.className = "modo-busqueda__titulo";
    titulo.textContent = "Buscando a " + m.nombre;
    barra.append(titulo);
    if (m.perdida_desde) {
      const desde = document.createElement("p");
      desde.className = "modo-busqueda__desde";
      desde.textContent = desdeCuando(m.perdida_desde);   // está en js/conexion.js
      barra.append(desde);
    }
    const deContacto = typeof busquedasContacto !== "undefined" && busquedasContacto.get(m.id);   // la lleva quien la cuidaba (SQL 91)
    if (deContacto) barra.append(estadoBusquedaContacto(m, deContacto));   // js/confianza.js
    const revision = !m.difusion_bloqueada_en && (m.llevoBusqueda ? deContacto?.comunidad : solicitudes.get(m.id));
    if (revision === "pendiente" || revision === "rechazada") {
      const espera = document.createElement("p");
      espera.className = "modo-busqueda__desde";
      espera.textContent = revision === "pendiente" ? COMUNIDAD_PENDIENTE + " Lo demás ya funciona."
        : "Hemos revisado esta búsqueda y no enviaremos la alerta a la Comunidad. Lo demás funciona igual.";
      barra.append(espera);
    }
    const publicacion = estadoPublicacionMapa(m);
    if (publicacion) {
      const texto = document.createElement("p");
      texto.className = "modo-busqueda__desde";
      texto.textContent = publicacion.texto;
      barra.append(texto);
      if (publicacion.renovar) {
        const renovar = document.createElement("button");
        renovar.type = "button";
        renovar.className = "boton boton--secundario boton--pequeno";
        renovar.textContent = "Renovar 30 días en el mapa";
        renovar.addEventListener("click",() => renovarPublicacionMapa(m,renovar));
        barra.append(renovar);
      }
    }
    // Compartir su página (sirve de cartel de "se busca") y cartel en PDF para imprimir
    const compartir = document.createElement("button");
    compartir.type = "button";
    compartir.className = "boton boton--pequeno i i-compartir";
    compartir.textContent = "Compartir";
    compartir.title = "Comparte su página en WhatsApp o redes para que más gente ayude a buscar";
    compartir.addEventListener("click", () => compartirPerdida(m, !!m.llevoBusqueda));
    const cartel = document.createElement("button");
    cartel.type = "button";
    cartel.className = "boton boton--pequeno boton--secundario i i-imprimir";
    cartel.textContent = "Cartel";
    cartel.title = "Descargar un cartel de búsqueda para imprimir y repartir (PDF)";
    cartel.addEventListener("click", () => descargarCartelBusqueda(m, cartel));   // está en js/pdfs.js
    const fila = document.createElement("div");
    fila.className = "modo-busqueda__fila";
    compartir.disabled = cartel.disabled = Boolean(m.difusion_bloqueada_en);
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
    if (m.llevoBusqueda) enlaces.append(botonTelefonoBusqueda(m));   // js/confianza.js
    boton.className = "boton boton--pequeno boton--secundario i i-sirena";
    boton.textContent = "Finalizar la búsqueda";
    barra.append(fila, enlaces, boton);
  } else {
    boton.className = "boton boton--pequeno boton--perdida i i-sirena";
    boton.textContent = "Se ha perdido";
    boton.title = "Empieza la búsqueda y avisa a sus contactos de confianza.";
  }
  boton.addEventListener("click", () => (m.llevoBusqueda ? terminarBusquedaContacto : cambiarModoPerdida)(m, boton));
  return m.modo_perdida ? barra : boton;
}

// Activa o desactiva el modo perdida desde la lista
let cambiandoBusqueda = false;
async function cambiarModoPerdida(m, etiqueta) {
  if (cambiandoBusqueda) return;
  cambiandoBusqueda = true;
  etiqueta.disabled = true;
  let actualizado = false;
  try {
    const activar = !m.modo_perdida;
    const cambios = { modo_perdida: activar };
    let volvio = null;
    let falloComunidad = false;
    if (!activar) {
      const respuesta = await preguntarSiHaVuelto(m);
      if (respuesta === "cancelar") return;
      volvio = respuesta === "volvio";
    } else {
      const donde = await preguntarDondeSePerdio(m);
      if (!donde) return;
      falloComunidad = !!donde.falloComunidad;
      Object.assign(cambios, { busqueda_latitud: donde.latitud, busqueda_longitud: donde.longitud,
        avisar_comunidad: donde.avisar, mensaje_perdida: donde.mensaje });
    }
    // Finalizar y avisar de que ha terminado van en una sola operación (SQL 85): o las dos cosas, o ninguna
    const { data, error } = activar ? await bd.from("mascotas").update(cambios).eq("id", m.id)
      : await bd.rpc("finalizar_busqueda_v2", { p_mascota: m.id, p_volvio: volvio, p_desde: m.perdida_desde || null });
    if (error) {
      // Puede que se guardara y solo se perdiera la respuesta: manda lo que diga la cuenta
      const guardado = await cargarMascotas() && mascotas.find((x) => x.id === m.id)?.modo_perdida === activar;
      if (!guardado) return mostrarAviso(aviso, traducirError(error), "error");
    }
    actualizado = true;
    if (data === "otra") {
      await cargarMascotas();
      return mostrarAviso(aviso, "Esta búsqueda ha cambiado desde otro dispositivo. Comprueba cómo está antes de finalizarla.", "error");
    }

    // Al terminar la búsqueda, su tarjeta sale de «Mascotas en búsqueda» antes de volver a la lista de siempre
    if (!activar) await plegarAlBorrar([...document.querySelectorAll("#lista-mascotas-busqueda [data-abrir-mascota]")]
      .find((b) => b.dataset.abrirMascota === m.id)?.closest(".mascota"));   // js/conexion.js
    if (!(await cargarMascotas())) {
      mostrarAviso(aviso, "Cambio guardado, pero no hemos podido actualizar la vista. Recarga para consultar el estado de búsqueda.", "error");
      return;
    }
    const enRevision = solicitudes.get(m.id) === "pendiente";
    mostrarAviso(aviso, activar
      ? "Búsqueda en marcha. Avisamos a los contactos de confianza que tenga asignados" +
        (cambios.avisar_comunidad && !enRevision ? " y a la Comunidad de la zona" : "") + ". Comparte también el cartel." +
        (enRevision ? " " + COMUNIDAD_PENDIENTE : "") +
        (falloComunidad ? " No hemos podido confirmar tu alta en la Comunidad." : "")
      : volvio ? "¡Qué alegría! Tu mascota está en casa y hemos finalizado la búsqueda." : "Búsqueda finalizada.", "ok", { marca: volvio });
  } catch {
    mostrarAviso(aviso, actualizado ? "No hemos podido actualizar la vista. Recarga para consultar el estado de búsqueda." : "No hemos podido confirmar el cambio. Recarga para consultar el estado de búsqueda antes de intentarlo otra vez.", "error");
  } finally {
    etiqueta.disabled = false;
    cambiandoBusqueda = false;
  }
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
  const nuevo = texto.value.trim() || null;
  const { error } = m.llevoBusqueda ? await cambiarBusquedaContacto(m, { mensaje: nuevo })   // js/confianza.js
    : await bd.from("mascotas").update({ mensaje_perdida: nuevo }).eq("id", m.id);
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarAviso(aviso, "Mensaje guardado");
  if (m.llevoBusqueda) cargarCuidadas(); else cargarMascotas();
}

// Ventana "¿Ha vuelto a casa?" → devuelve "volvio", "otro" o "cancelar"
function preguntarSiHaVuelto(m) {
  const ventana = document.getElementById("ventana-vuelta");
  document.getElementById("vuelta-titulo").textContent = "Finalizar la búsqueda de " + m.nombre;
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
  cabecera.append(nombre);
  // Quién lo ve se elige con los demás, en «Su placa y lo que ven los demás»
  fila.quien = quien;
  const linea = document.createElement("li"), titulo = document.createElement("span");
  const ponerTitulo = () => { titulo.textContent = nombre.value.trim() || "Dato sin nombre"; };
  nombre.addEventListener("input", ponerTitulo);
  ponerTitulo();
  linea.append(titulo, nombrarQuien(quien, titulo));
  document.getElementById("quien-extras").append(linea);

  const valor = document.createElement("textarea");
  valor.className = "extra__valor";
  valor.rows = 2;
  valor.maxLength = 1000;
  valor.placeholder = "Escribe aquí la información";
  valor.value = dato.valor;

  const quitar = document.createElement("button");
  quitar.type = "button";
  quitar.className = "enlace enlace--peligro";
  quitar.textContent = "Eliminar este dato";
  quitar.addEventListener("click", async () => { linea.remove(); await plegarAlBorrar(fila); actualizarBotonExtra(); });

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
  return [...listaExtra.querySelectorAll(".extra:not([data-borrando])")]
    .map((fila) => ({
      nombre: fila.querySelector(".extra__nombre").value.trim(),
      valor: fila.querySelector(".extra__valor").value.trim(),
      visibilidad: fila.quien.dataset.valor,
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
const fichaCambiada = () => {
  marcarCambios(formMascota);   // js/app.js
  formMascota.dispatchEvent(new Event("input", { bubbles: true }));
};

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
  let texto = "Se eliminará del todo cuando pulses «Guardar ficha».";
  if (foto.perfil) texto += " Tu mascota se quedará sin foto de perfil.";
  if (!(await confirmarBorrarFoto(foto, texto))) return;
  if (foto.ruta) fotosABorrar.push(foto.ruta);
  fotosFicha.splice(fotosFicha.indexOf(foto), 1);
  fichaCambiada();
  await plegarAlBorrar([...formMascota.querySelectorAll(".fotos--ficha .foto")].find((caja) => caja.foto === foto));   // js/conexion.js
  pintarFotos({ animar: true });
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

// La imagen: al tocarla se ve ampliada (js/visor-fotos.js). Para sustituirla está «Cambiar foto».
function crearImagenAmpliable(foto, alt) {
  const caja = document.createElement("div");
  caja.className = "foto__imagen";
  const img = document.createElement("img");
  img.src = foto.vista || "";
  img.alt = alt;
  caja.append(ampliable(img, alt));
  return caja;
}
function crearBotonCambiar(foto) {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "enlace";
  boton.textContent = "Cambiar foto";
  boton.setAttribute("aria-label", "Cambiar esta foto por otra");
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
  borrar.textContent = "Eliminar foto";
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
    const pie = document.createElement("div");
    pie.className = "foto__pie";
    pie.append(crearBotonCambiar(perfil), crearBotonBorrar(perfil));
    caja.append(crearImagenAmpliable(perfil, "Foto de perfil"), pie);
    huecoPerfil.append(caja);
  }
  document.getElementById("boton-anadir-perfil").hidden = !!perfil || !caben;

  // Imágenes adicionales
  listaFotos.innerHTML = "";
  const quienFotos = document.getElementById("quien-fotos");
  quienFotos.replaceChildren();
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
    pie.append(crearBotonCambiar(foto), crearBotonBorrar(foto));
    const linea = document.createElement("li"), titulo = document.createElement("span");
    const ponerTitulo = () => { titulo.textContent = "Imagen: " + pieDeFoto(foto); };
    ponerTitulo();
    detalle.addEventListener("input", ponerTitulo);
    linea.append(titulo, nombrarQuien(crearBotonQuien(foto.visibilidad, (v) => { foto.visibilidad = v; fichaCambiada(); }), titulo));
    quienFotos.append(linea);

    caja.append(crearImagenAmpliable(foto, foto.descripcion || "Imagen " + (i + 1)));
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
  dieta: "Comida", cuidados: "Cuidados", medicacion: "Medicación", microchip: "Microchip",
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

// La cara de arriba: su foto de perfil o el dibujo de su especie
function pintarCaraFicha(perfil) {
  const cara = document.getElementById("ficha-cara");
  if (!perfil || !perfil.vista) { cara.textContent = emojiDeEspecie(formMascota.especie.value); return; }
  if (cara.firstElementChild?.src === perfil.vista) return;
  const img = document.createElement("img");
  img.src = perfil.vista;
  img.alt = "";
  cara.replaceChildren(img);
}

// ¿Qué le falta a la ficha abierta para darla por completa? (lo elige el panel admin, js/plan.js)
// Lo dice arriba y en el resumen de cada apartado. Nunca impide guardar.
function revisarFichaCompleta() {
  const caja = document.getElementById("ficha-falta");
  if (formMascota.hidden || typeof datosPedidos !== "function") return;
  const m = Object.fromEntries(CAMPOS_TEXTO.map((c) => [c, formMascota[c] ? formMascota[c].value.trim() : ""]));
  m.id = editandoId;
  m.placa = fichaAbierta?.placa ?? null;   // se elige en Kit
  const perfil = perfilDeLaFicha();
  m.fotos = perfil ? [perfil] : [];
  const falta = faltaEnFicha(m);
  caja.hidden = !falta.length;
  caja.classList.toggle("ficha-falta--nueva", !editandoId);
  caja.textContent = !falta.length ? "" : editandoId ? fraseFalta(falta) : "Basta con su nombre. Lo demás, cuando quieras.";   // js/plan.js
  pintarCaraFicha(perfil);
}

function pintarVistaPrevia() {
  const caja = document.getElementById("vista-placa-movil");
  if (formMascota.hidden) return;
  revisarFichaCompleta();
  if (typeof pintarResumenFicha === "function") pintarResumenFicha();   // js/resumen-cuenta.js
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
    crearEn(caja, "p", "vista-placa__zona", !fichaAbierta?.modo_perdida ? "(Aquí saldrá un mapa con la zona aproximada, si la marcas)"
      : fichaAbierta.zona_latitud != null ? "Se perdió por esta zona (mapa con la zona aproximada)" : "No se sabe por qué zona se ha perdido.");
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
  const esTitular = !fichaAbierta || fichaAbierta.propietario_id === usuarioId;
  const telefono = esTitular ? formPerfil.telefono.value.trim() : "";
  document.getElementById("falta-telefono").hidden = !esTitular || !!telefono || cuando === "nunca";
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
    if (!visiblePara(b.dataset.valor, busqueda) || !valor) return;
    if (campo === "sexo") valor = SEXOS_PLACA[valor] || valor;
    if (campo === "fecha_nacimiento") valor = new Date(valor).toLocaleDateString("es-ES", { month: "long", year: "numeric" });
    datos.push([NOMBRES_PLACA[campo] || campo, valor]);
  });
  leerExtras().filter((d) => visiblePara(d.visibilidad, busqueda) && d.valor).forEach((d) => datos.push([d.nombre, d.valor]));
  if (datos.length) {
    crearEn(caja, "p", "vista-placa__titulo", "Lo que debes saber de mí");
    const lista = crearEn(caja, "dl", "vista-placa__datos");
    datos.forEach(([n, v]) => { crearEn(lista, "dt", "", n); crearEn(lista, "dd", "", v); });
  }

  // Imágenes adicionales públicas
  const publicas = fotosFicha.filter((f) => !f.perfil && visiblePara(f.visibilidad, busqueda) && f.vista);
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
    crearEn(caja, "p", "vista-placa__vacio", "Solo se verán su nombre y el botón de aviso.");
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

// ---------- «SU PLACA» ----------
// La placa se gestiona en Kit. La ficha solo dice cuál lleva.
function pintarPlaca() {
  document.getElementById("ficha-placa-estado").textContent = !fichaAbierta ? "Cuando guardes su ficha, podrás prepararle una placa en Kit."
    : !estadoVinculos ? "No hemos podido comprobar su placa." : estadoDePlaca(fichaAbierta) + ".";
  document.getElementById("ficha-placa-kit").hidden = !fichaAbierta;
}
document.getElementById("ficha-placa-kit").addEventListener("click", () => { const fichaAbiertaAlIr = fichaAbierta?.id; elegirPestana("kit", { subir: false }); irABloquePlan(placasActivadas.has(fichaAbiertaAlIr) ? "kit-c-placas" : "kit-placas"); });   // js/plan.js

// ---------- 6. ABRIR / CERRAR LA FICHA ----------
// Una mascota nueva empieza por lo básico; una que ya existe, con los apartados plegados y su resumen
async function abrirFicha(mascota, seccion = mascota ? null : "basico") {
  const turno = ++aperturaFicha;
  formMascota.querySelectorAll(".ficha-seccion").forEach(d => d.open = d.id === "ficha-seccion-" + seccion);
  formMascota.reset();
  editandoId = mascota ? mascota.id : null;
  idBorradorFicha = null;
  intentoAltaFicha = null;
  baseFichaServidor = mascota ? JSON.parse(JSON.stringify(mascota)) : null;
  document.getElementById("titulo-ficha").textContent = mascota ? mascota.nombre : "Nueva mascota";
  document.getElementById("boton-borrar-mascota").hidden = !mascota || mascota.propietario_id !== usuarioId;
  if (typeof pintarPropietarios === "function") pintarPropietarios(mascota);   // js/propietarios.js

  // Datos normales y su "quién lo ve"
  const visibilidad = { ...VISIBILIDAD_POR_DEFECTO, ...(mascota ? mascota.visibilidad : {}) };
  CAMPOS_TEXTO.forEach((campo) => (formMascota[campo].value = mascota ? mascota[campo] || "" : ""));
  const hoy = new Date();
  formMascota.fecha_nacimiento.max = hoy.getFullYear() + "-" + String(hoy.getMonth()+1).padStart(2,"0") + "-" + String(hoy.getDate()).padStart(2,"0");
  // «Otros datos e imágenes» se abre solo si ya hay algo dentro; si no, queda plegado
  document.getElementById("mas-detalles").open = !!mascota && ((mascota.campos_extra || []).length > 0 || (mascota.fotos || []).some((f) => !f.perfil));
  if (!mascota) formMascota.especie.value = "perro";
  if (!formMascota.telefono_en_placa.value) formMascota.telefono_en_placa.value = "perdida";
  const esTitular = !mascota || mascota.propietario_id === usuarioId;
  formMascota.telefono_en_placa.disabled = !esTitular;
  document.getElementById("nota-telefono-placa").textContent = esTitular
    ? "Es el teléfono de «Tus datos». Si no hay ninguno, solo saldrá el botón de aviso."
    : "Solo la persona titular puede decidir si muestra su teléfono. Esta vista previa no muestra sus botones de llamada.";
  fichaAbierta = mascota;
  formMascota.querySelectorAll("button.quien[data-campo]").forEach((boton) =>
    prepararBotonQuien(boton, visibilidad[boton.dataset.campo] || "confianza"));

  // Otros datos
  listaExtra.innerHTML = "";
  document.getElementById("quien-extras").replaceChildren();
  (mascota ? mascota.campos_extra : []).forEach((dato) => anadirFilaExtra(dato));
  actualizarBotonExtra();

  // Fotos
  fotosABorrar = [];
  const perfil = mascota ? fotoDePerfil(mascota.fotos) : null;   // js/especies.js
  fotosFicha = (mascota ? mascota.fotos : []).map((f) => ({ ...f, tipo: tipoDeFoto(f), perfil: f === perfil }));
  // La de perfil es siempre la mascota y la ve todo el mundo
  const nuevaPerfil = perfilDeLaFicha();
  if (nuevaPerfil) Object.assign(nuevaPerfil, { visibilidad: "todos", tipo: "mascota" });
  const enlaces = await enlacesDeFotos(fotosFicha.map((f) => f.ruta)).catch(() => ({}));
  if (turno !== aperturaFicha) return;
  fotosFicha.forEach((f) => (f.vista = enlaces[f.ruta]));
  pintarFotos();
  baseFichaFormulario = datosFichaFormulario();

  // Sus contactos de confianza (js/confianza.js)
  pintarConfianzaFicha(mascota ? mascota.id : null);
  if (typeof cargarCarta === "function") { cargarCarta(mascota); cargarRecogida(mascota); }   // js/carta.js

  mostrarSolo(formMascota);
  // Vista previa de la placa: empieza en «Por defecto»
  vistaPlaca = "normal";
  document.querySelectorAll(".vista-placa__pestanas [data-vista]").forEach((b) => b.setAttribute("aria-selected", b.dataset.vista === "normal" ? "true" : "false"));
  pintarPlaca();
  pintarVistaPrevia();
  cerrarAvisosBuenos();   // js/conexion.js
  enfocarFicha(!seccion || seccion === "basico" ? formMascota.querySelector("h2") : document.querySelector("#ficha-seccion-" + seccion + " > summary"));
  return true;
}

function cerrarFicha() {
  cambiosGuardados(formMascota);   // guardada, borrada o cancelada: ya no hay nada pendiente (js/app.js)
  mostrarTodo();
  editandoId = null;
}

// ---------- APARTADOS (la barra de abajo: Tu plan, Alertas y Ajustes) ----------
// Solo se ve un apartado cada vez. Las fichas (editar mascota o ver una que te confían)
// tapan el apartado mientras están abiertas y, al cerrarlas, se vuelve a él.
const PESTANAS = ["plan", "kit", "alertas", "ajustes"];
// Nombres antiguos (enlaces guardados, emails): a qué apartado van ahora
const PESTANAS_ANTIGUAS = { mascotas: "plan", confianza: "plan", comunidad: "ajustes", cuenta: "ajustes" };
let pestanaActual = "plan";
let rutaCuenta = null, claveHistorialCuenta = null;
let cierreFichaPendiente = false;

function direccionCuenta(pestana) {
  return location.pathname + location.search + (pestana === "plan" && !new URLSearchParams(location.search).has("comunidad") ? "" : "#" + pestana);
}
function guardarRutaCuenta(pestana, ficha = null, modo = "agregar") {
  if (modo === "ninguno") return;
  claveHistorialCuenta ||= crypto.randomUUID();
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  const anterior = rutaCuenta;
  const misma = anterior && anterior.pestana === pestana && JSON.stringify(anterior.ficha) === JSON.stringify(ficha);
  if (misma && modo !== "reemplazar") return;
  const reemplazar = !anterior || modo === "reemplazar" || misma || (anterior.ficha && ficha);
  const nueva = { clave: claveHistorialCuenta, posicion: anterior ? anterior.posicion + (reemplazar ? 0 : 1) : 0, pestana, ficha };
  if (reemplazar) history.replaceState({apCuenta:nueva}, "", direccionCuenta(pestana));
  else history.pushState({apCuenta:nueva}, "", direccionCuenta(pestana));
  rutaCuenta = nueva;
}

function cambiosBloqueanNavegacion() {
  const ocupados = ["form-mascota","form-perfil","form-comunidad","form-persona"].some(id => document.getElementById(id)?.getAttribute("aria-busy") === "true");
  if (ocupados || perfilGuardando || (typeof guardandoComunidad !== "undefined" && guardandoComunidad) || (typeof asistenteOcupado !== "undefined" && asistenteOcupado)) {
    mostrarAviso(aviso,"Espera a que termine el guardado antes de cambiar de pantalla.","error");
    return true;
  }
  if (!hayCambiosSinGuardar()) return false;
  // El navegador ya ha cambiado de entrada. Una confirmación síncrona permite
  // conservar la ficha intacta si se cancela, sin carreras con un guardado.
  if (!window.confirm("Tienes cambios sin guardar. ¿Quieres salir sin guardarlos?")) return true;
  for (const id of ["form-mascota","form-perfil","form-comunidad","form-persona"]) {
    if (!hayCambiosSinGuardar([id])) continue;
    const formulario = document.getElementById(id);
    cambiosGuardados(formulario);
    formulario.dispatchEvent(new Event("cambios-descartados"));
  }
  return false;
}

async function recuperarRutaCuenta(evento) {
  if (!usuarioId || !rutaCuenta) return;
  const destino = evento.state?.apCuenta;
  if (destino?.clave === claveHistorialCuenta && destino.posicion === rutaCuenta.posicion) return;
  const origen = rutaCuenta;
  const conocida = destino?.clave === claveHistorialCuenta && PESTANAS.includes(destino.pestana);
  const recuperarOrigen = () => {
    if (conocida) history.go(origen.posicion - destino.posicion);
    else {
      // Si una entrada ajena no tiene índice fiable, conservar la pantalla actual
      // con una sesión de historial nueva, sin reutilizar índices anteriores.
      claveHistorialCuenta = crypto.randomUUID();
      rutaCuenta = {...origen,clave:claveHistorialCuenta,posicion:0};
      history.replaceState({apCuenta:rutaCuenta},"",direccionCuenta(origen.pestana));
    }
  };
  if (cuentaBloqueada) { recuperarOrigen(); return; }
  // Dentro de la página, Atrás cierra primero una ventana abierta, igual que Esc.
  // Los controladores propios pueden impedir el cierre durante sus guardados.
  const ventana = [...document.querySelectorAll("dialog[open]")].at(-1);
  if (!cierreFichaPendiente && ventana) {
    const sucios = [...formulariosConCambios].filter(f=>ventana.contains(f));
    if (!sucios.length || window.confirm("Tienes cambios sin guardar. ¿Cerrar esta ventana sin guardarlos?")) {
      const cancelar = new Event("cancel",{cancelable:true});
      if (ventana.dispatchEvent(cancelar)) {
        sucios.forEach(cambiosGuardados);
        ventana.close();
      }
    }
    recuperarOrigen();
    return;
  }
  if (!cierreFichaPendiente && cambiosBloqueanNavegacion()) {
    recuperarOrigen();
    return;
  }
  cierreFichaPendiente = false;
  const retorno = retornoFicha;
  if (conocida) rutaCuenta = destino;
  elegirPestana(conocida ? destino.pestana : pestanaDeLaDireccion(), {subir:!retorno,historial:"ninguno"});
  if (conocida && destino.ficha) {
    const ficha = destino.ficha;
    const mascota = (ficha.tipo === "ver" ? cuidadas : mascotas).find(m=>m.id===ficha.id);
    if ((ficha.tipo === "ver" && mascota) || (ficha.tipo === "editar" && (mascota || ficha.id === null))) {
      try {
        if (ficha.tipo === "ver") await verFicha(mascota);
        else await abrirFicha(mascota || null);
      } catch {
        if (rutaCuenta !== destino) return;
        mostrarAviso(aviso,"No hemos podido abrir esta ficha. Inténtalo desde «Plan».","error");
        rutaCuenta = {...destino,ficha:null};
        history.replaceState({apCuenta:rutaCuenta},"",direccionCuenta(rutaCuenta.pestana));
      }
    } else {
      // El permiso o la ficha pueden haber desaparecido desde que se abrió.
      mostrarAviso(aviso,"Esta ficha ya no está disponible. Comprueba tus mascotas.","error");
      rutaCuenta = {...destino,ficha:null};
      history.replaceState({apCuenta:rutaCuenta},"",direccionCuenta(rutaCuenta.pestana));
    }
  } else if (retorno) {
    window.scrollTo({top:retorno.top,behavior:"instant"});
    if (retorno.foco?.isConnected && retorno.foco.getClientRects().length) retorno.foco.focus({preventScroll:true});
  }
  if (!conocida) {
    // Un enlace antiguo o una entrada anterior a esta carga: normalizar sin añadir otro paso.
    rutaCuenta = null;
    claveHistorialCuenta = null;
    guardarRutaCuenta(pestanaActual,null,"reemplazar");
  }
}

function elegirPestana(nombre, { subir = true, historial = "agregar" } = {}) {
  ++aperturaFicha;
  retornoFicha = null;
  document.body.classList.remove("con-ficha", "viendo-ficha");
  editandoId = null;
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
  guardarRutaCuenta(nombre,null,historial);
  if (typeof nuevaVisitaAlertas === "function") nuevaVisitaAlertas();   // lo ya visto pasa a «Anteriores» (js/avisos.js)
  if (nombre === "ajustes") prepararBloqueApp();
  // El mapa de zonas solo se puede dibujar con el apartado a la vista (js/comunidad.js)
  if (nombre === "ajustes") {
    if (typeof pintarResumenAjustes === "function") pintarResumenAjustes();   // js/resumen-cuenta.js
    if (formComunidad.activo.checked) prepararMapaComunidad();
  }
  mostrarInvitacionComunidad();   // el recuadro «Únete a la Comunidad» no sale en el propio apartado (js/comunidad.js)
  actualizarContadorAlertas();
  if (subir) window.scrollTo({ top: 0, behavior: "instant" });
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
window.addEventListener("popstate", recuperarRutaCuenta);
// Los enlaces #alertas antiguos también entran por popstate; no se reescribe
// el historial otra vez desde hashchange.

// Número rojo en «Alertas» y franja amarilla con las alertas sin leer
function actualizarContadorAlertas() {
  const sinLeer = (typeof avisos === "undefined" ? [] : avisos).filter((a) => !a.leido && !esAnterior(a)).length;   // js/avisos.js
  const contador = document.getElementById("contador-alertas");
  contador.hidden = sinLeer === 0;
  contador.textContent = sinLeer > 9 ? "9+" : sinLeer;
  document.querySelector('#barra-pestanas [data-pestana="alertas"]')
    .setAttribute("aria-label", sinLeer ? "Alertas: " + sinLeer + " sin leer" : "Alertas");
  const franja = document.getElementById("franja-alertas");
  franja.hidden = sinLeer === 0 || pestanaActual !== "plan" || !formMascota.hidden || !document.getElementById("ver-ficha").hidden;
  document.getElementById("franja-alertas-texto").textContent =
    sinLeer === 1 ? "Tienes 1 alerta nueva" : "Tienes " + sinLeer + " alertas nuevas";
}

// Muestra solo una ficha (tapa el apartado) u otra vez el apartado en el que estabas
function mostrarSolo(parte, mascotaVer = null) {
  const esFicha = parte === formMascota || parte.id === "ver-ficha";
  if (esFicha && !retornoFicha) retornoFicha = { top: window.scrollY, foco: document.activeElement };
  if (esFicha) guardarRutaCuenta(pestanaActual,parte === formMascota ? {tipo:"editar",id:editandoId} : {tipo:"ver",id:mascotaVer});
  document.body.classList.toggle("con-ficha", esFicha);
  document.body.classList.toggle("viendo-ficha", parte.id === "ver-ficha");   // solo lectura: la barra de apartados sigue ahí
  PESTANAS.forEach((p) => (document.getElementById("apartado-" + p).hidden = true));
  formMascota.hidden = true;
  document.getElementById("ver-ficha").hidden = true;
  parte.hidden = false;
  actualizarContadorAlertas();
}
function enfocarFicha(titulo) {
  if (!titulo) return;
  if (titulo.tagName !== "SUMMARY") titulo.tabIndex = -1;
  titulo.focus({ preventScroll: true });
  // La cabecera es fija al desplazar: dejamos margen y evitamos dos animaciones enfrentadas.
  if (titulo.tagName === "SUMMARY") titulo.closest("details").scrollIntoView({ block: "start", behavior: "instant" });
  else window.scrollTo({ top: 0, behavior: "instant" });
}
function mostrarTodo() {
  const retorno = retornoFicha;
  if (rutaCuenta?.ficha && rutaCuenta.posicion > 0) {
    if (cierreFichaPendiente) return;
    cierreFichaPendiente = true;
    if (rutaCuenta.ficha.tipo === "editar" && rutaCuenta.ficha.id === null) {
      // Un alta ya cerrada no debe reaparecer como otro formulario nuevo al avanzar.
      history.replaceState({apCuenta:{...rutaCuenta,ficha:null}},"",direccionCuenta(pestanaActual));
    }
    history.back();
    return;
  }
  elegirPestana(pestanaActual, { subir: false, historial: "reemplazar" });
  if (retorno) {
    window.scrollTo({ top: retorno.top, behavior: "instant" });
    if (retorno.foco?.isConnected && retorno.foco.getClientRects().length) retorno.foco.focus({ preventScroll: true });
  }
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
// Los campos siguen formando una sola ficha; si falla la validación HTML, abrir su apartado.
formMascota.addEventListener("invalid", (e) => {
  for (let d = e.target.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
}, true);
formMascota.addEventListener("submit", async (e) => {
  e.preventDefault();
  const boton = formMascota.querySelector("button[type=submit]");
  if (boton.disabled) return;
  const controles = [...formMascota.querySelectorAll("input,textarea,select,button"), document.getElementById("boton-cancelar")];
  const estados = new Map(controles.filter(Boolean).map(el => [el,el.disabled]));
  estados.forEach((_,el) => el.disabled = true);
  boton.disabled = true;
  formMascota.setAttribute("aria-busy", "true");
  boton.textContent = "Guardando…";
  try {
    await guardarFicha();
  } catch {
    mostrarAviso(aviso, "No hemos podido confirmar todos los cambios de la ficha. Reintenta o recarga para comprobarlos.", "error");
  } finally {
    estados.forEach((estado,el) => el.disabled = estado);
    boton.disabled = false;
    formMascota.removeAttribute("aria-busy");
    boton.textContent = "Guardar ficha";
  }
});

// Se distingue el valor presentado (incluye valores por defecto) del original del servidor.
function serializarFotoFicha(foto) {
  return foto.perfil
    ? { ruta: foto.ruta || null, perfil: true, tipo: "mascota", descripcion: "", visibilidad: "todos" }
    : { ruta: foto.ruta || null, perfil: false, tipo: foto.tipo, descripcion: (foto.descripcion || "").trim(), visibilidad: foto.visibilidad };
}
function datosFichaFormulario() {
  const ficha = {};
  CAMPOS_TEXTO.forEach(campo => ficha[campo] = formMascota[campo].value.trim() || null);
  ficha.visibilidad = {};
  formMascota.querySelectorAll("button.quien[data-campo]").forEach(b => ficha.visibilidad[b.dataset.campo] = b.dataset.valor);
  ficha.campos_extra = leerExtras();
  ficha.fotos = [...fotosFicha.filter(f => f.perfil), ...fotosFicha.filter(f => !f.perfil)].map(serializarFotoFicha);
  return ficha;
}
function valorCanonicoFicha(v) {
  if (Array.isArray(v)) return v.map(valorCanonicoFicha);
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map(k => [k, valorCanonicoFicha(v[k])]));
  return v ?? null;
}
function mismoValorFicha(a,b) {
  return JSON.stringify(valorCanonicoFicha(a)) === JSON.stringify(valorCanonicoFicha(b));
}
function cambiosDeFicha(ficha, formulario, servidor) {
  const cambios = {}, base = {};
  for (const campo of Object.keys(ficha)) {
    if (!mismoValorFicha(ficha[campo],formulario[campo])) {
      cambios[campo] = ficha[campo];
      base[campo] = servidor[campo] ?? null;
    }
  }
  return { cambios, base };
}
function confirmarConflictosFicha(conflictos) {
  const dialogo = document.getElementById("ventana-conflicto-ficha");
  const lista = document.getElementById("conflicto-ficha-lista");
  lista.replaceChildren();
  const nombres = {nombre:"Nombre", especie:"Especie", sexo:"Sexo", raza:"Raza", fecha_nacimiento:"Nacimiento", senas:"Señas", alergias:"Alergias", veterinario_nombre:"Veterinario", veterinario_telefono:"Teléfono del veterinario", dieta:"Comida", cuidados:"Cuidados", medicacion:"Medicación", telefono_en_placa:"Teléfono en la placa", microchip:"Microchip", visibilidad:"Privacidad", campos_extra:"Otros datos", fotos:"Fotos", placa:"Placa"};
  // Las listas de fotos y permisos requieren inspección de la ficha actualizada. No se
  // permite sustituirlas a ciegas: cancelar conserva los valores del formulario.
  const complejo = conflictos.some(c => ["fotos","visibilidad","campos_extra"].includes(c.campo));
  for (const c of conflictos) {
    const grupo = document.createElement("section"); grupo.className = "conflicto-ficha-campo";
    const titulo = document.createElement("h3"); titulo.textContent = nombres[c.campo] || c.campo;
    grupo.append(titulo);
    if (!["fotos","visibilidad","campos_extra"].includes(c.campo)) {
      for (const [etiqueta,valor] of [["Guardado por otra persona",c.actual],["Tu cambio",c.propuesto]]) {
        const p = document.createElement("p"); const strong = document.createElement("strong");
        strong.textContent = etiqueta; const dato = document.createElement("span");
        dato.textContent = valor ?? "Sin indicar"; p.append(strong,dato); grupo.append(p);
      }
    }
    lista.append(grupo);
  }
  document.getElementById("conflicto-ficha-explicacion").textContent = complejo
    ? "Otra persona cambió estos datos. Puedes conservar los datos guardados y guardar tus otros cambios, o volver a la ficha sin guardar."
    : "Otra persona ha cambiado los mismos datos. Revisa las dos versiones antes de decidir.";
  document.getElementById("conflicto-ficha-usar").hidden = complejo;
  dialogo.returnValue = "";
  return new Promise(resolve => {
    dialogo.addEventListener("close",()=>resolve(dialogo.returnValue === "conservar" ? "conservar" : dialogo.returnValue === "usar" && !complejo ? "usar" : null),{once:true});
    dialogo.showModal();
  });
}

async function sesionValidaParaFicha() {
  if (cuentaBloqueada) return false;
  const sesion = await sesionActiva(usuarioId);
  return !!sesion && !cuentaBloqueada;
}
async function guardarFicha() {
  if (!(await sesionValidaParaFicha())) return sesionCerrada();
  const fecha = formMascota.fecha_nacimiento;
  if (fecha?.value && fecha.max && fecha.value > fecha.max) return mostrarAviso(aviso,"La fecha de nacimiento no puede ser futura.","error");
  const ficha = datosFichaFormulario();

  // Una mascota nueva necesita su id ya, para guardar sus fotos en su carpeta
  const id = editandoId || (idBorradorFicha ||= crypto.randomUUID());

  // Subimos las fotos nuevas
  ficha.fotos = [];
  // La de perfil (si hay) va la primera
  const ordenadas = [...fotosFicha.filter((f) => f.perfil), ...fotosFicha.filter((f) => !f.perfil)];
  for (const foto of ordenadas) {
    let ruta = foto.ruta;
    if (!ruta) {
      if (!(await sesionValidaParaFicha())) return sesionCerrada();
      ruta = usuarioId + "/" + id + "/" + crypto.randomUUID() + ".jpg";
      const { error } = await bd.storage.from(CARPETA_FOTOS).upload(ruta, foto.archivo, { contentType: "image/jpeg" });
      if (error) return mostrarAviso(aviso, "No se ha podido subir una foto: " + traducirError(error), "error");
      foto.ruta = ruta; // si luego falla otra cosa, no la volvemos a subir
    }
    ficha.fotos.push(serializarFotoFicha(foto));
  }

  // El UUID es específico de esta edición. Si se perdió la respuesta al crear,
  // comprobar si esa ficha exacta ya existe antes de volver a escribir.
  if (!editandoId) {
    const { data: existente, error: consultaError } = await bd.from("mascotas").select("*").eq("id",id).maybeSingle();
    if (consultaError) throw consultaError;
    if (existente) {
      if (existente.propietario_id !== usuarioId || !intentoAltaFicha) throw Error();
      // La respuesta del alta pudo perderse. Usar lo que se intentó guardar como
      // base, no los datos de otra edición que ya hayan llegado al servidor.
      baseFichaServidor = intentoAltaFicha;
      baseFichaFormulario = intentoAltaFicha;
      editandoId = id;
    }
  }
  if (!(await sesionValidaParaFicha())) return sesionCerrada();
  let guardada;
  if (editandoId) {
    if (!baseFichaFormulario || !baseFichaServidor) throw Error();
    const {cambios,base} = cambiosDeFicha(ficha,baseFichaFormulario,baseFichaServidor);
    let resultado;
    const conservados = new Set();
    while (true) {
      if (!(await sesionValidaParaFicha())) return sesionCerrada();
      const {data,error} = await bd.rpc("guardar_cambios_mascota_v2",{p_id:id,p_base:base,p_cambios:cambios});
      if (error || !data) throw error || Error();
      resultado = data;
      if (resultado.ok) break;
      const decision = resultado.conflictos?.length && await confirmarConflictosFicha(resultado.conflictos);
      if (!decision) return mostrarAviso(aviso,"No se ha guardado la ficha. Tus cambios siguen aquí.","error");
      // Solo después de consentimiento explícito; cualquier cambio posterior
      // vuelve a generar conflicto en el servidor.
      for (const c of resultado.conflictos) {
        if (decision === "conservar") {
          delete cambios[c.campo]; delete base[c.campo]; conservados.add(c.campo);
          if (c.campo === "fotos") fotosABorrar = [];
        } else base[c.campo] = c.actual;
      }
    }
    guardada = resultado.ficha;
    for (const campo of [...Object.keys(cambios),...conservados]) {
      baseFichaServidor[campo] = guardada[campo];
      baseFichaFormulario[campo] = ficha[campo];
    }
  } else {
    intentoAltaFicha = JSON.parse(JSON.stringify(ficha));
    const {data,error} = await bd.from("mascotas").insert({...ficha,id}).select("*").single();
    if (error || !data) return mostrarAviso(aviso,"No hemos podido confirmar el guardado de la ficha. Reintenta para comprobarlo.","error");
    guardada = data;
    baseFichaServidor = JSON.parse(JSON.stringify(data));
    baseFichaFormulario = JSON.parse(JSON.stringify(ficha));
  }
  if (guardada?.id !== id) throw Error();
  editandoId = id; // si falla un paso posterior, no se crea otra ficha
  // Solo limpiar los objetos de fotos después de confirmar el guardado de su lista.
  let limpiezaPendiente = false;
  fotosABorrar = fotosABorrar.filter(r => !(guardada.fotos || []).some(f => f.ruta === r));
  if (fotosABorrar.length) {
    if (!(await sesionValidaParaFicha())) return sesionCerrada();
    try {
      const {error} = await bd.storage.from(CARPETA_FOTOS).remove(fotosABorrar);
      if (error) throw error;
      fotosABorrar = [];
    } catch { limpiezaPendiente = true; }
  }

  // La ficha y las asignaciones no constituyen una única transacción.
  if (!(await sesionValidaParaFicha())) return sesionCerrada();
  const {sinMascotas:sinQuitar, fallos, solicitados = []} = await guardarConfianzaFicha(id);
  if (fallos.length || limpiezaPendiente) {
    mostrarAviso(aviso, "La ficha se ha guardado, pero quedan cambios pendientes en contactos o fotos. Reintenta antes de salir.", "error");
    return;
  }
  // «Cómo recogerla» va en su propia tabla (js/carta.js, SQL 84)
  try { await guardarRecogida(id); }
  catch (error) { return mostrarAviso(aviso, "La ficha se ha guardado, pero no cómo recogerla. " + traducirError(error), "error"); }
  if (cuentaBloqueada) return;
  cerrarFicha();
  mostrarAviso(aviso, "Ficha de " + ficha.nombre + " guardada" + (sinQuitar.length
    ? ". " + listaNombres(sinQuitar) + " sigue cuidando de " + ficha.nombre +
      " porque es la única mascota que cuida: si ya no quieres que sea tu contacto de confianza, pulsa «Eliminar contacto» en su tarjeta."
    : solicitados.length ? ". Falta que acepte: " + listaNombres(solicitados) + "." : ""));
  await cargarMascotas();
  cargarPersonas();
}

// ---------- 8. BORRAR UNA MASCOTA ----------
let bajaMascotaPendiente = null, borrandoMascota = false;
function confirmarBajaMascota(m) {
  const ventana = document.getElementById("ventana-borrar-mascota");
  document.getElementById("borrar-mascota-explicacion").textContent = "Se eliminará la ficha de " + m.nombre +
    " y sus fotos, también para las personas que la comparten o tienen acceso a sus cuidados. Si hay una emergencia abierta, dejará de buscarse ayuda para esta mascota. No se puede deshacer.";
  ventana.querySelector('[name=accion_placas][value=liberar]').checked = true;
  return new Promise(resolver => {
    ventana.returnValue = "";
    ventana.addEventListener("close", () => resolver(ventana.returnValue === "eliminar"
      ? ventana.querySelector('[name=accion_placas]:checked').value : null), {once:true});
    ventana.showModal();
  });
}
// La ficha se cierra (vuelve atrás en el historial) y su tarjeta se pliega en la lista
async function plegarMascota(id) {
  for (let i = 0; i < 20 && !formMascota.hidden; i++) await new Promise((listo) => setTimeout(listo, 50));
  const tarjeta = [...document.querySelectorAll("[data-abrir-mascota]")].find((b) => b.dataset.abrirMascota === id)?.closest(".mascota");
  if (!tarjeta) return;
  const caja = tarjeta.getBoundingClientRect();
  if (caja.top < 80 || caja.bottom > innerHeight - 90) tarjeta.scrollIntoView({ block: "center", behavior: "instant" });
  await plegarAlBorrar(tarjeta);   // js/conexion.js
}
document.getElementById("boton-borrar-mascota").addEventListener("click", async e => {
  const m = mascotas.find(x => x.id === editandoId);
  if (!m || m.propietario_id !== usuarioId || borrandoMascota) return;
  const boton = e.currentTarget;
  borrandoMascota = boton.disabled = true;
  try {
    const accion = bajaMascotaPendiente?.id === m.id ? bajaMascotaPendiente.accion : await confirmarBajaMascota(m);
    if (!accion) return;
    bajaMascotaPendiente = {id:m.id,accion};
    const {data,error} = await bd.rpc("borrar_mascota_con_placas_v2",{p_mascota:m.id,p_accion:accion});
    if (error || data !== m.id) throw error || Error();
    bajaMascotaPendiente = null;
    let fotosPendientes = false;
    try {
      if (m.fotos?.length) {
        const {error} = await bd.storage.from(CARPETA_FOTOS).remove(m.fotos.map(f => f.ruta));
        if (error) throw error;
      }
    } catch { fotosPendientes = true; }
    cerrarFicha();
    mostrarAviso(aviso,fotosPendientes ? "Ficha eliminada. No hemos podido confirmar la eliminación de sus fotos." : "Ficha eliminada.",fotosPendientes ? "error" : undefined);
    await plegarMascota(m.id);
    await cargarMascotas();
    cargarPersonas();
  } catch {
    mostrarAviso(aviso,"No hemos podido confirmar la eliminación. Reintenta antes de cerrar la ficha.","error");
  } finally { borrandoMascota = boton.disabled = false; }
});

// ---------- PDF para imprimir (las funciones están en js/pdfs.js) ----------
// «Aún no tienes teléfono guardado» (en la ficha): se guarda en «Tus datos» sin salir de la ficha
document.getElementById("guardar-telefono-rapido").addEventListener("click", async (e) => {
  const boton = e.currentTarget;   // después de un «await», e.currentTarget ya está vacío
  const campo = document.getElementById("telefono-rapido");
  const telefono = campo.value.trim();
  if (!telefonoParaWhatsApp(telefono)) {   // js/conexion.js
    campo.focus();
    return mostrarAviso(aviso, "Escribe un teléfono completo, por ejemplo 600 123 456.", "error");
  }
  boton.disabled = true;
  let error;
  try { ({ error } = await bd.from("propietarios").update({ telefono }).eq("id", usuarioId)); }
  catch (fallo) { error = fallo; }
  boton.disabled = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  formPerfil.telefono.value = telefono;
  cambiosGuardados(formPerfil);
  campo.value = "";
  pintarVistaPrevia();
  mostrarAviso(aviso, "Teléfono guardado. Ya sale en la placa cuando toca.");
});

const viveEn = (casa, m) => casa.mascotas === null || casa.mascotas.includes(m.id);
const enElCartel = m => viveEn(casaActual, m);
const enAlgunCartel = m => casas.some(casa => viveEn(casa, m));
// Se guarda en la cuenta: el QR enseña los cuidados de estas mismas mascotas (ver_cartel, SQL 71).
async function guardarMascotasCartel(ids) {
  const casa = casaActual, columna = casa.id ? "mascotas" : "cartel_mascotas";
  const { data, error } = await bd.from(casa.id ? "casas_v2" : "propietarios").update({ [columna]: ids }).eq("id", casa.id || usuarioId).select(columna).maybeSingle();
  if (error || !Array.isArray(data?.[columna])) throw error || Error();
  casa.mascotas = data[columna];
}
async function cambiarMascotasCartel(casilla) {
  if (guardandoCartel) return;
  const ids = [...document.querySelectorAll("#mascotas-cartel-lista input:checked")].map(e => e.value);
  if (!ids.length) {
    casilla.checked = true;
    estadoMascotasCartel.textContent = "El cartel necesita al menos una mascota.";
    return;
  }
  guardandoCartel = true;
  campoCartelQr.disabled = campoMascotasCartel.disabled = botonCartelPdf.disabled = true;
  estadoMascotasCartel.textContent = "Guardando…";
  try {
    await guardarMascotasCartel(ids);
    estadoMascotasCartel.textContent = cartelQr === "cuidados"
      ? "Guardado. El QR ya muestra solo estas mascotas. Vuelve a imprimir el cartel para actualizar el dibujo."
      : "Guardado. Vuelve a imprimir el cartel para actualizar el dibujo.";
  } catch {
    estadoMascotasCartel.textContent = "No hemos podido guardar la selección. Inténtalo de nuevo.";
  } finally {
    guardandoCartel = false;
    campoCartelQr.disabled = campoMascotasCartel.disabled = false;
    botonCartelPdf.disabled = !estadoCartelConfirmado;
    pintarMascotasCartel();
    [...document.querySelectorAll("#mascotas-cartel-lista input")].find(e => e.value === casilla.value)?.focus({ preventScroll: true });
    if (typeof actualizarVistaCartel === "function") actualizarVistaCartel();
  }
}

function pintarMascotasCartel() {
  const contenedor = document.getElementById("mascotas-cartel-lista");
  contenedor.replaceChildren();
  mascotas.forEach(m => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox"; input.value = m.id;
    input.checked = enElCartel(m);
    input.disabled = !planDatos.perfil || guardandoCartel;
    input.addEventListener("change", () => cambiarMascotasCartel(input));
    const texto = document.createElement("span");
    texto.textContent = emojiDeEspecie(m.especie) + " " + m.nombre;
    label.append(input, texto); contenedor.append(label);
  });
  pintarResumenCartel();
}
// Las tres líneas del cartel y su resumen en el título: lo elegido, sin abrir nada
const RESUMEN_CARTEL_QR = { avisar: "Solo avisar, sin mostrar cuidados", cuidados: "Avisar y ver cuidados públicos", ninguno: "Sin QR" };
function pintarResumenCartel() {
  const poner = (id, texto) => { document.getElementById(id).textContent = texto; };
  const nombres = mascotas.filter(enElCartel).map(m => m.nombre).join(" · ") || "Ninguna";
  const tamano = document.querySelector('input[name="cartel_tamano"]:checked')?.value || "A6";
  poner("cartel-resumen-mascotas", nombres);
  if (typeof ponerMascotasDeCasa === "function") ponerMascotasDeCasa();   // js/casas.js
  poner("cartel-resumen-qr", RESUMEN_CARTEL_QR[cartelQr] || RESUMEN_CARTEL_QR.avisar);
  poner("cartel-resumen-tamano", tamano === "A5" ? "A5, para verlo desde más lejos" : "A6, para la puerta");
  poner("kit-cartel-estado", casas.length > 1 ? casas.length + " casas: " + casas.map(c => c.nombre).join(" · ") : planDatos.perfil && mascotas.length ? nombres : "Para que sepan que hay mascotas dentro");
  document.getElementById("vista-cartel").hidden = cartelQr !== "cuidados";
}
document.getElementById("opciones-cartel-tamano").addEventListener("change", pintarResumenCartel);
const campoCartelQr = document.getElementById("opciones-cartel-qr");
const estadoMascotasCartel = document.getElementById("estado-mascotas-cartel");
const campoMascotasCartel = document.getElementById("mascotas-cartel");
const botonCartelPdf = document.getElementById("boton-pdf-puerta");
const estadoCartelQr = document.getElementById("estado-cartel-qr");
let guardandoCartel = false;
let estadoCartelConfirmado = true;
botonCartelPdf.addEventListener("click", async () => {
  if (guardandoCartel || !estadoCartelConfirmado) return;
  const ids = new Set([...document.querySelectorAll("#mascotas-cartel-lista input:checked")].map(e => e.value));
  const incluidas = mascotas.filter(m => ids.has(m.id));
  if (!incluidas.length) {
    estadoCartelQr.textContent = "Selecciona al menos una mascota para imprimir el cartel.";
    return;
  }
  if (!(await esLaMismaCasa())) return;   // js/casas.js
  return descargarKit(botonCartelPdf, async () => {
    // Lo impreso y lo que enseña el QR salen siempre de la misma selección
    await guardarMascotasCartel(incluidas.map(m => m.id));
    if (cartelQr !== "ninguno" && !casaActual.codigo) throw Error("Falta código del cartel");
    await pdfCartelPuerta(incluidas, cartelQr === "ninguno" ? null : DOMINIO + "/c/" + casaActual.codigo,
      document.querySelector('input[name="cartel_tamano"]:checked').value, casas.length > 1 ? casaActual.nombre : null);
    cartelDescargado();   // js/casas.js
  });
});
// No se puede descargar una versión intermedia mientras cambia la configuración.
campoCartelQr.querySelectorAll("input").forEach(input => {
  input.addEventListener("change", async () => {
    if (guardandoCartel) return;
    const antes = cartelQr, siguiente = input.value;
    if (siguiente === antes) return;
    if (!planDatos.perfil || !estadoCartelConfirmado || cuentaBloqueada) {
      campoCartelQr.querySelector('input[value="' + antes + '"]').checked = true;
      return;
    }
    guardandoCartel = true; campoCartelQr.disabled = campoMascotasCartel.disabled = botonCartelPdf.disabled = true;
    estadoCartelQr.textContent = "Guardando…";
    try {
      if (siguiente === "cuidados") {
        estadoCartelQr.textContent = "Comprobando los datos públicos…";
        if (!(await confirmarCuidadosCartel())) {
          campoCartelQr.querySelector('input[value="' + antes + '"]').checked = true;
          estadoCartelQr.textContent = "No se ha cambiado lo que muestra el cartel.";
          return;
        }
      }
      estadoCartelQr.textContent = "Guardando…";
      if (cuentaBloqueada || !(await sesionActiva(usuarioId))) return sesionCerrada();
      // Al enseñar cuidados queda fijada la selección: una mascota nueva no sale hasta marcarla
      const cambios = { cartel_qr: siguiente };
      if (siguiente === "cuidados") cambios.cartel_mascotas = mascotas.filter(m => viveEn(casas[0], m)).map(m => m.id);
      const { data: guardado, error } = await bd.from("propietarios").update(cambios).eq("id", usuarioId).eq("cartel_qr",antes).select("cartel_qr").maybeSingle();
      if (error || guardado?.cartel_qr !== siguiente) throw error || Error();
      cartelQr = siguiente;
      if (cambios.cartel_mascotas) casas[0].mascotas = cambios.cartel_mascotas;
      estadoCartelConfirmado = true;
      const reimprimir = (antes === "ninguno") !== (cartelQr === "ninguno");
      estadoCartelQr.textContent = reimprimir ? "Guardado. Descarga e imprime el cartel actualizado." : "Configuración guardada.";
      actualizarPlan();
    } catch {
      // Una respuesta perdida puede haber cambiado la configuración. Leerla antes de imprimir.
      try {
        const { data, error } = await bd.from("propietarios").select("cartel_qr, cartel_mascotas").eq("id", usuarioId).single();
        if (error || !data || !["ninguno","avisar","cuidados"].includes(data.cartel_qr)) throw Error();
        cartelQr = data.cartel_qr;
        casas[0].mascotas = Array.isArray(data.cartel_mascotas) ? data.cartel_mascotas : null;
        pintarMascotasCartel();
        estadoCartelConfirmado = true;
        estadoCartelQr.textContent = "Hemos comprobado la configuración guardada. Revisa la opción seleccionada antes de imprimir.";
        actualizarPlan();
      } catch {
        estadoCartelConfirmado = false;
        estadoCartelQr.textContent = "No podemos confirmar la configuración. Recarga la página antes de imprimir.";
      }
      campoCartelQr.querySelector('input[value="' + cartelQr + '"]').checked = true;
    } finally {
      guardandoCartel = false;
      campoCartelQr.disabled = campoMascotasCartel.disabled = false;
      botonCartelPdf.disabled = !estadoCartelConfirmado;
      pintarResumenCartel();
      if (typeof actualizarVistaCartel === "function") actualizarVistaCartel();
    }
  });
});
// Una única ruta de descarga para Mi kit y el asistente; solo marca preparación tras generar el PDF.
// La tarjeta y el llavero van en PDF distintos, pero comparten el QR.
async function descargarTarjetaEmergencia(forma = "tarjeta") {
  const boton = document.getElementById("boton-pdf-" + forma);
  if (boton.disabled) return false;
  if (!codigoTarjeta) {
    mostrarAviso(document.getElementById("aviso-kit"), "No hemos podido preparar tu tarjeta. Inténtalo de nuevo.", "error");
    mostrarAviso(aviso, "No hemos podido preparar tu tarjeta. Inténtalo de nuevo.", "error");
    return false;
  }
  boton.disabled = true;
  try {
    const codigoPreparado = codigoTarjeta;
    await pdfTarjetaOLlavero(forma, codigoPreparado, formPerfil.nombre.value.trim());
    marcarTarjetaPreparada(codigoPreparado);   // js/plan.js
    return true;
  } catch {
    mostrarAviso(document.getElementById("aviso-kit"), "No hemos podido preparar tu tarjeta. Inténtalo de nuevo.", "error");
    mostrarAviso(aviso, "No hemos podido preparar tu tarjeta. Inténtalo de nuevo.", "error");
    return false;
  } finally { boton.disabled = false; }
}
for (const forma of ["tarjeta", "llavero"]) document.getElementById("boton-pdf-" + forma).addEventListener("click", () => descargarTarjetaEmergencia(forma));

// Una sustitución invalida las copias descargables del mismo identificador.
let qrARotar = null, rotacionEnCurso = false;
const dialogoQr = document.getElementById("ventana-rotar-qr");
function abrirRotacionQr(tipo, mascota = null, imprimirPlaca = null) {
  if (rotacionEnCurso || dialogoQr.open) return;
  if (tipo === "placa" ? mascota?.propietario_id !== usuarioId : !planDatos.perfil || perfilCargando) return;
  const codigo = tipo === "placa" ? mascota.codigo_placa : tipo === "tarjeta" ? codigoTarjeta : casaActual.codigo;
  if (!codigo) return;
  const casa = tipo === "cartel" ? casaActual : null;
  qrARotar = {tipo, codigo, casa, id: mascota?.id || null,
    imprimir: tipo === "placa" ? imprimirPlaca : tipo === "tarjeta" ? () => descargarTarjetaEmergencia() : () => botonCartelPdf.click()};
  document.getElementById("rotar-qr-imprimir").textContent = "Descargar " + tipo + " (PDF)";
  document.getElementById("rotar-qr-imprimir-llavero").hidden = tipo !== "tarjeta";
  document.getElementById("rotar-qr-explicacion").textContent = tipo === "placa"
    ? "Dejarán de funcionar todas las placas impresas de " + mascota.nombre + ". Tendrás que imprimir otra. No se puede deshacer."
    : tipo === "tarjeta"
      ? "Dejarán de funcionar las tarjetas y llaveros impresos y la tarjeta del móvil. Tendrás que hacerlos de nuevo. No se puede deshacer."
      : (casas.length > 1 ? "Solo cambia el cartel de «" + casa.nombre + "». " : "") + "Dejarán de funcionar todos los carteles impresos de esta casa. Tendrás que imprimir otros. No se puede deshacer.";
  // Solo para quien tiene alguna pieza ya hecha y activada (lleva su propio QR, que no cambia)
  document.getElementById("rotar-qr-activadas").hidden = !productosFisicos.some(p => p.tipo === tipo && p.usuario_id === usuarioId
    && !p.revocado_en && !p.liberado_en && (tipo !== "placa" || p.mascota_id === mascota.id)
    && (!casa || casas.length < 2 || casaDelCartel(p.codigo) === casa));
  document.getElementById("rotar-qr-aviso").hidden = true;
  dialogoQr.showModal();
}
document.getElementById("rotar-tarjeta").addEventListener("click", () => abrirRotacionQr("tarjeta"));
document.getElementById("rotar-cartel").addEventListener("click", () => abrirRotacionQr("cartel"));
document.getElementById("rotar-qr-imprimir").addEventListener("click", () => {
  if (rotacionEnCurso || !qrARotar) return;
  const {imprimir} = qrARotar;
  dialogoQr.close(); imprimir?.();
});
document.getElementById("rotar-qr-imprimir-llavero").addEventListener("click", () => {
  if (!rotacionEnCurso && qrARotar) { dialogoQr.close(); descargarTarjetaEmergencia("llavero"); }
});
dialogoQr.addEventListener("cancel", e => { if (rotacionEnCurso) e.preventDefault(); });
dialogoQr.addEventListener("close", () => { qrARotar = null; });
document.getElementById("rotar-qr-confirmar").addEventListener("click", async () => {
  if (rotacionEnCurso || !qrARotar) return;
  const {tipo, codigo, casa, id} = qrARotar;
  const confirmar = document.getElementById("rotar-qr-confirmar");
  const cancelar = document.getElementById("rotar-qr-cancelar");
  const mensaje = document.getElementById("rotar-qr-aviso");
  rotacionEnCurso = confirmar.disabled = cancelar.disabled = true;
  try {
    const {data, error} = casa?.id
      ? await bd.rpc("rotar_qr_casa_v2", {p_casa:casa.id,p_anterior:codigo})
      : await bd.rpc("rotar_qr_digital_v2", {p_tipo:tipo,p_anterior:codigo,p_mascota:id});
    if (error || typeof data !== "string" || !/^[A-Z0-9]{8}$/.test(data) || data === codigo) throw Error();
    if (tipo === "tarjeta") codigoTarjeta = data;
    else if (casa) casa.codigo = data;
    else {
      ++turnoCargarMascotas;
      mascotas.forEach(m => { if (m.id === id) m.codigo_placa = data; });
      if (fichaAbierta?.id === id) fichaAbierta.codigo_placa = data;
    }
    pintarBotonesPlacas(); actualizarPlan();
    if (typeof actualizarVistaCartel === "function") actualizarVistaCartel();
    dialogoQr.close();
    mostrarAviso(document.getElementById("aviso-kit"), "QR anterior anulado. Prepara y comprueba las nuevas copias antes de utilizarlas.");
  } catch {
    mostrarAviso(mensaje,"No hemos podido confirmar el cambio. Reintenta o recarga antes de usar las copias anteriores.","error");
  } finally { rotacionEnCurso = confirmar.disabled = cancelar.disabled = false; }
});

// ---------- SESIÓN CADUCADA ----------
let cuentaBloqueada = false, recuperacionOcupada = false, revisionRecuperacion = 0;
let puntoRecuperacionCuenta = null;
const CLAVE_CIERRE_CUENTA = "alertapatas-cierre-cuenta-v2";

function hayBorradorCuenta() {
  return !formMascota.hidden || !document.getElementById("asistente").hidden || hayCambiosSinGuardar();
}
function ocultarCuentaPrivada() {
  const panel = document.getElementById("panel");
  panel.hidden = panel.inert = true;
  document.getElementById("boton-salir").hidden = true;
  const logo = document.querySelector("header .logo");
  if (logo) logo.inert = true;
  // Los diálogos modales se muestran en la capa superior incluso sobre
  // contenido oculto. Cerrar todos sin confirmar ninguna operación.
  document.querySelectorAll("dialog[open]").forEach(d => { d.returnValue = ""; d.close(); });
}
function abandonarCuentaPrivada(destino = "entrar.html") {
  ++revisionRecuperacion;
  cuentaBloqueada = true;
  ocultarCuentaPrivada();
  document.getElementById("estado-cuenta").hidden = true;
  document.getElementById("recuperar-contrasena").value = "";
  // Cierre deliberado o cambio de identidad: no ofrecer rescatar el borrador.
  formulariosConCambios.clear();
  saliendoSinGuardar = true;
  location.replace(destino);
}
function sesionCerrada() {
  if (!usuarioId || salidaEnCurso || cuentaBloqueada) return;
  cuentaBloqueada = true;
  ++revisionRecuperacion;
  puntoRecuperacionCuenta = {top:window.scrollY, foco:document.activeElement};
  ocultarCuentaPrivada();
  document.getElementById("estado-cuenta").hidden = false;
  document.getElementById("estado-cuenta-reintentar").hidden = true;
  document.getElementById("estado-cuenta-titulo").textContent = "Vuelve a entrar";
  document.getElementById("estado-cuenta-texto").textContent = correoSesionCuenta
    ? "Tu sesión ya no está disponible. Si estabas editando, tus cambios siguen en esta pestaña. Confirma tu acceso para continuar."
    : "Tu sesión ya no está disponible. Comprueba si puedes recuperarla en esta pestaña. Si la cuenta era provisional y ha caducado, puede que no sea posible recuperar los cambios.";
  document.getElementById("recuperar-sesion").hidden = false;
  document.getElementById("form-recuperar-sesion").hidden = !correoSesionCuenta;
  document.getElementById("recuperar-otra-pestana").hidden = !correoSesionCuenta;
  document.getElementById("recuperar-contrasena").value = "";
  document.getElementById("recuperar-estado").textContent = "";
  const titulo = document.getElementById("estado-cuenta-titulo");
  titulo.tabIndex = -1;
  titulo.focus({preventScroll:true});
  window.scrollTo({top:0,behavior:"instant"});
}
async function recuperarSesionCuenta(contrasena = null) {
  if (!cuentaBloqueada || recuperacionOcupada || salidaEnCurso) return false;
  if (document.querySelector("#panel [aria-busy='true']") || perfilGuardando || (typeof asistenteOcupado !== "undefined" && asistenteOcupado) || (typeof guardandoComunidad !== "undefined" && guardandoComunidad)) {
    document.getElementById("recuperar-estado").textContent = "Espera a que termine el intento anterior antes de recuperar tu sesión.";
    return false;
  }
  recuperacionOcupada = true;
  const revision = revisionRecuperacion;
  const control = document.getElementById("recuperar-sesion");
  const campo = document.getElementById("recuperar-contrasena");
  const estado = document.getElementById("recuperar-estado");
  const botones = [...control.querySelectorAll("button,input")];
  botones.forEach(b => b.disabled = true);
  estado.textContent = "Comprobando tu acceso…";
  try {
    let sesion;
    if (contrasena !== null) {
      if (!correoSesionCuenta) return false;
      const {data,error} = await bd.auth.signInWithPassword({email:correoSesionCuenta,password:contrasena});
      if (error) throw error;
      sesion = data?.session;
    } else {
      sesion = await sesionActiva(usuarioId);
      // Si ha entrado otra persona en otra pestaña, no asociar datos antiguos.
      if (!sesion) {
        const {data} = await bd.auth.getSession();
        if (data?.session?.user?.id && data.session.user.id !== usuarioId) {
          abandonarCuentaPrivada();
          return false;
        }
      }
    }
    if (revision !== revisionRecuperacion || !cuentaBloqueada) return false;
    if (!sesion || sesion.user?.id !== usuarioId) {
      if (sesion?.user?.id) abandonarCuentaPrivada();
      else estado.textContent = "No hemos podido recuperar tu sesión. Vuelve a entrar y comprueba tu acceso.";
      return false;
    }
    // El servidor valida el token; no basta con la sesión guardada en el navegador.
    const {data,error} = await bd.auth.getUser();
    if (revision !== revisionRecuperacion || !cuentaBloqueada) return false;
    if (error || !data?.user) throw error || Error();
    if (data.user.id !== usuarioId) { abandonarCuentaPrivada(); return false; }
    cuentaBloqueada = false;
    control.hidden = true;
    document.getElementById("estado-cuenta").hidden = true;
    const panel = document.getElementById("panel");
    panel.hidden = panel.inert = false;
    document.getElementById("boton-salir").hidden = false;
    const logo = document.querySelector("header .logo");
    if (logo) logo.inert = false;
    if (puntoRecuperacionCuenta) {
      window.scrollTo({top:puntoRecuperacionCuenta.top,behavior:"instant"});
      const foco = puntoRecuperacionCuenta.foco;
      if (foco?.isConnected && foco.getClientRects().length && !foco.matches("input,textarea,select")) foco.focus({preventScroll:true});
      puntoRecuperacionCuenta = null;
    }
    mostrarAviso(aviso,"Ya puedes continuar. Revisa tus cambios y pulsa Guardar cuando quieras.");
    // No autoguardar ni recargar el formulario: conserva fotos, valores y bases de edición.
    return true;
  } catch (error) {
    if (revision === revisionRecuperacion) estado.textContent = "No hemos podido confirmar tu acceso. Comprueba tu conexión o vuelve a entrar.";
    return false;
  } finally {
    campo.value = "";
    botones.forEach(b => b.disabled = false);
    recuperacionOcupada = false;
  }
}
function comunicarCierreCuenta() {
  // Notificación sin datos personales. No almacenar el borrador ni el token.
  try {
    localStorage.setItem(CLAVE_CIERRE_CUENTA,crypto.randomUUID());
    localStorage.removeItem(CLAVE_CIERRE_CUENTA);
  } catch { /* el evento de autenticación sigue ocultando el panel */ }
}
document.getElementById("form-recuperar-sesion").addEventListener("submit", e => {
  e.preventDefault();
  recuperarSesionCuenta(document.getElementById("recuperar-contrasena").value);
});
document.getElementById("recuperar-comprobar").addEventListener("click", () => recuperarSesionCuenta());
document.getElementById("recuperar-descartar").addEventListener("click", () => {
  if (confirm("¿Descartar los cambios que no hayas guardado?")) abandonarCuentaPrivada();
});
window.addEventListener("storage", e => {
  if (e.key === CLAVE_CIERRE_CUENTA && e.newValue && usuarioId && !salidaEnCurso) abandonarCuentaPrivada();
});
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !usuarioId || cuentaBloqueada || salidaEnCurso) return;
  if (!(await sesionActiva(usuarioId))) sesionCerrada();
});

// ---------- 9. CERRAR SESIÓN ----------
let salidaEnCurso = false;
async function cerrarSesion(dispositivo = "local") {
  if (salidaEnCurso) return;
  if (dispositivo === "global" && !confirm("¿Cerrar la sesión en todos tus dispositivos? Dejarán de recibir notificaciones hasta que vuelvas a activarlas.")) return;
  salidaEnCurso = true;
  const salir = document.getElementById("boton-salir");
  const todos = document.getElementById("boton-salir-todos");
  salir.disabled = todos.disabled = true;
  try {
    let sub = null;
    if ("serviceWorker" in navigator && "PushManager" in window) sub = await suscripcionDeEsteDispositivo();
    if (dispositivo === "global" || sub) {
      let consulta = bd.from("suscripciones_push").delete().eq("usuario_id",usuarioId);
      if (dispositivo !== "global") consulta = consulta.eq("endpoint",sub.endpoint);
      const {error} = await consulta;
      if (error) throw error;
      if (sub) await sub.unsubscribe();
    }
    const {error} = await bd.auth.signOut({scope:dispositivo});
    if (error) throw error;
    comunicarCierreCuenta();
    abandonarCuentaPrivada("/");
  } catch {
    mostrarAviso(aviso,"No hemos podido cerrar la sesión. Comprueba tu conexión e inténtalo de nuevo.","error");
    prepararInterruptorNotificaciones();
  } finally {
    salidaEnCurso = false;
    salir.disabled = todos.disabled = false;
  }
}
document.getElementById("boton-salir").addEventListener("click", () => cerrarSesion());
document.getElementById("boton-salir-todos").addEventListener("click", () => cerrarSesion("global"));
// Una sesión compartida entre pestañas debe desaparecer de todas al cerrarse.
bd.auth.onAuthStateChange((evento,sesion) => {
  if (!usuarioId) return;
  if (sesion?.user?.id && sesion.user.id !== usuarioId) {
    abandonarCuentaPrivada();
    return;
  }
  if (evento !== "SIGNED_OUT") return;
  if (salidaEnCurso) { ocultarCuentaPrivada(); return; }
  if (cuentaBloqueada) return;
  if (hayBorradorCuenta()) sesionCerrada();
  else abandonarCuentaPrivada();
});

// ---------- 10. BORRAR LA CUENTA ----------
let bajaCuentaEnCurso = false;
function confirmarBajaCuenta() {
  const d = document.getElementById("ventana-borrar-cuenta");
  const campo = document.getElementById("confirmar-baja-cuenta");
  const boton = document.getElementById("confirmar-baja-cuenta-boton");
  const valida = () => ["ELIMINAR","DELETE"].includes(campo.value.trim().toUpperCase());
  campo.value = "";
  boton.disabled = true;
  d.returnValue = "";
  const revisar = () => { boton.disabled = !valida(); };
  campo.addEventListener("input",revisar);
  return new Promise(resolver => {
    d.addEventListener("close",() => {
      campo.removeEventListener("input",revisar);
      resolver(d.returnValue === "eliminar" && valida());
    },{once:true});
    d.showModal();
  });
}
const RECIBO_BAJA = "alertapatas-recibo-baja";
let reciboBajaMemoria = null;
function leerReciboBaja() {
  try { return JSON.parse(sessionStorage.getItem(RECIBO_BAJA) || "null") || reciboBajaMemoria; }
  catch { return reciboBajaMemoria; }
}
function guardarReciboBaja(recibo) {
  reciboBajaMemoria = recibo;
  try { if (recibo) sessionStorage.setItem(RECIBO_BAJA,JSON.stringify(recibo)); else sessionStorage.removeItem(RECIBO_BAJA); } catch { /* conservar para reintento en esta página */ }
}
async function consultarReciboBaja(recibo) {
  // El recibo solo confirma una baja completada; no permite acceder ni borrar.
  const r = await fetch(AP_CONFIG.url + "/functions/v1/eliminar-cuenta",{
    method:"POST",headers:{"Content-Type":"application/json",apikey:AP_CONFIG.clave},
    body:JSON.stringify({accion:"estado",recibo})
  });
  return r.ok && (await r.json()).estado === "completada";
}
async function bajaCuentaConfirmada() {
  guardarReciboBaja(null);
  salidaEnCurso = true;
  document.getElementById("panel").hidden = true;
  document.getElementById("estado-cuenta").hidden = true;
  try { await bd.auth.signOut({scope:"local"}); } catch { /* la baja ya se confirmó */ }
  comunicarCierreCuenta();
  alert("Tu cuenta se ha eliminado.");
  location.replace("/");
}
async function comprobarBajaPendiente() {
  const pendiente = leerReciboBaja();
  if (!pendiente?.recibo) return false;
  try {
    // Si hay otra cuenta iniciada en la misma pestaña, no cerrar su sesión.
    const {data} = await bd.auth.getSession();
    if (data?.session?.user?.id && data.session.user.id !== pendiente.usuario) return false;
    if (await consultarReciboBaja(pendiente.recibo)) { await bajaCuentaConfirmada(); return true; }
  } catch { /* no afirmar que se eliminó sin confirmación */ }
  return false;
}
document.getElementById("boton-borrar-cuenta").addEventListener("click", async e => {
  if (bajaCuentaEnCurso || salidaEnCurso) return;
  const boton = e.currentTarget;
  bajaCuentaEnCurso = boton.disabled = true;
  try {
    if (!await confirmarBajaCuenta()) return;
    if (await comprobarBajaPendiente()) return;
    const anterior = leerReciboBaja();
    const recibo = anterior?.usuario === usuarioId ? anterior.recibo : crypto.randomUUID();
    guardarReciboBaja({usuario:usuarioId,recibo});
    mostrarAviso(aviso,"Estamos preparando la baja y conservando las fotos compartidas.");
    for(let i=0;i<20;i++) {
      const {data,error} = await bd.functions.invoke("eliminar-cuenta",{body:{accion:"continuar",recibo}});
      if (error || !data) throw error || Error();
      if (data.estado === "completada") { await bajaCuentaConfirmada(); return; }
      if (data.estado !== "pendiente") break;
    }
    mostrarAviso(aviso,"La baja aún no está confirmada. Puedes volver a intentarlo sin perder las fotos.","error");
  } catch {
    // Puede haberse perdido la respuesta justo tras el borrado definitivo.
    if (!await comprobarBajaPendiente())
      mostrarAviso(aviso,"No hemos podido confirmar la eliminación de tu cuenta. Vuelve a intentarlo en unos minutos. Si sigue fallando, escríbenos a hola@alertapatas.es.","error");
  } finally {
    bajaCuentaEnCurso = boton.disabled = false;
    if (!salidaEnCurso) boton.focus({ preventScroll: true });   // al cancelar, el foco vuelve al botón
  }
});

// ---------- Instalar la app (las funciones están en js/app.js) ----------
function prepararBloqueApp() {
  const bloque = document.getElementById("bloque-app");
  // En iPhone, los pasos ya están en «Notificaciones», justo encima
  if (appYaInstalada() || (esIphone() && !avisoInstalar)) { bloque.hidden = true; return; }
  bloque.hidden = false;
  const puedeInstalar = !!avisoInstalar;
  document.getElementById("boton-instalar").hidden = !puedeInstalar;
  document.getElementById("instrucciones-otras").hidden = puedeInstalar;
}
document.addEventListener("app-instalable", prepararBloqueApp);
document.getElementById("boton-instalar").addEventListener("click", async () => {
  if (await instalarApp()) mostrarAviso(aviso, "Solicitud de instalación aceptada. Comprueba el icono en tu dispositivo");
  prepararBloqueApp();
});
prepararBloqueApp();

document.addEventListener("DOMContentLoaded", empezar, { once: true });
