/*
  propietarios.js: varios propietarios por mascota (SQL 21), dentro de la ficha de cada mascota.
    · Lista de propietarios (quien la creó y los demás)
    · «Enviar invitación»: a un correo. Le avisamos por email y en su cuenta, y solo puede aceptarla
      quien entra con ese correo confirmado (SQL 74).
    · «Crear un enlace»: propietario.html?c=CODIGO para mandar por WhatsApp o copiarlo. Vale una vez,
      pero para cualquiera que lo tenga.
    · cargarNovedades(): invitaciones que te han enviado y accesos que han cambiado, en «Plan».
    · «Quitarla de mi cuenta»: la mascota sigue para los demás.
  idsCompartidas() lo usan js/mi-cuenta.js y js/confianza.js para saber qué mascotas son tuyas
  aunque no las creases tú.
*/
let compartidasPromesa = null;

// Ids de las mascotas de las que eres propietario sin ser quien las creó
function idsCompartidas() {
  if (!compartidasPromesa) {
    // Compartir solo una consulta en curso. Nunca guardar una lista vacía por error
    // ni reutilizar indefinidamente permisos que pueden haber cambiado en otra cuenta.
    const consulta = Promise.resolve(bd.from("mascota_propietarios").select("mascota_id").eq("usuario_id", usuarioId))
      .then(({ data, error }) => {
        if (error || !Array.isArray(data)) throw error || Error("No hemos podido cargar las mascotas compartidas");
        return data.map(x => x.mascota_id);
      })
      .finally(() => { if (compartidasPromesa === consulta) compartidasPromesa = null; });
    compartidasPromesa = consulta;
  }
  return compartidasPromesa;
}

async function pintarPropietarios(mascota) {
  const turno = aperturaFicha;
  const grupo = document.getElementById("ficha-propietarios");
  delete grupo.dataset.personas;
  grupo.hidden = !mascota;   // una mascota nueva aún no se puede compartir
  document.getElementById("invitar-propietario-botones").hidden = true;
  document.getElementById("invitar-propietario").hidden = !mascota || mascota.propietario_id !== usuarioId;
  document.getElementById("invitar-propietario-email").value = "";
  document.getElementById("lista-invitaciones-propietario").hidden = true;
  if (!mascota) return;

  const lista = document.getElementById("lista-propietarios");
  const dejar = document.getElementById("boton-dejar-mascota");
  dejar.hidden = true;
  dejar.onclick = null;
  lista.innerHTML = "";
  const { data: otros, error: errorOtros } = await bd.from("mascota_propietarios").select("usuario_id").eq("mascota_id", mascota.id).order("creado_en");
  const nombres = errorOtros ? null
    : await personasRelacionadas([mascota.propietario_id, ...(otros || []).map((o) => o.usuario_id)]).catch(() => null);   // js/conexion.js
  if (turno !== aperturaFicha) return;
  if (!nombres) {
    const li = document.createElement("li");
    li.textContent = "No hemos podido cargar las personas que comparten esta ficha.";
    lista.append(li);
    return;
  }
  grupo.dataset.personas = 1 + (otros || []).length;
  if (typeof pintarResumenFicha === "function") pintarResumenFicha();   // js/resumen-cuenta.js
  const personas = [mascota.propietario_id, ...(otros || []).map((o) => o.usuario_id)]
    .map((id) => ({ id, nombre: nombres.get(id)?.nombre || "" }));
  personas.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = p.id === usuarioId ? "Tú" : p.nombre || "Sin nombre";
    if (mascota.propietario_id === usuarioId && p.id !== usuarioId) {
      const quitar = document.createElement("button");
      quitar.type = "button";
      quitar.className = "enlace enlace--peligro";
      quitar.textContent = "Quitar acceso";
      quitar.addEventListener("click", async () => {
        if (!confirm("¿Quitar el acceso de " + (p.nombre || "esta persona") + " a " + mascota.nombre + "? Sus contactos dejarán de cuidarla por esta persona. Avisaremos a quien pierda el acceso.")) return;
        quitar.disabled = true;
        const {error} = await bd.rpc("quitar_copropietario_v2", {p_mascota: mascota.id, p_usuario: p.id});
        quitar.disabled = false;
        if (error) return mostrarAviso(aviso, traducirError(error), "error");
        await plegarAlBorrar(li);   // js/conexion.js
        if (turno === aperturaFicha) await pintarPropietarios(mascota);
      });
      li.append(quitar);
    }
    lista.append(li);
  });

  // Quitarla de mi cuenta: solo si hay alguien más (si no, se borra la mascota)
  dejar.hidden = personas.length < 2;
  dejar.onclick = () => dejarMascota(mascota);
  if (mascota.propietario_id === usuarioId) await pintarInvitacionesPropietario(mascota, turno);
}

