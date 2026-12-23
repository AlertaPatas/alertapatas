/*
  resumen-entregas.js: una sola frase sobre si los avisos han salido, y solo lo que sirve para algo.
  «Salir» no prueba que se hayan leído: lo que confirma la ayuda es la respuesta de cada contacto.
*/
const ENTREGAS_PROBLEMA = "Algún email no ha podido salir. Comprueba que el email de tus contactos está bien escrito y, si es urgente, llámales por teléfono.";
const ENTREGAS_RETRASO = "Algún aviso está tardando más de lo normal. Seguimos intentándolo: si es urgente, llama por teléfono a tus contactos.";
const ENTREGAS_EN_CURSO = "Estamos enviando los avisos…";
const ENTREGAS_BIEN = "Los avisos se han enviado correctamente.";

// { texto, estado } o null si no hay nada que contar
function fraseEntregas(datos) {
  if (!datos || !Array.isArray(datos.fases) || !Array.isArray(datos.canales)) return null;
  const suma = (lista, campo) => lista.reduce((n, x) => n + (x[campo] || 0), 0);
  const emails = datos.canales.filter((c) => c.canal === "email");
  if (suma(emails, "fallidas") || suma(datos.canales, "detenidas") || suma(datos.fases, "sin_planificar")) return { texto: ENTREGAS_PROBLEMA, estado: "problema" };
  if (suma(datos.canales, "con_retraso")) return { texto: ENTREGAS_RETRASO, estado: "problema" };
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
    const r = await bd.rpc("resumen_entregas_aviso_v2", { p_aviso: id });
    if (r.error) return;   // sin conexión: se queda lo último que sabíamos
    frase = fraseEntregas(r.data);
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
