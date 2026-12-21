/*
  plan.js: el recuadro «Tu plan» de arriba del todo en Mi cuenta.

  Enseña cómo va el plan de emergencia (un anillo que se va llenando) y UN solo botón
  con lo siguiente que hay que hacer. Los pasos, en orden:
    1. Añadir a tu mascota
    2. Completar su ficha: foto de perfil, cuidados (comida, medicinas o cuidados) y veterinario
    3. Tener al menos un contacto de confianza que haya aceptado
    4. Llevar tu tarjeta de emergencia: en el móvil (js/movil.js, fondo de pantalla) o en PDF (lo recordamos en este aparato)
    5. Guardar AlertaPatas en tus contactos, para que los emails no acaben en spam
  Se recalcula cada vez que cambian tus mascotas o tus contactos (pintarMascotas y pintarPersonas
  llaman a actualizarPlan). Cuando todo está hecho, planListo pasa a true y aparece la invitación
  a la Comunidad (js/comunidad.js).
*/
let planListo = false;
const claveTarjetaLista = () => "alertapatas-plan-tarjeta-" + usuarioId;   // usuarioId: js/mi-cuenta.js
const CONTACTO_YA_GUARDADO = "alertapatas-contacto-guardado";            // la misma que usa js/avisos.js

function leerMarca(clave) { try { return !!localStorage.getItem(clave); } catch (e) { return false; } }
function ponerMarca(clave) { try { localStorage.setItem(clave, "1"); } catch (e) { /* sin guardar, no pasa nada */ } }

// ¿La ficha de esta mascota tiene lo que necesita quien la cuide?
function fichaCompleta(m) {
  return !!fotoDePerfil(m.fotos) && !!(m.dieta || m.cuidados || m.medicacion) && !!m.veterinario_nombre;   // fotoDePerfil: js/especies.js
}

function pasosDelPlan() {
  const sinFicha = mascotas.find((m) => !fichaCompleta(m));          // mascotas: js/mi-cuenta.js
  const aceptado = personas.some((p) => p.estado === "aceptada");    // personas: js/confianza.js
  const pendiente = personas.find((p) => p.estado === "pendiente");
  const movil = /android|iphone|ipad|ipod/i.test(navigator.userAgent);
  return [
    { hecho: mascotas.length > 0, texto: "Añade a tu mascota", boton: "Añadir a tu mascota",
      accion: () => abrirFicha(null) },
    { hecho: mascotas.length > 0 && !sinFicha,
      texto: sinFicha ? "Completa la ficha de " + sinFicha.nombre + ": foto, cuidados y veterinario" : "Completa su ficha: foto, cuidados y veterinario",
      boton: sinFicha ? "Completar la ficha de " + sinFicha.nombre : "Completar su ficha",
      accion: () => abrirFicha(sinFicha || mascotas[0]) },
    { hecho: aceptado,
      texto: pendiente ? pendiente.nombre + " tiene que aceptar tu invitación" : "Elige quién cuidaría de tus mascotas",
      boton: pendiente ? "Recordar a " + pendiente.nombre + " que acepte" : "Elegir quién las cuida",
      accion: () => {
        if (pendiente) document.getElementById("bloque-confianza").scrollIntoView({ behavior: "smooth", block: "start" });
        else document.getElementById("boton-anadir-persona").click();
      } },
    { hecho: leerMarca(claveTarjetaLista()), texto: movil ? "Lleva tu tarjeta de emergencia en el móvil o en papel" : "Descarga tu tarjeta de emergencia y llévala encima",
      boton: movil ? "Poner mi tarjeta de emergencia en el móvil" : "Descargar mi tarjeta de emergencia",
      accion: () => document.getElementById(movil ? "boton-movil" : "boton-pdf-tarjeta").click() },
    { hecho: leerMarca(CONTACTO_YA_GUARDADO), texto: "Guarda AlertaPatas en tus contactos, para que los avisos no acaben en spam",
      boton: movil ? "Guardar AlertaPatas en mis contactos" : "Copiar alertas@alertapatas.es",
      accion: async () => {
        ponerMarca(CONTACTO_YA_GUARDADO);
        if (movil) { location.href = "/alertapatas.vcf"; actualizarPlan(); return; }
        try { await navigator.clipboard.writeText("alertas@alertapatas.es"); } catch (e) { /* lo dice el mensaje */ }
        mostrarAviso(aviso, "Copiado. Añade alertas@alertapatas.es a los contactos de tu correo.");
        actualizarPlan();
      } },
  ];
}

