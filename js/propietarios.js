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
  grupo.hidden = !mascota;   // una mascota nueva aún no se puede compartir
  document.getElementById("invitar-propietario-botones").hidden = true;
  document.getElementById("boton-invitar-propietario").hidden = !mascota || mascota.propietario_id !== usuarioId;
  document.getElementById("lista-invitaciones-propietario").hidden = true;
  if (!mascota) return;

  const lista = document.getElementById("lista-propietarios");
  const dejar = document.getElementById("boton-dejar-mascota");
  dejar.hidden = true;
  dejar.onclick = null;
  lista.innerHTML = "";
  const [{ data: otros, error: errorOtros }, { data: titular, error: errorTitular }] = await Promise.all([
    bd.from("mascota_propietarios").select("usuario_id, propietarios(nombre)").eq("mascota_id", mascota.id).order("creado_en"),
    bd.from("propietarios").select("id, nombre").eq("id", mascota.propietario_id).maybeSingle(),
  ]);
  if (turno !== aperturaFicha) return;
  if (errorOtros || errorTitular) {
    const li = document.createElement("li");
    li.textContent = "No hemos podido cargar las personas que comparten esta ficha.";
    lista.append(li);
    return;
  }
  const personas = [{ id: mascota.propietario_id, nombre: titular ? titular.nombre : "" },
    ...(otros || []).map((o) => ({ id: o.usuario_id, nombre: o.propietarios ? o.propietarios.nombre : "" }))];
  personas.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = p.id === usuarioId ? "Tú" : p.nombre || "Sin nombre";
    if (mascota.propietario_id === usuarioId && p.id !== usuarioId) {
      const quitar = document.createElement("button");
      quitar.type = "button";
      quitar.className = "enlace enlace--peligro";
      quitar.textContent = "Quitar acceso";
      quitar.addEventListener("click", async () => {
        if (!confirm("¿Quitar el acceso de " + (p.nombre || "esta persona") + " a " + mascota.nombre + "? Sus contactos dejarán de tener acceso por esta persona.")) return;
        quitar.disabled = true;
        const {error} = await bd.rpc("quitar_copropietario_v2", {p_mascota: mascota.id, p_usuario: p.id});
        quitar.disabled = false;
        if (error) return mostrarAviso(aviso, traducirError(error), "error");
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
  const {data, error} = await bd.from("invitaciones_propietario")
    .select("codigo,creado_en").eq("mascota_id", mascota.id).is("aceptada_en", null).order("creado_en", {ascending:false});
  if (turno !== aperturaFicha) return;
  panel.replaceChildren();
  if (error) {
    panel.hidden = false;
    const avisoLista = document.createElement("p");
    avisoLista.textContent = "No hemos podido cargar las invitaciones pendientes.";
    panel.append(avisoLista);
    return;
  }
  const pendientes = (data || []).filter(i => Date.parse(i.creado_en) + 7*86400000 > Date.now());
  panel.hidden = pendientes.length === 0;
  if (panel.hidden) return;
  const titulo = document.createElement("strong");
  titulo.textContent = "Invitaciones pendientes";
  panel.append(titulo);
  pendientes.forEach(i => {
    const fila = document.createElement("div");
    fila.className = "invitacion-pendiente";
    const fecha = document.createElement("span");
    fecha.textContent = "Caduca el " + new Date(Date.parse(i.creado_en)+7*86400000).toLocaleDateString(document.documentElement.lang || "es");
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
      if (turno === aperturaFicha) await pintarInvitacionesPropietario(mascota,turno);
    });
    fila.append(fecha,anular);
    panel.append(fila);
  });
}

document.getElementById("boton-invitar-propietario").addEventListener("click", async (e) => {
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
  await pintarInvitacionesPropietario(mascota, turno);
});

async function dejarMascota(mascota) {
  if (!confirm("¿Quitar a " + mascota.nombre + " de tu cuenta? La ficha seguirá en las cuentas de las demás personas. Perderás el acceso y tus contactos dejarán de tenerlo por ti.")) return;
  const { error } = await bd.rpc("dejar_mascota", { p_mascota: mascota.id });
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  compartidasPromesa = null;
  cerrarFicha();   // js/mi-cuenta.js
  mostrarAviso(aviso, mascota.nombre + " ya no está en tu cuenta. Sigue en la de las demás personas.");
  cargarMascotas();
}
