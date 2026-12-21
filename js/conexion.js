/*
  conexion.js conecta la web con la base de datos de Supabase.

  Estas dos claves son PÚBLICAS: es normal que estén aquí.
  La seguridad la ponen las "políticas" de la base de datos
  (ver supabase/01-fase1-cuentas-y-mascotas.sql).
  NUNCA pongas aquí la clave "service_role" o "secret".
*/
const SUPABASE_URL = "https://upioadobazfwtvhiyegp.supabase.co";
const SUPABASE_CLAVE_PUBLICA = "sb_publishable_y5MUb9E-G7GFDnnA2HlaKw_kzDBowGo";

// ---------- Enlaces de los emails (activar cuenta, cambiar contraseña…) ----------
// Al pulsar el botón de un email, Supabase nos devuelve a la web con información
// detrás de la «#» de la dirección. La leemos ANTES de que Supabase la borre:
//  · Si el enlace ha caducado o ya se usó, llega «#error_code=…». En vez de dejar
//    a la persona en una página que no entiende, la llevamos a entrar.html con
//    un mensaje claro y la opción de pedir otro email.
//  · Si todo ha ido bien, llega «type=signup» (cuenta activada) o «type=recovery»
//    (cambiar contraseña). Lo guardamos en TIPO_DE_ENLACE para dar la bienvenida.
const datosDelEnlace = new URLSearchParams(location.hash.slice(1));
if (datosDelEnlace.get("error_code") || datosDelEnlace.get("error")) {
  location.replace("/entrar.html?enlace=" + encodeURIComponent(datosDelEnlace.get("error_code") || "error"));
}
const TIPO_DE_ENLACE = datosDelEnlace.get("type") || "";

// "bd" es el objeto que usamos en las demás páginas para hablar con Supabase
const bd = window.supabase.createClient(SUPABASE_URL, SUPABASE_CLAVE_PUBLICA);

// Muestra un mensaje (verde si va bien, rojo si hay error) en una caja de la página
function mostrarAviso(caja, texto, tipo = "ok") {
  caja.textContent = texto;
  caja.className = "aviso aviso--" + tipo;
  caja.hidden = false;
  // En Mi cuenta el mensaje flota abajo: los buenos se cierran solos a los 6 segundos,
  // los de error se quedan hasta que la persona los toca (así le da tiempo a leerlos)
  if (caja.closest(".aviso-flotante")) {
    clearTimeout(caja.temporizador);
    if (tipo !== "error") caja.temporizador = setTimeout(() => (caja.hidden = true), 6000);
    caja.onclick = () => (caja.hidden = true);
  }
}

// Traduce al español los errores más habituales de Supabase
function traducirError(error) {
  const m = (error && error.message) || "";
  if (m.includes("Invalid login credentials")) return "El email y la contraseña no coinciden. Revísalos y vuelve a probar.";
  if (m.includes("Email not confirmed")) return "Aún no has activado tu cuenta. Busca el email de AlertaPatas (mira también en spam) o pide otro abajo.";
  if (m.includes("already registered")) return "Ya existe una cuenta con ese email. Prueba a entrar.";
  if (m.includes("Password should be")) return "La contraseña debe tener al menos 8 caracteres.";
  if (m.includes("rate limit")) return "Has hecho varios intentos seguidos. Espera unos minutos y vuelve a probar.";
  if (m.includes("DEMASIADAS_FOTOS")) return "Ya tiene el máximo de fotos. Quita alguna para añadir otra.";
  if (m.includes("MAXIMO_ZONAS")) return "Ya tienes el máximo de zonas.";
  if (m.includes("INVITACION_NO_VALIDA")) return "Esta invitación no existe o ya se ha usado.";
  if (m.includes("INVITACION_PROPIA")) return "No puedes aceptar tu propia invitación. Mándasela a la otra persona.";
  if (m.includes("YA_ERES_DE_CONFIANZA")) return "Ya eres contacto de confianza de quien te ha invitado.";
  if (m.includes("DEMASIADOS_AVISOS")) return "Ya se han enviado muchas alertas en la última hora. Si es urgente, llama al 112.";
  if (m.includes("YA_ES_TU_MASCOTA")) return "Esta mascota ya está en tu cuenta.";
  if (m.includes("ERES_EL_UNICO_PROPIETARIO")) return "Solo está en tu cuenta. Si quieres quitarla, usa «Borrar esta mascota».";
  if (m.includes("HAY_QUE_ENTRAR")) return "Entra en tu cuenta para aceptar.";
  if (m.includes("EMAIL_NO_VALIDO")) return "Revisa el email: parece que le falta algo.";
  if (m.includes("ALERTA_NO_VALIDA")) return "Esta alerta no existe o el enlace está incompleto.";
  if (m.includes("ALERTA_CADUCADA")) return "Esta alerta tiene más de 3 días y ya no se puede responder.";
  if (m.includes("ALERTA_RESUELTA")) return "Esta alerta ya está resuelta. ¡Gracias!";
  if (m.includes("YA_HAS_RESPONDIDO")) return "Ya habías respondido a esta alerta.";
  if (m.includes("PLACA_NO_VALIDA") || m.includes("TARJETA_NO_VALIDA")) return "Este código no existe o ya no está activo.";
  if (m.includes("JWT expired") || m.includes("permission denied for table"))
    return "Tu sesión se ha cerrado. Vuelve a entrar y prueba otra vez (lo que ya tenías guardado sigue ahí).";
  if (m.includes("Failed to fetch")) return "No hay conexión. Revisa tu internet y vuelve a probar.";
  return "Vaya, algo no ha ido bien: " + m;
}