function actualizarPlan() {
  if (!usuarioId) return;
  const caja = document.getElementById("estado-plan");
  const pasos = pasosDelPlan();
  const hechos = pasos.filter((p) => p.hecho).length;
  const faltan = pasos.length - hechos;
  const siguiente = pasos.find((p) => !p.hecho);
  planListo = faltan === 0;

  document.getElementById("estado-plan-titulo").textContent =
    planListo ? "Tu plan está listo" : hechos === 0 ? "Empieza tu plan de emergencia" : faltan <= 2 ? "Tu plan está casi listo" : "Tu plan va avanzando";
  document.getElementById("estado-plan-sub").textContent = planListo
    ? "Si cambia algo (un contacto, su medicación…), actualízalo aquí."
    : (faltan === 1 ? "Falta 1 paso de " : "Faltan " + faltan + " pasos de ") + pasos.length + ".";
  document.getElementById("estado-plan-arco").setAttribute("stroke-dasharray", (94.25 * hechos / pasos.length).toFixed(1) + " 95");

  const boton = document.getElementById("estado-plan-boton");
  boton.hidden = planListo;
  document.getElementById("estado-plan-pdf").hidden = !planListo;   // con el plan listo, se puede llevar en papel
  if (siguiente) { boton.textContent = siguiente.boton; boton.onclick = siguiente.accion; }

  const lista = document.getElementById("estado-plan-pasos");
  lista.innerHTML = "";
  pasos.forEach((p) => {
    const li = document.createElement("li");
    li.className = p.hecho ? "hecho" : "";
    li.textContent = (p.hecho ? "✓ " : "") + p.texto;
    lista.append(li);
  });
  caja.hidden = false;
  if (planListo && typeof revisarPremioInvitacion === "function") revisarPremioInvitacion();   // js/invitar.js
  if (typeof mostrarInvitacionComunidad === "function") mostrarInvitacionComunidad();   // js/comunidad.js
}

// Al descargar la tarjeta (aquí o desde Ajustes), ese paso queda hecho en este aparato
document.getElementById("boton-pdf-tarjeta").addEventListener("click", () => { ponerMarca(claveTarjetaLista()); actualizarPlan(); });
document.querySelectorAll("[data-guardar-contacto], [data-copiar-contacto]").forEach((b) =>
  b.addEventListener("click", () => { ponerMarca(CONTACTO_YA_GUARDADO); actualizarPlan(); }));

// El plan entero en PDF (js/pdf-plan.js): desde «Tu plan» cuando está listo y desde Ajustes
async function descargarPlanPdf(e) {
  const boton = e.currentTarget;
  if (!mascotas.length) return mostrarAviso(aviso, "Añade primero a tu mascota.", "error");
  boton.disabled = true;
  try {
    const rutas = mascotas.map((m) => fotoDePerfil(m.fotos)).filter(Boolean).map((f) => f.ruta);
    const enlacesFotos = rutas.length ? await enlacesDeFotos(rutas) : {};   // js/mi-cuenta.js
    await pdfPlanDeEmergencia({ mascotas, personas, nombre: formPerfil.nombre.value.trim(), codigoTarjeta, enlacesFotos });
  } finally {
    boton.disabled = false;
  }
}
document.getElementById("estado-plan-pdf").addEventListener("click", descargarPlanPdf);
document.getElementById("boton-pdf-plan").addEventListener("click", descargarPlanPdf);
