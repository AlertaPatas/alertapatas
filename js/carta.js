/*
  carta.js: una carta por mascota, para quien la cuide si te pasa algo (SQL 82).
  Se escribe desde su ficha. No sale en ningún QR: el contacto la lee en alerta.html,
  en una emergencia real y solo cuando ha aceptado cuidar de esa mascota.
*/
const ventanaCarta = document.getElementById("ventana-carta"), formCarta = document.getElementById("form-carta");
const avisoCarta = document.getElementById("carta-aviso"), estadoCarta = document.getElementById("carta-estado");
const botonCarta = document.getElementById("boton-carta"), botonCartaPdf = document.getElementById("boton-carta-pdf");
let carta = null;                  // { mascota, texto, actualizada_en } de la ficha abierta
let turnoCarta = 0, guardandoCarta = false;

async function cargarCarta(mascota) {   // la llama abrirFicha (js/mi-cuenta.js)
  const turno = ++turnoCarta;
  carta = null;
  botonCarta.disabled = true;
  botonCartaPdf.hidden = true;
  botonCarta.textContent = "Escribir su carta";
  estadoCarta.textContent = mascota ? "Comprobando si tiene carta…" : "Guarda primero su ficha y vuelve aquí para escribirla.";
  if (!mascota) return;
  try {
    const { data, error } = await bd.from("cartas_v2").select("texto, actualizada_en, autor_id").eq("mascota_id", mascota.id).maybeSingle();
    if (turno !== turnoCarta) return;
    if (error) throw error;
    carta = { mascota, texto: data?.texto || "", actualizada_en: data?.actualizada_en || null, mia: data?.autor_id === usuarioId };
    pintarCarta();
  } catch {
    if (turno === turnoCarta) estadoCarta.textContent = "No hemos podido comprobar su carta. Cierra la ficha y vuelve a abrirla.";
  }
}
function pintarCarta() {
  const hay = !!carta.texto;
  botonCarta.disabled = false;
  botonCarta.textContent = hay ? "Leer o cambiar la carta" : "Escribir su carta";
  botonCartaPdf.hidden = !hay;
  estadoCarta.textContent = hay ? "Escrita el " + fechaCarta(carta.actualizada_en) : "Aún no tiene carta.";
  ponerCartaEnKit(carta);
  if (typeof pintarResumenCarta === "function") pintarResumenCarta();   // js/resumen-cuenta.js
}
function pintarQuedan() {
  const quedan = 6000 - formCarta.texto.value.length, nota = document.getElementById("carta-quedan");
  nota.hidden = quedan > 500;
  nota.textContent = nota.hidden ? "" : "Te quedan " + quedan + " letras.";
}
formCarta.texto.addEventListener("input", pintarQuedan);

botonCarta.addEventListener("click", () => {
  if (!carta || ventanaCarta.open) return;
  const { mascota } = carta;
  document.getElementById("carta-titulo").textContent = "Una carta para quien cuide de " + mascota.nombre;
  document.getElementById("carta-quien-lee").textContent = "Tu contacto de confianza solo la leerá si te pasa algo y acepta cuidar de " + mascota.nombre + ". No sale en ningún QR. Si compartes su ficha con tu familia, también pueden leerla y cambiarla.";
  formCarta.texto.value = carta.texto;
  formCarta.querySelector(".carta-ideas").open = !carta.texto;
  document.getElementById("carta-eliminar").hidden = !carta.texto;
  avisoCarta.hidden = true;
  pintarQuedan();
  cambiosGuardados(formCarta);   // js/app.js
  ventanaCarta.showModal();
  if (carta.texto) formCarta.texto.setSelectionRange(0, 0);
});
document.getElementById("carta-cancelar").addEventListener("click", () => ventanaCarta.close());
// La tecla Esc pasa por «Cancelar», que avisa si hay algo sin guardar
ventanaCarta.addEventListener("cancel", e => {
  e.preventDefault();
  if (!guardandoCarta) document.getElementById("carta-cancelar").click();
});

async function guardarCarta(texto) {
  if (guardandoCarta || !carta) return;
  const abierta = carta, botones = [...formCarta.querySelectorAll("button")];
  guardandoCarta = true;
  botones.forEach(b => b.disabled = true);
  formCarta.texto.readOnly = true;
  avisoCarta.hidden = true;
  try {
    const { data, error } = await bd.rpc("guardar_carta_v2", { p_mascota: abierta.mascota.id, p_texto: texto, p_version: abierta.actualizada_en });
    if (error || (texto && !data)) throw error || Error();
    Object.assign(abierta, { texto, actualizada_en: data || null, mia: true });
    cambiosGuardados(formCarta);
    ventanaCarta.close();
    if (carta === abierta) pintarCarta();
    mostrarAviso(aviso, texto ? "Carta guardada." : "Carta eliminada.");
  } catch (error) {
    mostrarAviso(avisoCarta, traducirError(error), "error");
  } finally {
    guardandoCarta = false;
    botones.forEach(b => b.disabled = false);
    formCarta.texto.readOnly = false;
  }
}
formCarta.addEventListener("submit", e => {
  e.preventDefault();
  const texto = formCarta.texto.value.trim();
  if (!texto) return mostrarAviso(avisoCarta, carta?.texto ? "La carta está vacía. Si ya no la quieres, pulsa «Eliminar carta»." : "Escribe algo antes de guardar.", "error");
  guardarCarta(texto);
});
document.getElementById("carta-eliminar").addEventListener("click", () => {
  if (carta && confirm("¿Eliminar la carta de " + carta.mascota.nombre + "? No se puede deshacer.")) guardarCarta("");
});

