/*
  entrar.js: lo que hacen los botones de entrar.html
*/
const aviso = document.getElementById("aviso");

// ---------- Cambiar de pestaña ----------
let accesoOcupado = false;
function abrirPestana(nombre, { interno = false } = {}) {
  if (accesoOcupado && !interno) return;
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== nombre;
  });
  document.querySelectorAll(".pestana").forEach((boton) => {
    const activa = boton.dataset.pestana === nombre.replace("-enviado", "");
    boton.classList.toggle("activa", activa);
    boton.setAttribute("aria-pressed", String(activa));
  });
  aviso.hidden = true;
  if (interno || document.activeElement?.closest?.("[data-panel]")) {
    const titulo = document.querySelector("[data-panel=\"" + nombre + "\"] h1");
    if (titulo) { titulo.tabIndex = -1; titulo.focus({preventScroll:true}); }
  }
}
document.querySelectorAll("[data-pestana]").forEach((boton) => {
  boton.addEventListener("click", () => abrirPestana(boton.dataset.pestana));
});
// Viene de "Quiero ayudar" en la portada: al entrar abriremos la Comunidad AlertaPatas
if (paginaDeVuelta().includes("comunidad")) localStorage.setItem("quiere_comunidad", "1");

// Si la dirección acaba en #registro, abre directamente "Crear cuenta"
if (location.hash === "#registro") abrirPestana("registro");
// Quien viene por una invitación o por la Comunidad no viene a crear un plan
if (new URLSearchParams(location.search).has("volver")) {
  document.getElementById("titulo-registro").textContent = "Crea tu cuenta";
  document.getElementById("pasos-registro").hidden = true;
}

// Viene de «¿Se ha perdido tu mascota?» con el email ya escrito (js/perdida.js)
if (paginaDeVuelta() === "perdida.html") {
  try {
    const email = JSON.parse(sessionStorage.getItem("alertapatas-perdida"))?.email;
    if (email) document.querySelector("#form-entrar [name=email]").value = email;
  } catch { /* nada guardado */ }
}

// Viene de un botón de email que ya no funciona (caducado o ya usado): lo explicamos
const enlaceFallido = new URLSearchParams(location.search).get("enlace");
if (enlaceFallido) {
  mostrarAviso(aviso, "Ese botón del email ya no funciona: caduca al cabo de 1 hora y solo se puede usar una vez. " +
    "Si ya activaste tu cuenta, entra sin más. Si no, pide otro email aquí abajo " +
    "(«No me ha llegado el email de activación» o «He olvidado mi contraseña»).", "error");
}

// Si ya ha entrado antes, le llevamos directo a su cuenta
bd.auth.getSession().then(({ data, error }) => {
  if (error || !data) return;
  if (data.session && !data.session.user?.is_anonymous) location.href = paginaDeVuelta();
}).catch(() => mostrarAviso(aviso, "No hemos podido comprobar tu sesión. Puedes intentar entrar de nuevo.", "error"));

// Desactiva el botón mientras se espera la respuesta (evita dobles clics)
async function conBotonOcupado(formulario, tarea) {
  if (accesoOcupado) return;
  const boton = formulario.querySelector("button[type=submit]");
  if (boton.disabled) return;
  accesoOcupado = true;
  const texto = boton.textContent;
  const controles = [...document.querySelectorAll("[data-pestana], [data-google]"), ...formulario.querySelectorAll("input, button")];
  const estados = new Map(controles.map(el => [el, el.disabled]));
  estados.forEach((_, el) => el.disabled = true);
  formulario.setAttribute("aria-busy","true");
  boton.textContent = "Un momento…";
  try { await tarea(); }
  catch {
    mostrarAviso(aviso, "No hemos podido confirmar la solicitud. Comprueba tu conexión e inténtalo de nuevo.", "error");
    aviso.focus({preventScroll:true});
  } finally {
    accesoOcupado = false;
    estados.forEach((estado, el) => el.disabled = estado);
    formulario.removeAttribute("aria-busy");
    boton.textContent = texto;
  }
}

// ---------- ENTRAR ----------
document.getElementById("form-entrar").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  conBotonOcupado(f, async () => {
    const { error } = await bd.auth.signInWithPassword({
      email: f.email.value.trim(),
      password: f.contrasena.value,
    });
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    location.href = paginaDeVuelta();
  });
});

// ---------- CONTINUAR CON GOOGLE (sirve para entrar y para crear la cuenta) ----------
// Google nos devuelve a la misma página a la que iría al entrar con email (invitación, activar…).
// La cuenta nueva coge el nombre de Google (SQL 24).
document.querySelectorAll("[data-google]").forEach((boton) => boton.addEventListener("click", async () => {
  boton.disabled = true;
  const { error } = await bd.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + "/" + paginaDeVuelta() },
  });
  if (error) {
    boton.disabled = false;
    mostrarAviso(aviso, traducirError(error), "error");
  }
}));

// ---------- CREAR CUENTA ----------
document.getElementById("form-registro").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  conBotonOcupado(f, async () => {
    const { data, error } = await bd.auth.signUp({
      email: f.email.value.trim(),
      password: f.contrasena.value,
      options: {
        // Adónde lleva el enlace del email de confirmación
        emailRedirectTo: location.origin + "/mi-cuenta.html",
        // Estos datos los copia la base de datos a la tabla "propietarios"
        data: {
          nombre: f.nombre.value.trim(),
          acepta_privacidad_en: new Date().toISOString(),
        },
      },
    });
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    if (data.session) {
      cambiosGuardados(f);   // js/app.js
      location.href = paginaDeVuelta(); // si no hace falta confirmar el email
    } else {
      // Dejamos el email ya escrito en «Entrar» y «He olvidado mi contraseña» por si los pulsa
      const email = f.email.value.trim();
      document.querySelectorAll("#form-entrar [name=email], #form-olvido [name=email]").forEach((campo) => (campo.value = email));
      f.reset();
      abrirPestana("registro-enviado", {interno:true});
    }
  });
});

// ---------- HE OLVIDADO MI CONTRASEÑA ----------
document.getElementById("form-olvido").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  conBotonOcupado(f, async () => {
    const { error } = await bd.auth.resetPasswordForEmail(f.email.value.trim(), {
      redirectTo: location.origin + "/nueva-contrasena.html",
    });
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    mostrarAviso(aviso, "Si ese email tiene cuenta, te llegará un enlace en unos minutos.");
  });
});

// ---------- NO ME HA LLEGADO EL EMAIL DE ACTIVACIÓN ----------
document.getElementById("form-reenviar").addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target;
  conBotonOcupado(f, async () => {
    const { error } = await bd.auth.resend({
      type: "signup",
      email: f.email.value.trim(),
      options: { emailRedirectTo: location.origin + "/mi-cuenta.html" },
    });
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    mostrarAviso(aviso, "Hecho. Si ese email tiene una cuenta sin activar, te llegará otro email en unos minutos.");
  });
});
