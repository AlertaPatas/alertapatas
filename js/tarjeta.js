/* Un mismo QR para dos recorridos independientes. Nunca inferimos una emergencia de un escaneo. */
const aviso = document.getElementById("aviso");
const codigo = codigoDeLaDireccion();
const elegir = document.getElementById("elegir-aviso");
const volver = document.getElementById("cambiar-ruta");
const emergencia = document.getElementById("form-accidente");
const objeto = document.getElementById("form-objeto");
const opcionObjeto = document.getElementById("opcion-objeto");
let ruta = null;
let terminado = false;
let solicitudObjeto = null;

function elegirRuta(nueva) {
  if (terminado || emergencia.getAttribute("aria-busy") === "true" || objeto.getAttribute("aria-busy") === "true") return;
  if (nueva === "objeto" && opcionObjeto.hidden) return;
  ruta = nueva;
  elegir.hidden = !!ruta;
  document.getElementById("intro-tarjeta").hidden = !!ruta;
  document.getElementById("ayuda-112").hidden = ruta === "objeto";
  volver.hidden = !ruta;
  emergencia.hidden = ruta !== "emergencia";
  objeto.hidden = ruta !== "objeto";
  aviso.hidden = true;
  const formulario = ruta === "objeto" ? objeto : ruta === "emergencia" ? emergencia : null;
  if (formulario?.avisoPendiente) estadoPublico(aviso, formulario.avisoPendiente, "error");
  const destino = ruta ? (ruta === "emergencia" ? emergencia : objeto).querySelector("h2") : elegir.querySelector("button");
  destino.focus({preventScroll:true});
  destino.scrollIntoView({block:"nearest",behavior:"auto"});
}
elegir.querySelectorAll("button[data-ruta]").forEach(b=>b.addEventListener("click",()=>elegirRuta(b.dataset.ruta)));
volver.addEventListener("click",()=>elegirRuta(null));
function acabar() {
  terminado = true;
  document.getElementById("intro-tarjeta").hidden = false;
  document.querySelector("#intro-tarjeta h1").textContent = "Gracias por ayudar";
  document.querySelector("#intro-tarjeta p").hidden = true;
  elegir.hidden = volver.hidden = true;
  document.getElementById("objetos-no-disponible").hidden = true;
}

async function empezar() {
  const data = await consultarQR("ver_tarjeta", codigo);
  if (!data) return;
  document.getElementById("contenido").hidden = false;
  document.getElementById("sin-personas").hidden = data.personas > 0;
  opcionObjeto.hidden = data.objetos !== true;
  document.getElementById("objetos-no-disponible").hidden = data.objetos === true;
}

// Va lo primero del mensaje: así se lee también en la notificación y el email de sus contactos.
const campoMascota = document.getElementById("campo-mascota");
const verCampoMascota = () => { campoMascota.hidden = !emergencia.con_mascota.checked; };
emergencia.con_mascota.addEventListener("change", verCampoMascota);
verCampoMascota();   // el navegador puede volver a la página con la casilla ya marcada
function textoMascota() {
  if (!emergencia.con_mascota.checked) return "";
  const detalle = emergencia.mascota.value.trim();
  return "Iba con alguna mascota. " + (detalle ? detalle + (/[.!?…]$/.test(detalle) ? " " : ". ") : "");
}

const enviarEmergencia = nuevoEnvioPublico("accidente");
prepararAvisoPublico(emergencia, aviso, ubicacion => {
  const detalles = emergencia.mensaje.value.trim();
  return enviarEmergencia({
    p_codigo: codigo,
    p_mensaje: textoMascota() + emergencia.que.value + (detalles ? ". " + detalles : ""),
    p_telefono: emergencia.telefono.value.trim() || null,
    p_lugar: emergencia.lugar.value.trim() || null,
    p_latitud: ubicacion ? ubicacion.latitud : null,
    p_longitud: ubicacion ? ubicacion.longitud : null,
  });
}, acabar, { reintentoSeguro: true });

prepararAvisoPublico(objeto, aviso, () => {
  // Se conserva para reintentos de la misma solicitud si se pierde la respuesta HTTP.
  solicitudObjeto ||= crypto.randomUUID();
  return bd.rpc("avisar_objeto_encontrado", {
    p_codigo: codigo,
    p_solicitud: solicitudObjeto,
    p_objeto: objeto.objeto.value,
    p_mensaje: objeto.mensaje.value.trim() || null,
    p_lugar: objeto.lugar.value.trim() || null,
    p_telefono: objeto.telefono.value.trim() || null,
    p_email: objeto.email.value.trim() || null
  });
}, acabar, {
  reintentoSeguro: true,
  validar: () => !objeto.telefono.value.trim() && !objeto.email.value.trim()
    ? "Indica tu teléfono o tu correo para que la persona que lo perdió pueda contactar contigo." : "",
  exito: "Aviso registrado. Se lo haremos llegar a la persona a la que pertenece. ¡Gracias!"
});
empezar();
