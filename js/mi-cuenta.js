/*
  mi-cuenta.js: lo que hace la página mi-cuenta.html
  1. Comprueba que la persona ha entrado (si no, la manda a entrar.html)
  2. Carga sus datos y sus mascotas
  3. Guarda, edita y borra fichas de mascotas
*/
const aviso = document.getElementById("aviso");
const formMascota = document.getElementById("form-mascota");
const formPerfil = document.getElementById("form-perfil");
const bloqueMascotas = document.getElementById("bloque-mascotas");
const bloqueBorrar = document.getElementById("bloque-borrar");
let mascotas = [];          // las mascotas cargadas de la base de datos
let editandoId = null;      // id de la mascota que se está editando (null = nueva)

const EMOJI = { perro: "🐶", gato: "🐱", otro: "🐾" };
// Los campos de la ficha (tienen el mismo nombre en el formulario y en la base de datos)
const CAMPOS_TEXTO = ["nombre", "especie", "raza", "fecha_nacimiento", "senas", "alergias",
  "veterinario_nombre", "veterinario_telefono", "dieta", "cuidados", "medicacion"];

// ---------- 1. ¿HA ENTRADO? ----------
async function empezar() {
  const { data } = await bd.auth.getSession();
  if (!data.session) {
    location.href = "entrar.html";
    return;
  }
  document.getElementById("panel").hidden = false;
  formPerfil.email.value = data.session.user.email;
  await Promise.all([cargarPerfil(), cargarMascotas()]);
}

// ---------- 2. TUS DATOS ----------
async function cargarPerfil() {
  const { data, error } = await bd.from("propietarios").select("nombre, telefono").single();
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  formPerfil.nombre.value = data.nombre || "";
  formPerfil.telefono.value = data.telefono || "";
  document.getElementById("saludo-nombre").textContent = (data.nombre || "") + " 👋";
}

formPerfil.addEventListener("submit", async (e) => {
  e.preventDefault();
  const { data: { user } } = await bd.auth.getUser();
  const { error } = await bd.from("propietarios")
    .update({ nombre: formPerfil.nombre.value.trim(), telefono: formPerfil.telefono.value.trim() || null })
    .eq("id", user.id);
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarAviso(aviso, "Tus datos se han guardado ✔");
  cargarPerfil();
});

// ---------- 3. LISTA DE MASCOTAS ----------
async function cargarMascotas() {
  const { data, error } = await bd.from("mascotas").select("*").order("creado_en");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mascotas = data;
  pintarMascotas();
}

function pintarMascotas() {
  const lista = document.getElementById("lista-mascotas");
  lista.innerHTML = "";
  document.getElementById("sin-mascotas").hidden = mascotas.length > 0;

  mascotas.forEach((m) => {
    // Creamos la tarjeta pieza a pieza con textContent: así nadie puede
    // colar código raro escribiéndolo en el nombre de su mascota.
    const tarjeta = document.createElement("article");
    tarjeta.className = "mascota" + (m.modo_perdida ? " mascota--perdida" : "");

    const icono = document.createElement("div");
    icono.className = "mascota__icono";
    icono.textContent = EMOJI[m.especie] || "🐾";

    const texto = document.createElement("div");
    const nombre = document.createElement("h3");
    nombre.textContent = m.nombre;
    const detalle = document.createElement("p");
    detalle.textContent = m.raza || "Sin raza indicada";
    texto.append(nombre, detalle);
    if (m.modo_perdida) {
      const insignia = document.createElement("span");
      insignia.className = "insignia";
      insignia.textContent = "🚨 Modo perdida";
      texto.append(insignia);
    }

    const editar = document.createElement("button");
    editar.className = "boton boton--pequeno boton--secundario";
    editar.textContent = "Editar";
    editar.addEventListener("click", () => abrirFicha(m));

    tarjeta.append(icono, texto, editar);
    lista.append(tarjeta);
  });
}

// ---------- 4. ABRIR / CERRAR LA FICHA ----------
function abrirFicha(mascota) {
  formMascota.reset();
  editandoId = mascota ? mascota.id : null;
  document.getElementById("titulo-ficha").textContent = mascota ? "Ficha de " + mascota.nombre : "Nueva mascota";
  document.getElementById("boton-borrar-mascota").hidden = !mascota;
  if (mascota) {
    CAMPOS_TEXTO.forEach((campo) => (formMascota[campo].value = mascota[campo] || ""));
    formMascota.modo_perdida.checked = mascota.modo_perdida;
  }
  bloqueMascotas.hidden = true;
  formPerfil.hidden = true;
  bloqueBorrar.hidden = true;
  formMascota.hidden = false;
  aviso.hidden = true;
  formMascota.scrollIntoView({ behavior: "smooth" });
}

function cerrarFicha() {
  formMascota.hidden = true;
  bloqueMascotas.hidden = false;
  formPerfil.hidden = false;
  bloqueBorrar.hidden = false;
  editandoId = null;
}

document.getElementById("boton-anadir").addEventListener("click", () => abrirFicha(null));
document.getElementById("boton-cancelar").addEventListener("click", cerrarFicha);

// ---------- 5. GUARDAR LA FICHA ----------
formMascota.addEventListener("submit", async (e) => {
  e.preventDefault();
  const ficha = {};
  CAMPOS_TEXTO.forEach((campo) => {
    const valor = formMascota[campo].value.trim();
    ficha[campo] = valor === "" ? null : valor; // vacío = sin dato
  });
  ficha.modo_perdida = formMascota.modo_perdida.checked;

  const boton = formMascota.querySelector("button[type=submit]");
  boton.disabled = true;
  const { error } = editandoId
    ? await bd.from("mascotas").update(ficha).eq("id", editandoId)
    : await bd.from("mascotas").insert(ficha);
  boton.disabled = false;

  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  cerrarFicha();
  mostrarAviso(aviso, "Ficha de " + ficha.nombre + " guardada ✔");
  cargarMascotas();
});

// ---------- 6. BORRAR UNA MASCOTA ----------
document.getElementById("boton-borrar-mascota").addEventListener("click", async () => {
  const m = mascotas.find((x) => x.id === editandoId);
  if (!confirm("¿Seguro que quieres borrar la ficha de " + m.nombre + "?")) return;
  const { error } = await bd.from("mascotas").delete().eq("id", editandoId);
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  cerrarFicha();
  mostrarAviso(aviso, "Ficha borrada.");
  cargarMascotas();
});

// ---------- 7. CERRAR SESIÓN ----------
document.getElementById("boton-salir").addEventListener("click", async () => {
  await bd.auth.signOut();
  location.href = "/";
});

// ---------- 8. BORRAR LA CUENTA ----------
document.getElementById("boton-borrar-cuenta").addEventListener("click", async () => {
  const respuesta = prompt("Esto borra tu cuenta y todas tus mascotas para siempre.\nEscribe BORRAR para confirmar:");
  if (respuesta !== "BORRAR") return;
  const { error } = await bd.rpc("borrar_mi_cuenta");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  await bd.auth.signOut();
  alert("Tu cuenta se ha borrado. ¡Gracias por haber usado AlertaPatas!");
  location.href = "/";
});

empezar();