botonCartaPdf.addEventListener("click", async () => {
  if (!carta?.texto) return;
  const { mascota, texto, actualizada_en, mia } = carta;
  botonCartaPdf.disabled = true;
  try {
    const perfil = fotoDePerfil(mascota.fotos);   // js/especies.js
    const enlacesFotos = perfil ? await enlacesDeFotos([perfil.ruta]).catch(() => ({})) : {};
    await pdfCarta({ mascota, texto, fecha: actualizada_en, firma: mia ? formPerfil.nombre.value.trim() : "", enlacesFotos });   // js/pdf-plan.js
  } catch { mostrarAviso(aviso, "No hemos podido generar el PDF. Inténtalo de nuevo.", "error"); }
  finally { botonCartaPdf.disabled = false; }
});

// ---------- Las cartas en Kit, «Extras»: una fila por mascota. Se escriben en la misma ventana que desde la ficha ----------
let cartasKit = new Map();         // mascota → cuándo se escribió (null: sin carta)
function ponerCartaEnKit({ mascota, texto, actualizada_en }) {
  cartasKit.set(mascota.id, texto ? actualizada_en : null);
  pintarCartasKit();
}
function pintarCartasKit(fallo = false) {
  const caja = document.getElementById("kit-cartas"), abiertas = new Set([...caja.children].filter(f => f.open).map(f => f.dataset.producto));
  caja.replaceChildren(...mascotas.map(m => {
    const escrita = cartasKit.get(m.id), sabida = cartasKit.has(m.id);
    const { fila, enlaces, dibujo } = filaKit({ clave: "carta-" + m.id, cara: emojiDeEspecie(m.especie), nombre: m.nombre, clase: escrita ? "si" : "",
      estado: escrita ? "Escrita el " + fechaCarta(escrita) : sabida ? "Sin escribir" : fallo ? "No hemos podido comprobar su carta" : "Comprobando si tiene carta…", abierta: abiertas.has("carta-" + m.id) });
    if (m.fotos?.length) ponerCaraPlaca(dibujo, m);
    // Se lee siempre antes de abrirla: puede haberla cambiado otra persona de la familia
    const con = boton => async e => {
      const pulsado = e.currentTarget;
      pulsado.disabled = true;
      await cargarCarta(m);
      pulsado.disabled = false;
      if (carta?.mascota === m) boton.click(); else mostrarAviso(aviso, "No hemos podido comprobar su carta. Inténtalo de nuevo.", "error");
    };
    const abrir = document.createElement("button"), acciones = document.createElement("div");
    abrir.type = "button"; acciones.className = "kit-acciones";
    if (escrita) {
      const pdf = document.createElement("button");
      pdf.type = "button"; pdf.className = "boton i i-documento"; pdf.textContent = "Descargar carta (PDF)";
      pdf.addEventListener("click", con(botonCartaPdf));
      abrir.className = "enlace"; abrir.textContent = "Leer o cambiar la carta";
      acciones.append(pdf); enlaces.append(abrir); enlaces.before(acciones);
    } else {
      abrir.className = "boton"; abrir.textContent = "Escribir su carta";
      acciones.append(abrir); enlaces.replaceWith(acciones);
    }
    abrir.addEventListener("click", con(botonCarta));
    return fila;
  }));
}
document.getElementById("kit-carta").addEventListener("toggle", async e => {
  if (!e.target.open || e.target.id !== "kit-carta") return;
  pintarCartasKit();
  const cuenta = usuarioId;
  try {
    const { data, error } = await bd.from("cartas_v2").select("mascota_id, actualizada_en").in("mascota_id", mascotas.map(m => m.id));
    if (error) throw error;
    if (cuenta !== usuarioId) return;
    cartasKit = new Map(mascotas.map(m => [m.id, data.find(c => c.mascota_id === m.id)?.actualizada_en || null]));
    pintarCartasKit();
  } catch { pintarCartasKit(true); }
});

// ---------- «Cómo recogerla» (SQL 84): se escribe en la ficha y se guarda con ella, pero en su propia tabla ----------
const campoRecogida = document.getElementById("f-recogida"), estadoRecogida = document.getElementById("recogida-estado");
let recogida = null;               // { texto, version } de la ficha abierta, o null si aún no se sabe
let turnoRecogida = 0;

async function cargarRecogida(mascota) {   // la llama abrirFicha (js/mi-cuenta.js)
  const turno = ++turnoRecogida;
  recogida = mascota ? null : { texto: "", version: null };
  campoRecogida.value = "";
  campoRecogida.disabled = !!mascota;
  estadoRecogida.hidden = true;
  if (!mascota) return;
  try {
    const { data, error } = await bd.from("recogidas_v2").select("texto, actualizada_en").eq("mascota_id", mascota.id).maybeSingle();
    if (turno !== turnoRecogida) return;
    if (error) throw error;
    recogida = { texto: data?.texto || "", version: data?.actualizada_en || null };
    campoRecogida.value = recogida.texto;
    campoRecogida.disabled = false;
  } catch {
    if (turno !== turnoRecogida) return;
    estadoRecogida.hidden = false;
    estadoRecogida.textContent = "No hemos podido comprobar qué tenías escrito. Cierra la ficha y vuelve a abrirla para cambiarlo.";
  }
}
async function guardarRecogida(id) {
  const texto = campoRecogida.value.trim(), abierta = recogida;
  if (!abierta || texto === abierta.texto) return;
  const { data, error } = await bd.rpc("guardar_recogida_v2", { p_mascota: id, p_texto: texto, p_version: abierta.version });
  if (error || (texto && !data)) throw error || Error();
  Object.assign(abierta, { texto, version: data || null });
}
