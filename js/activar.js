/* Activar un producto físico. No se asigna hasta una confirmación explícita. */
const aviso = document.getElementById("aviso");
const entradaCodigo = new URLSearchParams(location.search).get("c") || "";
const codigo = /^[A-Za-z0-9]{1,16}$/.test(entradaCodigo) ? entradaCodigo.toUpperCase() : "";
const form = document.getElementById("form-activar");
const boton = document.getElementById("boton-activar");
const reintentar = document.getElementById("reintentar-activacion");
const NOMBRES = { placa: "tu placa", tarjeta: "tu tarjeta o llavero", cartel: "tu cartel de emergencia" };
const QUE_HACE = {
  placa: "Vincula la placa con una mascota de tu cuenta.",
  tarjeta: "Vincula este producto a tu tarjeta personal para emergencias y objetos perdidos.",
  cartel: "Vincula el cartel con la configuración de emergencia de tu hogar.",
};
const campoCasa = document.getElementById("elegir-casa-cartel");
let casaNueva = null;   // identificador de la casa que se añade aquí: repetir el envío no crea dos
let tipo = null, forma = null, usuario = null, correo = "", ocupado = false, conClave = true, enCaja = false;   // volver a poner una placa propia no la pide
const RESPUESTA_CLAVE = {
  no_valida: "No hemos podido activarlo con esa clave. Revísala. Si sigue fallando, escríbenos a hola@alertapatas.es.",
  espera: "Has hecho varios intentos. Espera una hora y vuelve a probar.",
  elige_mascota: "Elige la mascota que llevará esta placa.",
  completa: "Con esta clave ya se han activado todas las piezas de este tipo.",
  falta_clave: "Escribe la clave de activación que viene en la caja.",
};
// Quien ya usó la clave de su caja activa el resto sin repetirla (SQL 77).
async function pendientesDeCaja() {
  try { const { data, error } = await bd.rpc("pendientes_caja_v2"); return error ? {} : data || {}; } catch { return {}; }
}
function pedirClave(si) {
  conClave = si;
  document.getElementById("campo-clave").hidden = !si;
  form.clave.required = si;
}
function poner(titulo, texto) {
  document.getElementById("titulo").textContent = titulo;
  document.getElementById("texto").textContent = texto;
}
function falloConsulta() {
  form.hidden = true;
  reintentar.hidden = false;
  poner("No hemos podido comprobar el producto", "Comprueba la conexión e inténtalo de nuevo.");
}
function mostrarActivado() {
  form.hidden = true;
  poner("Producto vinculado", "Ya está asociado a tu cuenta y listo para usar.");
  document.getElementById("hecho").hidden = false;
  celebrar(document.querySelector("#introduccion-activar .icono-grande"));   // js/conexion.js
  document.getElementById("titulo").focus();
  if (tipo === "tarjeta") { preguntarSitio(); avisarSinContactos(); }
  pendientesDeCaja().then(p => {
    if (p.placa || p.tarjeta || p.cartel) document.getElementById("texto").textContent = "Ahora escanea el QR de las demás piezas de tu caja. No te pediremos la clave otra vez.";
  });
}
// Sin nadie que haya aceptado, escanearla no avisaría a ningún contacto. Los de otra persona, aunque comparta mascotas, no cuentan
async function avisarSinContactos() {
  try {
    const { data, error } = await bd.from("personas_confianza").select("id").eq("propietario_id", usuario).eq("estado", "aceptada").limit(1);
    if (!error && data && !data.length) document.getElementById("sin-contactos").hidden = false;
  } catch { /* en Plan también se dice */ }
}
// El kit se queda en la cuenta que usa primero su clave: se pregunta antes. Si no se puede comprobar, se sigue; tiene arreglo en el panel
async function confirmarCuentaDelKit(clave) {
  let nuevo = false;
  try { nuevo = (await bd.rpc("clave_de_kit_nuevo_v2", { p_clave: clave })).data === true; } catch { /* se sigue */ }
  if (!nuevo) return true;
  const ventana = document.getElementById("ventana-kit");
  document.getElementById("ventana-kit-cuenta").textContent = correo;
  return new Promise((resolver) => {
    ventana.returnValue = "";
    ventana.addEventListener("close", () => resolver(ventana.returnValue === "si"), { once: true });
    ventana.showModal();
  });
}
// Con varias en la cuenta, así se sabe cuál es cuál. Se puede dejar para después: también se dice en Kit
function preguntarSitio() {
  const formPieza = document.getElementById("form-pieza"), leer = preguntarPieza(document.getElementById("pieza-preguntas"), { forma });   // js/pieza.js
  const guardar = document.getElementById("pieza-guardar"), irKit = document.querySelector("#hecho a");
  document.getElementById("pieza-titulo").textContent = tituloPieza(forma);
  formPieza.hidden = false;
  irKit.classList.add("boton--secundario"); irKit.textContent = "Ahora no";
  formPieza.addEventListener("submit", async e => {
    e.preventDefault();
    if (guardar.disabled) return;
    guardar.disabled = true; aviso.hidden = true;
    try {
      await guardarPieza(codigo, leer());
      formPieza.hidden = true;
      irKit.classList.remove("boton--secundario"); irKit.textContent = "Ir a Kit";
      mostrarAviso(aviso, "Guardado.");
    } catch { mostrarAviso(aviso, "No hemos podido guardarlo. Inténtalo de nuevo.", "error"); }
    finally { guardar.disabled = false; }
  });
}
async function comprobarVinculo(mascota, casa) {
  // RLS no permite leer un producto ajeno; verificar dueño y destino exactos.
  const { data, error } = await bd.from("codigos_fisicos").select("tipo, usuario_id, mascota_id, casa_id, activado_en, revocado_en").eq("codigo", codigo).maybeSingle();
  if (error) throw error;
  return !!data?.activado_en && !data.revocado_en && data.usuario_id === usuario && data.tipo === tipo &&
    (tipo !== "placa" || data.mascota_id === mascota) && (!casa || data.casa_id === (casa.p_casa || null));
}
async function empezar() {
  if (!codigo) return poner("Código no válido", "Escanea de nuevo el QR del producto o revisa el código escrito.");
  try {
    const { data, error } = await bd.rpc("estado_codigo", { p_codigo: codigo });
    if (error) throw error;
    if (!data || !NOMBRES[data.tipo]) return poner("Código no encontrado", "Comprueba que has escaneado el QR de un producto físico AlertaPatas.");
    if (data.revocado) {
      document.getElementById("introduccion-activar").hidden = true;
      mostrarProductoRetirado(document.getElementById("producto-retirado"), data.tipo);
      return;
    }
    tipo = data.tipo; forma = data.forma || null;   // «tarjeta» o «llavero»; las antiguas no lo dicen
    const sesion = await bd.auth.getSession();
    if (sesion.error) throw sesion.error;
    usuario = sesion.data?.session?.user?.id || null; correo = sesion.data?.session?.user?.email || "";
    if (data.activado && !data.liberado) {
      poner("Este producto ya está vinculado", "No es posible volver a vincularlo desde aquí. Si es tuyo, consulta «Kit» en tu cuenta.");
      if (usuario) document.getElementById("hecho").hidden = false;
      return;
    }
    poner("Vincula " + ({ tarjeta: "tu tarjeta", llavero: "tu llavero" }[forma] || NOMBRES[tipo]), QUE_HACE[tipo]);
    if (!usuario) {
      document.getElementById("enlace-registro").hidden = !!data.liberado;
      const volver = encodeURIComponent("activar.html?c=" + codigo);
      document.getElementById("enlace-entrar").href = "entrar.html?volver=" + volver;
      document.getElementById("enlace-registro").href = "entrar.html?volver=" + volver + "#registro";
      document.getElementById("sin-cuenta").hidden = false;
      return;
    }
    if (data.liberado) {
      const {data: reserva,error: errorReserva} = await bd.from("codigos_fisicos").select("usuario_id,liberado_en,revocado_en").eq("codigo",codigo).maybeSingle();
      if (errorReserva) throw errorReserva;
      if (!reserva?.liberado_en || reserva.revocado_en || reserva.usuario_id !== usuario) {
        poner("Placa sin vincular", "Solo la persona que conserva esta placa puede volver a vincularla.");
        return;
      }
    }
    enCaja = !data.liberado && (await pendientesDeCaja())[tipo] > 0;
    pedirClave(!data.liberado && !enCaja);
    if (tipo === "placa") await pintarMascotas();
    if (tipo === "cartel") await pintarCasas();
    document.getElementById("nota-personal").hidden = tipo !== "tarjeta";
    form.hidden = false;
    boton.textContent = "Vincular producto";
  } catch { falloConsulta(); }
}
// Todas las de su cuenta: propias y compartidas
async function misMascotas() {
  // RLS también puede permitir leer mascotas confiadas; no son elegibles para vincular.
  const compartidas = await bd.from("mascota_propietarios").select("mascota_id").eq("usuario_id", usuario);
  if (compartidas.error) throw compartidas.error;
  const ids = (compartidas.data || []).map(m => m.mascota_id);
  const filtro = "propietario_id.eq." + usuario + (ids.length ? ",id.in.(" + ids.join(",") + ")" : "");
  const { data, error } = await bd.from("mascotas").select("id, nombre, especie").or(filtro).order("creado_en");
  if (error) throw error;
  return data || [];
}
function opcion(tipoCampo, nombre, valor, texto, obligatoria = false) {
  const label = document.createElement("label"), input = document.createElement("input"), span = document.createElement("span");
  Object.assign(input, { type: tipoCampo, name: nombre, value: valor, required: obligatoria });
  span.textContent = texto;
  label.append(input, span);
  return label;
}
const textoMascota = m => emojiDeEspecie(m.especie) + " " + m.nombre;
async function pintarMascotas() {
  const lista = document.getElementById("lista-mascotas"), mias = await misMascotas();
  document.getElementById("elegir-mascota").hidden = false;
  lista.replaceChildren(...mias.map(m => opcion("radio", "mascota", m.id, textoMascota(m), true)));
  // Viene de «Ponerle la placa disponible»: ya sale elegida
  const pedida = new URLSearchParams(location.search).get("m"), suya = [...lista.querySelectorAll("input")].find(i => i.value === pedida);
  if (suya) suya.checked = true;
  const vacio = !mias.length;
  document.getElementById("sin-mascotas").hidden = !vacio;
  boton.hidden = vacio;
}
// Con el primer cartel no se pregunta nada. Si ya hay otro (en papel, vinculado o de otra casa), hay que saber dónde va este.
async function pintarCasas() {
  const [perfil, casas, carteles] = await Promise.all([
    bd.from("propietarios").select("cartel_nombre, cartel_mascotas").eq("id", usuario).single(),
    bd.from("casas_v2").select("id, nombre").order("creada_en").order("id"),
    bd.from("codigos_fisicos").select("codigo").eq("tipo", "cartel").eq("usuario_id", usuario).not("activado_en", "is", null).is("revocado_en", null),
  ]);
  const error = perfil.error || casas.error || carteles.error;
  if (error) throw error;
  if (!casas.data.length && !carteles.data.length && !perfil.data.cartel_mascotas) return;
  const mias = await misMascotas(), nombre = perfil.data.cartel_nombre;
  const opciones = [opcion("radio", "destino", "", casas.data.length ? nombre : "En la misma que el otro cartel", true),
    ...casas.data.map(c => opcion("radio", "destino", c.id, c.nombre, true))];
  if (mias.length && casas.data.length < 4) opciones.push(opcion("radio", "destino", "nueva", "En otra casa", true));
  document.getElementById("lista-casas-cartel").replaceChildren(...opciones);
  document.getElementById("campo-primera-casa").hidden = !!nombre;
  if (nombre) document.getElementById("etiqueta-casa-nueva").textContent = "¿Cómo llamas a la otra casa?";
  document.getElementById("lista-mascotas-casa").replaceChildren(...mias.map(m => opcion("checkbox", "mascota_casa", m.id, textoMascota(m))));
  campoCasa.hidden = false;
}
campoCasa.addEventListener("change", e => {
  if (e.target.name === "destino") document.getElementById("casa-nueva").hidden = e.target.value !== "nueva";
});
// Qué casa se ha elegido, para guardarla en la misma operación que el cartel (SQL 86): o todo, o nada.
function casaElegida() {
  if (campoCasa.hidden) return { p_destino: "unica" };
  const destino = form.querySelector("input[name=destino]:checked").value;
  if (!destino) return { p_destino: "primera" };
  if (destino !== "nueva") return { p_destino: "casa", p_casa: destino };
  casaNueva ||= crypto.randomUUID();
  return { p_destino: "nueva", p_casa: casaNueva, p_nombre: form.casa.value, p_nombre_primera: form.primera.value,
    p_mascotas: [...form.querySelectorAll("input[name=mascota_casa]:checked")].map(i => i.value) };
}
reintentar.addEventListener("click", () => location.reload());
form.addEventListener("submit", async e => {
  e.preventDefault();
  if (ocupado || form.hidden || !usuario) return;
  const mascota = form.querySelector("input[name=mascota]:checked")?.value || null;
  if (tipo === "placa" && !mascota) return mostrarAviso(aviso, "Elige la mascota que llevará esta placa.", "error");
  if (!campoCasa.hidden && !form.querySelector("input[name=destino]:checked")) return mostrarAviso(aviso, "Elige en qué casa vas a poner este cartel.", "error");
  ocupado = true; boton.disabled = true;
  const campo = document.getElementById("elegir-mascota");
  aviso.hidden = true;
  const casa = tipo === "cartel" ? casaElegida() : null;
  campo.disabled = campoCasa.disabled = true;
  boton.textContent = "Vinculando…";
  try {
    if (conClave && !(await confirmarCuentaDelKit(form.clave.value))) return;
    if (conClave || enCaja) {
      const clave = { p_codigo: codigo, p_clave: conClave ? form.clave.value : null };
      const { data, error } = casa ? await bd.rpc("activar_cartel_v2", { ...clave, ...casa })
        : await bd.rpc("activar_producto_v2", { ...clave, p_mascota: mascota });
      if (error) throw error;
      if (data !== "activado") {
        if (data === "falta_clave") pedirClave(true);
        if (data !== "elige_mascota" && conClave) form.clave.focus();
        return mostrarAviso(aviso, RESPUESTA_CLAVE[data] || RESPUESTA_CLAVE.no_valida, "error");
      }
    } else {
      const { error } = await bd.rpc("activar_codigo", { p_codigo: codigo, p_mascota: mascota });
      if (error) throw error;
    }
    cambiosGuardados(form); mostrarActivado();
  } catch (error) {
    try {
      if (await comprobarVinculo(mascota, casa)) { cambiosGuardados(form); mostrarActivado(); }
      else if (String(error?.message).includes("ELIGE_CASA")) {   // hay otra casa desde que se abrió la página
        await pintarCasas(); mostrarAviso(aviso, traducirError(error), "error");
      }
      else if (error.code === "P0001") mostrarAviso(aviso, traducirError(error), "error");
      else { falloConsulta(); poner("No podemos confirmar la vinculación", "Vuelve a consultar el producto antes de intentar vincularlo otra vez."); }
    } catch { falloConsulta(); poner("No podemos confirmar la vinculación", "Vuelve a consultar el producto antes de intentar vincularlo otra vez."); }
  } finally { ocupado = false; boton.disabled = false; campo.disabled = false; campoCasa.disabled = false; boton.textContent = "Vincular producto"; }
});
empezar();
