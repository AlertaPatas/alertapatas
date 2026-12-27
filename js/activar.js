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
let casaNueva = null, casaCreada = false;   // identificador de la casa que se añade aquí: repetir el envío no crea dos
let tipo = null, usuario = null, ocupado = false, conClave = true, enCaja = false;   // volver a poner una placa propia no la pide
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
  document.getElementById("titulo").focus();
  pendientesDeCaja().then(p => {
    if (p.placa || p.tarjeta || p.cartel) document.getElementById("texto").textContent = "Ahora escanea el QR de las demás piezas de tu caja. No te pediremos la clave otra vez.";
  });
}
async function comprobarVinculo(mascota) {
  // RLS no permite leer un producto ajeno; verificar dueño y destino exactos.
  const { data, error } = await bd.from("codigos_fisicos").select("tipo, usuario_id, mascota_id, activado_en, revocado_en").eq("codigo", codigo).maybeSingle();
  if (error) throw error;
  return !!data?.activado_en && !data.revocado_en && data.usuario_id === usuario && data.tipo === tipo &&
    (tipo !== "placa" || data.mascota_id === mascota);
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
    tipo = data.tipo;
    const sesion = await bd.auth.getSession();
    if (sesion.error) throw sesion.error;
    usuario = sesion.data?.session?.user?.id || null;
    if (data.activado && !data.liberado) {
      poner("Este producto ya está vinculado", "No es posible volver a vincularlo desde aquí. Si es tuyo, consulta «Kit» en tu cuenta.");
      if (usuario) document.getElementById("hecho").hidden = false;
      return;
    }
    poner("Vincula " + NOMBRES[tipo], QUE_HACE[tipo]);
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
// Primero la casa: si falta algo se ve antes de gastar la clave. Devuelve su id, o null si es la primera.
async function prepararCasa() {
  const destino = form.querySelector("input[name=destino]:checked")?.value;
  if (destino !== "nueva") return destino || null;
  casaNueva ||= crypto.randomUUID();
  if (casaCreada) return casaNueva;
  const { data, error } = await bd.rpc("anadir_casa_v2", { p_id: casaNueva, p_nombre: form.casa.value, p_nombre_primera: form.primera.value,
    p_mascotas: [...form.querySelectorAll("input[name=mascota_casa]:checked")].map(i => i.value) });
  if (error || data !== casaNueva) throw error || Error();
  casaCreada = true;
  return casaNueva;
}
// El cartel ya funciona aunque esto falle: avisaría de la primera casa, así que se dice.
async function terminar(casa) {
  let guardada = !casa;
  for (let i = 0; i < 2 && !guardada; i++) {
    try { guardada = !(await bd.rpc("asignar_cartel_casa_v2", { p_codigo: codigo, p_casa: casa })).error; } catch { /* se repite una vez */ }
  }
  cambiosGuardados(form);
  mostrarActivado();
  if (!guardada) mostrarAviso(aviso, "El cartel está vinculado, pero no hemos podido guardar su casa. Elígela en Kit, en «Mis productos del kit».", "error");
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
  let casa = null;
  if (!campoCasa.hidden) {
    try { casa = await prepararCasa(); }
    catch (error) { ocupado = boton.disabled = false; return mostrarAviso(aviso, traducirError(error), "error"); }
  }
  campo.disabled = campoCasa.disabled = true;
  boton.textContent = "Vinculando…";
  try {
    if (conClave || enCaja) {
      const { data, error } = await bd.rpc("activar_producto_v2", { p_codigo: codigo, p_clave: conClave ? form.clave.value : null, p_mascota: mascota });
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
    await terminar(casa);
  } catch (error) {
    try {
      if (await comprobarVinculo(mascota)) await terminar(casa);
      else if (error.code === "P0001") mostrarAviso(aviso, traducirError(error), "error");
      else { falloConsulta(); poner("No podemos confirmar la vinculación", "Vuelve a consultar el producto antes de intentar vincularlo otra vez."); }
    } catch { falloConsulta(); poner("No podemos confirmar la vinculación", "Vuelve a consultar el producto antes de intentar vincularlo otra vez."); }
  } finally { ocupado = false; boton.disabled = false; campo.disabled = false; campoCasa.disabled = casaCreada; boton.textContent = "Vincular producto"; }
});
empezar();
