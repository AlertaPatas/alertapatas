/*
  encargos.js: si un contacto tuyo ha tenido una emergencia y tú has aceptado cuidar de sus mascotas,
  «Tu plan» enseña arriba del todo «Te estás encargando de…» mientras dure la emergencia.
    · Aparece al aceptar y desaparece sola cuando esa persona dice «Estoy bien» (o termina la prueba).
    · Si te han avisado y aún no has respondido, enseña el aviso con el botón «Responder».
  No guarda nada: lee tu paso de la cadena (avisos_cadena) y ver_alerta, lo mismo que alerta.html.
*/
let encargos = [];
let revisionEncargos = 0, vigilandoEncargos = false;

const enlaceEncargo = (e, ancla = "") => "/alerta.html?c=" + encodeURIComponent(e.token) + ancla;

// Convierte un paso de la cadena y lo que devuelve ver_alerta en lo que hay que enseñar (o null)
function prepararEncargo(paso, alerta) {
  const a = paso.avisos;
  if (!a || a.terminado_en || alerta?.terminado_en || paso.respuesta === "no_puedo") return null;
  const e = { id: a.id, token: paso.token, prueba: !!a.es_prueba, creado_en: a.creado_en,
    persona: a.propietarios?.nombre || alerta?.propietario || "la persona que te eligió", telefono: a.propietarios?.telefono || "" };
  if (paso.respuesta === "me_encargo") {
    // El enlace deja de funcionar a las 72 horas, pero la emergencia puede seguir abierta: no inventar qué mascotas son
    if (!alerta) return { ...e, estado: "cuidando", mascotas: null };
    const mias = (alerta.mascotas || []).filter(m => !alerta.cobertura_individual || m.aceptada === true).map(m => m.nombre);
    return mias.length ? { ...e, estado: "cuidando", mascotas: mias } : null;
  }
  if (!alerta || alerta.resuelto_en || alerta.solicitud_sustituida || !(alerta.mascotas || []).length) return null;
  return { ...e, estado: "pendiente", mascotas: alerta.mascotas.map(m => m.nombre),
    repregunta: alerta.repregunta === true, solas: alerta.mascotas.filter(m => m.sin_alternativa === true).map(m => m.nombre) };
}

async function cargarEncargos() {
  if (!usuarioId) return;   // js/mi-cuenta.js
  const revision = ++revisionEncargos;
  let nuevos;
  try {
    const { data, error } = await bd.from("avisos_cadena")
      .select("id, token, respuesta, avisado_en, avisos!inner(id, propietario_id, creado_en, terminado_en, es_prueba, propietarios(nombre, telefono))")
      .is("avisos.terminado_en", null).neq("avisos.propietario_id", usuarioId)
      .order("avisado_en", { ascending: false }).limit(20);
    if (error) throw error;
    nuevos = await Promise.all((data || []).filter(p => p.respuesta !== "no_puedo").map(async paso => {
      const r = await bd.rpc("ver_alerta", { p_token: paso.token });
      if (r.error) throw r.error;
      return prepararEncargo(paso, r.data);
    }));
  } catch { return; }   // sin conexión: se queda lo último que sabíamos
  if (revision !== revisionEncargos) return;
  const anteriores = encargos;
  encargos = nuevos.filter(Boolean).sort((a, b) => (b.estado === "pendiente") - (a.estado === "pendiente"));   // lo que espera respuesta, primero
  pintarEncargos();
  if (typeof pintarAvisos === "function" && JSON.stringify(anteriores) !== JSON.stringify(encargos)) pintarAvisos();   // botón en «Alertas»
  const acabados = anteriores.filter(e => e.estado === "cuidando" && !encargos.some(n => n.id === e.id));
  if (acabados.length) await despedirEncargo(acabados[0], revision);
}

