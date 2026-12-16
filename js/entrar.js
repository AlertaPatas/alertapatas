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
    boton.classList.toggle("activa", boton.dataset.pestana === nombre);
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
      location.href = paginaDeVuelta(); // si no hace falta confirmar el email
    } else {
      f.reset();
      mostrarAviso(aviso, "¡Casi está! Te hemos enviado un email. Pulsa el enlace que contiene para activar tu cuenta (mira también en spam).");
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
