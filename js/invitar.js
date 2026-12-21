/*
  invitar.js: «Invita a alguien» y «Danos tu opinión» (Ajustes de Mi cuenta) · SQL 23
  - Tu enlace es alertapatas.es/?r=TUCODIGO. Quien entra por él queda guardado en su aparato
    (js/app.js) y, al crear su cuenta y entrar, se apunta quién le invitó (apuntarInvitacion).
  - Cuando la persona invitada tiene su plan listo, la base de datos comprueba que de verdad
    tiene mascota y un contacto que ha aceptado, y da los meses gratis a las dos.
  - Reseñas: cuando exista el perfil público de AlertaPatas, poner su enlace en ENLACE_RESENAS
    y aparece el bloque. Mientras esté vacío, no se ve nada.
*/
const ENLACE_RESENAS = "";   // p. ej. el enlace «Pedir reseñas» de tu Perfil de Empresa de Google
let premioRevisado = false;
let invitacionApuntada = false, premioPendiente = false;   // primero se apunta quién invitó, luego el premio

async function apuntarInvitacion() {
  let codigo = null;
  try { codigo = localStorage.getItem("alertapatas-invitado-por"); } catch (e) { /* sin acceso */ }
  if (codigo) {
    await bd.rpc("apuntar_invitacion", { p_codigo: codigo });
    try { localStorage.removeItem("alertapatas-invitado-por"); } catch (e) { /* nada */ }
  }
  invitacionApuntada = true;
  if (premioPendiente) revisarPremioInvitacion();
}

// Se llama desde «Tu plan» (js/plan.js) cuando el plan está listo. Una vez por visita.
async function revisarPremioInvitacion() {
  if (!invitacionApuntada) { premioPendiente = true; return; }
  if (premioRevisado) return;
  premioRevisado = true;
  const { data } = await bd.rpc("revisar_premio_invitacion");
  if (data > 0) {
    mostrarAviso(aviso, "¡Tu plan está listo! Por venir con una invitación, ganáis " +
      (data === 1 ? "1 mes" : data + " meses") + " gratis de suscripción tú y quien te invitó.");
    cargarInvitaciones();
  }
}

async function cargarInvitaciones() {
  const { data } = await bd.rpc("mis_invitaciones");
  if (!data) return;
  const enlace = location.origin + "/?r=" + data.codigo;
  document.getElementById("enlace-invitar").textContent = enlace.replace(/^https?:\/\//, "");
  document.getElementById("boton-invitar").onclick = () => compartirEnlace(enlace);
  const meses = Number(data.meses_premio);
  document.getElementById("nota-invitar").textContent = meses > 0
    ? "Cuando la persona que invites tenga su plan listo, las dos ganáis " + (meses === 1 ? "1 mes" : meses + " meses") + " gratis de suscripción."
    : "Comparte AlertaPatas con quien tenga mascotas.";
  const resumen = document.getElementById("resumen-invitar");
  resumen.hidden = !data.invitadas;
  resumen.textContent = (data.invitadas === 1 ? "1 persona ha llegado" : data.invitadas + " personas han llegado") +
    " con tu enlace" + (data.meses_ganados ? ". Llevas " + (data.meses_ganados === 1 ? "1 mes ganado" : data.meses_ganados + " meses ganados") + "." : ".");
}

async function compartirEnlace(enlace) {
  const texto = "Yo ya tengo el plan de emergencia de mis mascotas en AlertaPatas: si me pasa algo, no se quedan solas. Hazlo en 5 minutos:";
  if (navigator.share) {
    try { await navigator.share({ title: "AlertaPatas", text: texto, url: enlace }); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  try {
    await navigator.clipboard.writeText(texto + " " + enlace);
    mostrarAviso(aviso, "Enlace copiado. Pégalo en un mensaje para quien quieras.");
  } catch (e) {
    mostrarAviso(aviso, "Copia este enlace: " + enlace);
  }
}

if (ENLACE_RESENAS) {
  const bloque = document.getElementById("bloque-resenas");
  document.getElementById("boton-resena").href = ENLACE_RESENAS;
  bloque.hidden = false;
}
