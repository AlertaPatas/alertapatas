/* Dónde se lleva una tarjeta o un llavero comprados. Si es tarjeta o llavero ya viene de fábrica.
   Lo usan Kit (mi-cuenta.html) y activar.html. SQL 95 */
const SITIOS_PIEZA = { tarjeta: ["Cartera", "Bolso", "Mochila"], llavero: ["Llaves", "Mochila", "Coche"] };
const TITULO_PIEZA = { tarjeta: "¿Dónde llevas esta tarjeta?", llavero: "¿Dónde llevas este llavero?" };
const tituloPieza = (forma) => TITULO_PIEZA[forma] || "¿Dónde lo llevas?";
// La pregunta, dentro de «caja». Devuelve cómo leer lo elegido
function preguntarPieza(caja, pieza = {}) {
  const campo = document.createElement("div"), etiqueta = document.createElement("label"), nombre = document.createElement("input"), sitios = document.createElement("div");
  campo.className = "campo"; etiqueta.textContent = "Elige o escribe un sitio"; etiqueta.htmlFor = nombre.id = "pieza-nombre";
  Object.assign(nombre, { type: "text", name: "pieza_nombre", maxLength: 30, autocomplete: "off", placeholder: "Ej.: Llaves del coche", value: pieza.nombre || "" });
  sitios.className = "pieza-sitios";
  sitios.append(...(SITIOS_PIEZA[pieza.forma] || ["Cartera", "Llaves", "Mochila"]).map((s) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pieza-sitio"; b.textContent = s;
    b.addEventListener("click", () => { nombre.value = document.documentElement.lang === "en" ? b.textContent : s; nombre.dispatchEvent(new Event("input", { bubbles: true })); });
    return b;
  }));
  campo.append(etiqueta, sitios, nombre);
  caja.replaceChildren(campo);
  return () => ({ nombre: nombre.value.replace(/\s+/g, " ").trim() || null });
}
async function guardarPieza(codigo, { nombre }) {
  const { data, error } = await bd.rpc("nombrar_pieza_v2", { p_codigo: codigo, p_nombre: nombre });
  if (error || data !== true) throw error || Error();
}
