/* Qué es una pieza comprada (tarjeta o llavero) y dónde se lleva. Lo usan Kit (mi-cuenta.html) y activar.html. SQL 95 */
const SITIOS_PIEZA = ["Cartera", "Llaves", "Mochila"];
// Las dos preguntas, dentro de «caja». Devuelve cómo leer lo elegido
function preguntarPieza(caja, pieza = {}) {
  const grupo = document.createElement("fieldset"), titulo = document.createElement("legend"), lista = document.createElement("div");
  grupo.className = "elegir"; titulo.textContent = "¿Qué pieza es?"; lista.className = "elegir__lista pieza-que-es";
  for (const [valor, texto] of [["tarjeta", "Tarjeta"], ["llavero", "Llavero"]]) {
    const label = document.createElement("label"), input = document.createElement("input"), span = document.createElement("span");
    Object.assign(input, { type: "radio", name: "pieza_forma", value: valor, required: true, checked: pieza.forma === valor });
    span.textContent = texto; label.append(input, span); lista.append(label);
  }
  grupo.append(titulo, lista);
  const campo = document.createElement("div"), etiqueta = document.createElement("label"), nombre = document.createElement("input"), sitios = document.createElement("div");
  campo.className = "campo"; etiqueta.textContent = "¿Dónde va?"; etiqueta.htmlFor = nombre.id = "pieza-nombre";
  Object.assign(nombre, { type: "text", name: "pieza_nombre", maxLength: 30, autocomplete: "off", placeholder: "Ej.: Llaves del coche", value: pieza.nombre || "" });
  sitios.className = "pieza-sitios";
  sitios.append(...SITIOS_PIEZA.map((s) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "pieza-sitio"; b.textContent = s;
    b.addEventListener("click", () => { nombre.value = document.documentElement.lang === "en" ? b.textContent : s; nombre.dispatchEvent(new Event("input", { bubbles: true })); });
    return b;
  }));
  campo.append(etiqueta, sitios, nombre);
  caja.replaceChildren(grupo, campo);
  return () => ({ forma: lista.querySelector("input:checked")?.value || null, nombre: nombre.value.replace(/\s+/g, " ").trim() || null });
}
async function guardarPieza(codigo, { forma, nombre }) {
  const { data, error } = await bd.rpc("describir_pieza_v2", { p_codigo: codigo, p_forma: forma, p_nombre: nombre });
  if (error || data !== true) throw error || Error();
}