async function pintarInvitacionesPropietario(mascota, turno = aperturaFicha) {
  const panel = document.getElementById("lista-invitaciones-propietario");
  const {data, error} = await bd.rpc("invitaciones_de_mascota_v2", {p_mascota: mascota.id});
  if (turno !== aperturaFicha) return;
  panel.replaceChildren();
  if (error) {
    panel.hidden = false;
    const avisoLista = document.createElement("p");
    avisoLista.textContent = "No hemos podido cargar las invitaciones pendientes.";
    panel.append(avisoLista);
    return;
  }
  const invitaciones = data || [];
  panel.hidden = invitaciones.length === 0;
  if (panel.hidden) return;
  const titulo = document.createElement("strong");
  titulo.textContent = "Invitaciones enviadas";
  panel.append(titulo);
  invitaciones.forEach(i => {
    const fila = document.createElement("div");
    fila.className = "invitacion-pendiente";
    const fecha = document.createElement("span");
    const para = document.createElement("strong");
    para.textContent = i.para || "Enlace";
    const estado = document.createElement("small");
    estado.textContent = i.estado === "rechazada" ? "No la ha aceptado" : i.estado === "caducada" ? "Ha caducado"
      : "Caduca el " + new Date(i.caduca_en).toLocaleDateString(document.documentElement.lang || "es");
    fecha.append(para, " · ", estado);
    fila.append(fecha);
    panel.append(fila);
    if (i.estado !== "pendiente") return;
    const anular = document.createElement("button");
    anular.type = "button";
    anular.className = "enlace enlace--peligro";
    anular.textContent = "Anular invitación";
    anular.addEventListener("click", async () => {
      if (!confirm("¿Anular esta invitación? El enlace dejará de funcionar.")) return;
      anular.disabled = true;
      const {error} = await bd.rpc("anular_invitacion_propietario_v2",{p_mascota:mascota.id,p_codigo:i.codigo});
      anular.disabled = false;
      if (error) return mostrarAviso(aviso, traducirError(error), "error");
      document.getElementById("invitar-propietario-botones").hidden = true;
      await plegarAlBorrar(fila);   // js/conexion.js
      if (turno === aperturaFicha) await pintarInvitacionesPropietario(mascota,turno);
    });
    fila.append(anular);
  });
}

// Invitación a un correo: la envía la base de datos
const campoInvitarPropietario = document.getElementById("invitar-propietario-email");
const botonInvitarPropietario = document.getElementById("boton-invitar-propietario");
async function invitarPropietarioPorEmail() {
  const mascota = mascotas.find((m) => m.id === editandoId);   // js/mi-cuenta.js
  const email = campoInvitarPropietario.value.trim();
  if (!mascota || mascota.propietario_id !== usuarioId || botonInvitarPropietario.disabled) return;
  if (!email || !campoInvitarPropietario.checkValidity()) {
    campoInvitarPropietario.focus();
    return mostrarAviso(aviso, traducirError({ message: "EMAIL_NO_VALIDO" }), "error");
  }
  const turno = aperturaFicha;
  botonInvitarPropietario.disabled = true;
  let error;
  try { ({ error } = await bd.rpc("invitar_propietario_v2", { p_mascota: mascota.id, p_email: email })); }
  catch (fallo) { error = fallo; }
  botonInvitarPropietario.disabled = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarAviso(aviso, "Invitación enviada. La verá en su correo y, si ya tiene cuenta, al entrar.");
  if (turno !== aperturaFicha) return;
  campoInvitarPropietario.value = "";
  await pintarInvitacionesPropietario(mascota, turno);
}
botonInvitarPropietario.addEventListener("click", invitarPropietarioPorEmail);
campoInvitarPropietario.addEventListener("keydown", (e) => {   // Intro envía la invitación, no la ficha
  if (e.key !== "Enter") return;
  e.preventDefault();
  invitarPropietarioPorEmail();
});