// ¿Sigue abierta la sesión? El móvil a veces la pierde tras pasar un rato en segundo
// plano (la "llave" de entrada caduca cada hora). Si ha caducado, intentamos renovarla.
// Devuelve la sesión, o null si de verdad hay que volver a entrar.
async function sesionActiva() {
  const { data } = await bd.auth.getSession();
  const sesion = data.session;
  if (sesion && sesion.expires_at * 1000 > Date.now() + 60000) return sesion;
  const { data: renovada } = await bd.auth.refreshSession();
  return (renovada && renovada.session) || null;
}

// Página a la que volver después de entrar (por ejemplo, una invitación).
// Solo se aceptan páginas de esta misma web, por seguridad.
function paginaDeVuelta() {
  const volver = new URLSearchParams(location.search).get("volver") || "";
  return /^[a-z0-9-]+\.html(\?[a-zA-Z0-9=&_-]*)?$/.test(volver) ? volver : "mi-cuenta.html";
}

// Convierte un teléfono al formato que entiende WhatsApp: solo números y con prefijo de país.
// "600 11 22 33" → "34600112233" · "+44 7700 900123" → "447700900123"
// Si no parece un teléfono válido, devuelve "" (y WhatsApp dejará elegir el contacto).
function telefonoParaWhatsApp(telefono) {
  if (!telefono) return "";
  let numero = telefono.trim().replace(/^00/, "+");
  const internacional = numero.startsWith("+");
  numero = numero.replace(/\D/g, ""); // quita espacios, guiones, paréntesis…
  if (!internacional && numero.length === 9) numero = "34" + numero; // número español sin prefijo
  return numero.length >= 10 && numero.length <= 15 ? numero : "";
}

// Pide la ubicación al navegador (el móvil pregunta antes a la persona).
// Devuelve {latitud, longitud} o null si no se puede o no quiere.
function pedirUbicacion() {
  return new Promise((resolver) => {
    if (!navigator.geolocation) return resolver(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolver({ latitud: pos.coords.latitude, longitud: pos.coords.longitude }),
      () => resolver(null),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}

// Lee el código de direcciones como alertapatas.es/p/K7X2QMPA (o ?codigo=K7X2QMPA)
function codigoDeLaDireccion() {
  const partes = location.pathname.split("/").filter(Boolean);
  const codigo = partes.length >= 2 ? partes[1] : new URLSearchParams(location.search).get("codigo");
  return (codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16);
}

// "desde hace 25 minutos", "desde hace 2 h y 5 min" o "desde el 3 de diciembre"
function desdeCuando(fecha) {
  const desde = new Date(fecha);
  const ahora = new Date();
  if (desde.toDateString() !== ahora.toDateString()) {
    return "desde el " + desde.toLocaleDateString("es-ES", { day: "numeric", month: "long" });
  }
  const minutos = Math.max(0, Math.floor((ahora - desde) / 60000));
  if (minutos < 1) return "desde hace un momento";
  if (minutos < 60) return "desde hace " + minutos + (minutos === 1 ? " minuto" : " minutos");
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return "desde hace " + horas + " h" + (resto ? " y " + resto + " min" : "");
}
