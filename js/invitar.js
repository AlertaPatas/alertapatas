/*
  invitar.js: «Invita a alguien» y «Danos tu opinión» (Ajustes de Mi cuenta) · SQL 23
  - Tu enlace es alertapatas.es/?r=TUCODIGO. Quien entra por él queda guardado en su aparato
    (js/app.js) y, al crear su cuenta y entrar, se apunta quién le invitó (apuntarInvitacion).
  - No hay ningún premio por invitar: el modelo comercial está sin decidir.
  - Reseñas: cuando exista el perfil público de AlertaPatas, poner su enlace en ENLACE_RESENAS
    y aparece el bloque. Mientras esté vacío, no se ve nada.
*/
const ENLACE_RESENAS = "";   // p. ej. el enlace «Pedir reseñas» de tu Perfil de Empresa de Google

async function apuntarInvitacion() {
  let codigo = null;
  try { codigo = localStorage.getItem("alertapatas-invitado-por"); } catch (e) { /* sin acceso */ }
  if (codigo) {
    // Si no ha llegado al servidor, se conserva para la próxima vez que entre
    try { if ((await bd.rpc("apuntar_invitacion", { p_codigo: codigo })).error) return; } catch (e) { return; }
    try { localStorage.removeItem("alertapatas-invitado-por"); } catch (e) { /* nada */ }
  }
}

async function cargarInvitaciones() {
  const { data } = await bd.rpc("mis_invitaciones");
  if (!data) return;
  const enlace = location.origin + "/?r=" + data.codigo;
  document.getElementById("enlace-invitar").textContent = enlace.replace(/^https?:\/\//, "");
  document.getElementById("boton-invitar").onclick = () => compartirEnlace(enlace);
  document.getElementById("nota-invitar").textContent = "Comparte AlertaPatas con quien tenga mascotas.";
  const resumen = document.getElementById("resumen-invitar");
  resumen.hidden = !data.invitadas;
  resumen.textContent = (data.invitadas === 1 ? "1 persona ha llegado" : data.invitadas + " personas han llegado") + " con tu enlace.";
}

async function compartirEnlace(enlace) {
  const texto = "Yo ya tengo el plan de emergencia de mis mascotas en AlertaPatas: si me pasa algo, no se quedan solas. Haz el tuyo:";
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