document.getElementById("boton-enlace-propietario").addEventListener("click", async (e) => {
  if (!editandoId) return;   // js/mi-cuenta.js
  const boton = e.currentTarget;
  const turno = aperturaFicha;
  const mascota = mascotas.find((m) => m.id === editandoId);
  if (!mascota || mascota.propietario_id !== usuarioId) return;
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
  const copiar = document.createElement("button");
  copiar.type = "button";
  copiar.className = "boton boton--pequeno boton--secundario i i-copiar";
  copiar.textContent = "Copiar enlace";
  copiar.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(enlace); copiar.textContent = "Copiado"; }
    catch { prompt("Copia este enlace:", enlace); }
  });
  const advertencia = document.createElement("p");
  advertencia.className = "grupo__nota nota-visible";
  advertencia.textContent = "Quien abra primero este enlace podrá ver y cambiar la ficha. Mándalo solo a esa persona.";
  caja.append(advertencia, whatsapp, copiar);
  caja.hidden = false;
  await pintarInvitacionesPropietario(mascota, turno);
});

async function dejarMascota(mascota) {
  if (!confirm("¿Quitar a " + mascota.nombre + " de tu cuenta? La ficha seguirá en las cuentas de las demás personas. Perderás el acceso y tus contactos dejarán de tenerlo por ti.")) return;
  const { error } = await bd.rpc("dejar_mascota", { p_mascota: mascota.id });
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  compartidasPromesa = null;
  cerrarFicha();   // js/mi-cuenta.js
  mostrarAviso(aviso, mascota.nombre + " ya no está en tu cuenta. Sigue en la de las demás personas.");
  await plegarMascota(mascota.id);   // js/mi-cuenta.js
  cargarMascotas();
}

// ---------- En «Plan»: invitaciones que te han enviado y accesos que han cambiado (SQL 74) ----------
const TEXTO_NOVEDAD = {
  acceso_retirado: (n) => ["Ya no compartes a " + n.mascota, "Su titular ha retirado tu acceso a la ficha."],
  contacto_retirado: (n) => ["Ya no cuidas de " + n.mascota, "Quien te lo pidió ya no comparte su ficha."],
  copropietario_nuevo: (n) => [(n.persona || "Otra persona") + " ya comparte a " + n.mascota + " contigo", ""],
  copropietario_fuera: (n) => [(n.persona || "Otra persona") + " ya no comparte a " + n.mascota, "La ficha sigue en tu cuenta."],
};
async function cargarNovedades() {
  const zona = document.getElementById("novedades-cuenta");
  let invitaciones, novedades;
  try { [invitaciones, novedades] = await Promise.all([bd.rpc("mis_invitaciones_propietario_v2"), bd.rpc("mis_novedades_v2")]); }
  catch { return; }
  if (invitaciones.error || novedades.error) return;
  // crear() y mostrarAviso(): js/confianza.js y js/conexion.js
  const caja = (etiqueta, titulo, texto, botones, clase) => {
    const c = crear("section", clase);
    c.append(crear("p", "alerta-cabecera__etiqueta", etiqueta), crear("h2", "", titulo));
    if (texto) c.append(crear("p", "", texto));
    const acciones = crear("div", "encargo__acciones");
    botones.forEach(([nombre, estilo, hacer]) => {
      const b = crear("button", estilo, nombre);
      b.type = "button";
      b.addEventListener("click", async () => {
        const todos = [...acciones.children];
        todos.forEach((x) => (x.disabled = true));
        try { await hacer(); await plegarAlBorrar(c); /* js/conexion.js */ } catch (error) { mostrarAviso(aviso, traducirError(error), "error"); }
        await cargarNovedades();
        todos.forEach((x) => (x.disabled = false));
      });
      acciones.append(b);
    });
    c.append(acciones);
    return c;
  };
  const llamar = async (nombre, datos) => { const { error } = await bd.rpc(nombre, datos); if (error) throw error; };
  zona.replaceChildren(
    ...(invitaciones.data || []).map((i) => caja("Invitación", i.invita + " te invita a compartir a " + i.mascota,
      "Podrás ver y cambiar su ficha, y elegir tus contactos para cuidarla.", [
        ["Aceptar", "boton", async () => {
          await llamar("aceptar_invitacion_propietario", { p_codigo: i.codigo });
          mostrarAviso(aviso, i.mascota + " ya está en tu cuenta.");
          await cargarMascotas();
        }],
        ["No, gracias", "boton boton--secundario", () => llamar("rechazar_invitacion_propietario_v2", { p_codigo: i.codigo })],
      ], "encargo")),
    ...(novedades.data || []).filter((n) => TEXTO_NOVEDAD[n.clase]).map((n) => caja("Novedad", ...TEXTO_NOVEDAD[n.clase](n),
      [["Entendido", "boton boton--secundario", () => llamar("ver_novedad_v2", { p_id: n.id })]], "encargo novedad")));
  zona.hidden = !zona.children.length;
}
