/*
  entrar.js: lo que hacen los botones de entrar.html
*/
const aviso = document.getElementById("aviso");

// ---------- Cambiar de pestaña ----------
function abrirPestana(nombre) {
  document.querySelectorAll("[data-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.panel !== nombre;
  });
  document.querySelectorAll(".pestana").forEach((boton) => {
    boton.classList.toggle("activa", boton.dataset.pestana === nombre.replace("-enviado", ""));
  });
  aviso.hidden = true;
}
document.querySelectorAll("[data-pestana]").forEach((boton) => {
  boton.addEventListener("click", () => abrirPestana(boton.dataset.pestana));
});
// Viene de "Quiero ayudar" en la portada: al entrar abriremos la Comunidad AlertaPatas
if (paginaDeVuelta().includes("comunidad")) localStorage.setItem("quiere_comunidad", "1");

// Si la dirección acaba en #registro, abre directamente "Crear cuenta"
if (location.hash === "#registro") abrirPestana("registro");

// Viene de un botón de email que ya no funciona (caducado o ya usado): lo explicamos
const enlaceFallido = new URLSearchParams(location.search).get("enlace");
if (enlaceFallido) {
  mostrarAviso(aviso, "Ese botón del email ya no funciona: caduca al cabo de 1 hora y solo se puede usar una vez. " +
    "Si ya activaste tu cuenta, entra sin más. Si no, pide otro email aquí abajo " +
    "(«No me ha llegado el email de activación» o «He olvidado mi contraseña»).", "error");
}

// Si ya ha entrado antes, le llevamos directo a su cuenta
bd.auth.getSession().then(({ data }) => {
  if (data.session) location.href = paginaDeVuelta();
});

// Desactiva el botón mientras se espera la respuesta (evita dobles clics)
async function conBotonOcupado(formulario, tarea) {
  const boton = formulario.querySelector("button[type=submit]");
  boton.disabled = true;
  try { await tarea(); } finally { boton.disabled = false; }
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
      abrirPestana("registro-enviado");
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
