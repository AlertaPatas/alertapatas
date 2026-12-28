/*
  resumen-entregas.js: una sola frase sobre si los avisos han salido, y solo lo que sirve para algo.
  «Salir» no prueba que se hayan leído: lo que confirma la ayuda es la respuesta de cada contacto.
*/
const ENTREGAS_PROBLEMA = "Algún aviso no ha podido salir. Si es urgente, llama por teléfono a tus contactos.";
const ENTREGAS_RETRASO = "Algún aviso está tardando más de lo normal. Seguimos intentándolo: si es urgente, llama por teléfono a tus contactos.";
const ENTREGAS_EN_CURSO = "Estamos enviando los avisos…";
const ENTREGAS_BIEN = "Los avisos se han enviado correctamente.";

const ENTREGAS_CADA_UNA = "Si es urgente, llama por teléfono. Después, revisa su email en «Contactos».";

// «Luis», «Luis y Ana»… Quien comparte la mascota no lleva nombre: no es un contacto de esta cuenta.
function sinAviso(personas) {
  const nombres = [...new Set(personas.map((p) => p.nombre || (p.comparte ? "quien comparte la mascota" : "un contacto")))];
  return "No hemos podido avisar a " + (nombres.length < 2 ? nombres.join("") : nombres.slice(0, -1).join(", ") + " y " + nombres[nombres.length - 1]) + ".";
}

// { texto, estado } o null si no hay nada que contar.
// personas (SQL 85): el último aviso a cada una, sumando su email y sus móviles. Que falle un móvil no
// importa si a esa misma persona le ha llegado el email; que no quede ninguna vía, sí.
function fraseEntregas(datos, personas) {
  if (!datos || !Array.isArray(datos.fases) || !Array.isArray(datos.canales)) return null;
  const suma = (lista, campo) => lista.reduce((n, x) => n + (x[campo] || 0), 0);
  const mal = (texto) => ({ texto, estado: "problema" });
  if (Array.isArray(personas)) {
    const con = (estado) => personas.filter((p) => p.estado === estado);
    if (con("sin_aviso").length) return mal(sinAviso(con("sin_aviso")) + " " + ENTREGAS_CADA_UNA);
    if (suma(datos.fases, "sin_planificar")) return mal(ENTREGAS_PROBLEMA);
    if (con("retraso").length) return mal(ENTREGAS_RETRASO);
    if (con("en_curso").length || suma(datos.fases, "por_planificar")) return { texto: ENTREGAS_EN_CURSO, estado: "en_curso" };
    if (con("enviado").length) return { texto: ENTREGAS_BIEN, estado: "bien" };
    return null;
  }
  // Sin el detalle por persona no se puede asegurar que haya ido bien si algo ha fallado
  if (suma(datos.canales, "fallidas") || suma(datos.canales, "detenidas") || suma(datos.fases, "sin_planificar")) return mal(ENTREGAS_PROBLEMA);
  if (suma(datos.canales, "con_retraso")) return mal(ENTREGAS_RETRASO);
  if (suma(datos.canales, "pendientes") || suma(datos.fases, "por_planificar")) return { texto: ENTREGAS_EN_CURSO, estado: "en_curso" };
  return suma(datos.canales, "aceptadas") ? { texto: ENTREGAS_BIEN, estado: "bien" } : null;
}

// Se llama cada vez que se repinta la alerta: vuelve a consultar como mucho cada 15 segundos.
async function insertarResumenEntregas(contenedor, id, { soloProblemas = false } = {}) {
  if (!contenedor || !id) return;
  if (contenedor.dataset.avisoResumen !== id) { contenedor.replaceChildren(); contenedor.dataset.consultado = "0"; }
  contenedor.dataset.avisoResumen = id;
  if (Date.now() - Number(contenedor.dataset.consultado) < 15000) return;
  contenedor.dataset.consultado = String(Date.now());
  const cuenta = usuarioId;
  let frase;
  try {
    const [r, p] = await Promise.all([bd.rpc("resumen_entregas_aviso_v2", { p_aviso: id }), bd.rpc("resumen_personas_aviso_v2", { p_aviso: id })]);
    if (r.error) return;   // sin conexión: se queda lo último que sabíamos
    frase = fraseEntregas(r.data, p.error ? null : p.data);
  } catch { return; }
  if (usuarioId !== cuenta || contenedor.dataset.avisoResumen !== id) return;
  if (!frase || (soloProblemas && frase.estado !== "problema")) return contenedor.replaceChildren();
  if (contenedor.firstChild?.textContent === frase.texto) return;
  const p = document.createElement("p");
  p.className = "resumen-entregas";
  p.dataset.estado = frase.estado;
  p.setAttribute("role", "status");
  p.textContent = frase.texto;
  contenedor.replaceChildren(p);
}