// Ya no está: si es porque la emergencia ha terminado, se dice una vez (si has renunciado tú, no hace falta)
async function despedirEncargo(e, revision) {
  let cerrado;
  try { cerrado = await bd.from("avisos").select("id, terminado_en").eq("id", e.id).maybeSingle(); } catch { return; }
  if (revision !== revisionEncargos || !cerrado.data?.terminado_en) return;
  mostrarAviso(aviso, e.prueba ? "La prueba de " + e.persona + " ha terminado. Gracias por participar."
    : "La emergencia de " + e.persona + " ha terminado. Poneos de acuerdo para que sus mascotas vuelvan a casa.");
}

function pintarEncargos() {
  const zona = document.getElementById("encargos");
  const conFoco = zona.contains(document.activeElement) ? document.activeElement.getAttribute("href") : null;
  zona.hidden = !encargos.length;
  zona.replaceChildren(...encargos.map(tarjetaDeEncargo));
  if (conFoco) [...zona.querySelectorAll("a")].find(a => a.getAttribute("href") === conFoco)?.focus({ preventScroll: true });
}

function tarjetaDeEncargo(e) {
  const pendiente = e.estado === "pendiente";
  const caja = crear("section", "encargo" + (e.prueba ? " encargo--prueba" : pendiente ? " encargo--pendiente" : ""));
  const nombres = e.mascotas ? listaNombres(e.mascotas) : "";   // js/confianza.js
  caja.append(crear("p", "alerta-cabecera__etiqueta", e.prueba ? "Prueba · No ha pasado nada" : pendiente ? "Alerta urgente" : "Cuidado temporal"));
  caja.append(crear("h2", "", pendiente ? (e.prueba ? e.persona + " está probando su plan de emergencia" : e.persona + " necesita tu ayuda")
    : !e.mascotas ? "Te estás encargando de mascotas de " + e.persona
    : (e.prueba ? "En esta prueba te encargas de " : "Te estás encargando de ") + nombres));
  caja.append(crear("p", "", pendiente ? "¿Puedes encargarte de " + nombres + "? Responde para que sepamos si hay que avisar a otra persona."
    : e.prueba ? "Así verías las mascotas de " + e.persona + " en una emergencia real. Este apartado desaparecerá cuando termine la prueba."
    : "No es una mascota tuya: es de " + e.persona + ". Este apartado desaparecerá cuando diga que está bien."));
  if (!pendiente && !e.prueba && (!e.mascotas || e.mascotas.length > 1))
    caja.lastChild.textContent = "No son mascotas tuyas: son de " + e.persona + ". Este apartado desaparecerá cuando diga que está bien.";
  if (pendiente && e.repregunta)
    caja.lastChild.textContent = "Volvemos a preguntarte porque la situación ha cambiado y nadie cuida ahora de " + nombres + ".";
  if (pendiente && e.solas.length)
    caja.append(crear("p", "encargo__solas", "No hay ningún otro contacto disponible para " + listaNombres(e.solas) + "."));
  const acciones = crear("div", "encargo__acciones");
  if (e.mascotas) {
    const ver = crear("a", "boton", pendiente ? "Responder" : "Ver qué " + (e.mascotas.length === 1 ? "necesita" : "necesitan"));
    ver.href = enlaceEncargo(e);
    acciones.append(ver);
  }
  if (!pendiente && !e.prueba && e.telefono) {
    const llamar = crear("a", "boton boton--secundario i i-telefono", "Llamar a " + e.persona);
    llamar.href = "tel:" + e.telefono.replace(/[^\d+]/g, "");
    acciones.append(llamar);
  }
  caja.append(acciones);
  if (!pendiente && e.mascotas) {
    const dejar = crear("a", "enlace encargo__dejar", "Ya no puedo encargarme");
    dejar.href = enlaceEncargo(e, "#renunciar-ayuda");
    caja.append(dejar);
  }
  return caja;
}

async function vigilarEncargos() {
  if (vigilandoEncargos) return;
  vigilandoEncargos = true;
  await cargarEncargos();
  setInterval(() => { if (!document.hidden) cargarEncargos(); }, 30000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) cargarEncargos(); });
  window.addEventListener("pageshow", e => { if (e.persisted) cargarEncargos(); });   // al volver atrás desde alerta.html
}
