/*
  conexion.js conecta la web con la base de datos de Supabase.

  Estas dos claves son PÚBLICAS: es normal que estén aquí.
  La seguridad la ponen las "políticas" de la base de datos
  (ver supabase/01-fase1-cuentas-y-mascotas.sql).
  ⚠️ NUNCA pongas aquí la clave "service_role" o "secret".
*/
const SUPABASE_URL = "https://upioadobazfwtvhiyegp.supabase.co";
const SUPABASE_CLAVE_PUBLICA = "sb_publishable_y5MUb9E-G7GFDnnA2HlaKw_kzDBowGo";

// "bd" es el objeto que usamos en las demás páginas para hablar con Supabase
const bd = window.supabase.createClient(SUPABASE_URL, SUPABASE_CLAVE_PUBLICA);

// Muestra un mensaje (verde si va bien, rojo si hay error) en una caja de la página
function mostrarAviso(caja, texto, tipo = "ok") {
  caja.textContent = texto;
  caja.className = "aviso aviso--" + tipo;
  caja.hidden = false;
}

// Traduce al español los errores más habituales de Supabase
function traducirError(error) {
  const m = (error && error.message) || "";
  if (m.includes("Invalid login credentials")) return "El email o la contraseña no son correctos.";
  if (m.includes("Email not confirmed")) return "Aún no has confirmado tu email. Revisa tu correo (y la carpeta de spam).";
  if (m.includes("already registered")) return "Ya existe una cuenta con ese email. Prueba a entrar.";
  if (m.includes("Password should be")) return "La contraseña debe tener al menos 8 caracteres.";
  if (m.includes("rate limit")) return "Demasiados intentos seguidos. Espera unos minutos y vuelve a probar.";
  if (m.includes("Failed to fetch")) return "No hay conexión. Revisa tu internet y vuelve a probar.";
  return "Algo ha fallado: " + m;
}
