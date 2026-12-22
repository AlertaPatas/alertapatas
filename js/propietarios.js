/*
  propietarios.js: varios propietarios por mascota (SQL 21), dentro de la ficha de cada mascota.
    · Lista de propietarios (quien la creó y los demás)
    · «Invitar a alguien más»: crea un enlace propietario.html?c=CODIGO para mandar por
      WhatsApp, email o copiarlo. Quien lo abre entra (o crea su cuenta) y se une.
    · «Quitarla de mi cuenta»: la mascota sigue para los demás.
  idsCompartidas() lo usan js/mi-cuenta.js y js/confianza.js para saber qué mascotas son tuyas
  aunque no las creases tú.
*/
let compartidasPromesa = null;

// Ids de las mascotas de las que eres propietario sin ser quien las creó
function idsCompartidas() {
  if (!compartidasPromesa) {
    compartidasPromesa = bd.from("mascota_propietarios").select("mascota_id").eq("usuario_id", usuarioId)
      .then(({ data }) => (data || []).map((x) => x.mascota_id));
  }
  return compartidasPromesa;
}

async function pintarPropietarios(mascota) {
  const turno = aperturaFicha;
  const grupo = document.getElementById("ficha-propietarios");
  grupo.hidden = !mascota;   // una mascota nueva aún no se puede compartir
  document.getElementById("invitar-propietario-botones").hidden = true;
  if (!mascota) return;

  const lista = document.getElementById("lista-propietarios");
  const dejar = document.getElementById("boton-dejar-mascota");
  dejar.hidden = true;
  dejar.onclick = null;
  lista.innerHTML = "";
  const [{ data: otros }, { data: titular }] = await Promise.all([
    bd.from("mascota_propietarios").select("usuario_id, propietarios(nombre)").eq("mascota_id", mascota.id).order("creado_en"),
    bd.from("propietarios").select("id, nombre").eq("id", mascota.propietario_id).maybeSingle(),
  ]);
  if (turno !== aperturaFicha) return;
  const personas = [{ id: mascota.propietario_id, nombre: titular ? titular.nombre : "" },
    ...(otros || []).map((o) => ({ id: o.usuario_id, nombre: o.propietarios ? o.propietarios.nombre : "" }))];
  personas.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = p.id === usuarioId ? "Tú" : p.nombre || "Sin nombre";
    lista.append(li);
  });

  // Quitarla de mi cuenta: solo si hay alguien más (si no, se borra la mascota)
  dejar.hidden = personas.length < 2;
  dejar.onclick = () => dejarMascota(mascota);
}

document.getElementById("boton-invitar-propietario").addEventListener("click", async (e) => {
  if (!editandoId) return;   // js/mi-cuenta.js
  const boton = e.currentTarget;
  const turno = aperturaFicha;
  const mascota = mascotas.find((m) => m.id === editandoId);
  boton.disabled = true;
  const { data, error } = await bd.from("invitaciones_propietario")
    .insert({ mascota_id: editandoId, nombre: "Propietario" }).select("codigo").single();
  boton.disabled = false;
  if (turno !== aperturaFicha) return;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");

  const enlace = location.origin + "/propietario.html?c=" + data.codigo;
  const texto = "¡Hola! Te invito a compartir a " + mascota.nombre + " conmigo en AlertaPatas. " +
    "Así los dos podremos tener al día su ficha y su plan de emergencia: " + enlace;
  const caja = document.getElementById("invitar-propietario-botones");
  caja.innerHTML = "";
  const whatsapp = document.createElement("a");
  whatsapp.className = "boton boton--pequeno boton--whatsapp i i-whatsapp";
  whatsapp.href = "https://wa.me/?text=" + encodeURIComponent(texto);
  whatsapp.target = "_blank"; whatsapp.rel = "noopener";
  whatsapp.textContent = "Enviar por WhatsApp";
  const email = document.createElement("a");
  email.className = "boton boton--pequeno boton--secundario i i-email";
  email.href = "mailto:?subject=" + encodeURIComponent("Te invito a compartir a " + mascota.nombre + " en AlertaPatas") +
    "&body=" + encodeURIComponent(texto);
  email.textContent = "Enviar por email";
  const copiar = document.createElement("button");
  copiar.type = "button";
  copiar.className = "boton boton--pequeno boton--secundario i i-copiar";
  copiar.textContent = "Copiar enlace";
  copiar.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(enlace); copiar.textContent = "Copiado"; }
    catch { prompt("Copia este enlace:", enlace); }
  });
  caja.append(whatsapp, email, copiar);
  caja.hidden = false;
});

async function dejarMascota(mascota) {
  const { error } = await bd.rpc("dejar_mascota", { p_mascota: mascota.id });
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  compartidasPromesa = null;
  cerrarFicha();   // js/mi-cuenta.js
  mostrarAviso(aviso, mascota.nombre + " ya no está en tu cuenta. Sigue en la de las demás personas.");
  cargarMascotas();
}
