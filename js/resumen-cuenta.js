/*
  resumen-cuenta.js: lo que dice cada línea plegada de Mi cuenta sin tener que abrirla.
    · Ajustes: «Alex · 600 123 456», «Sin activar en este iPhone», «No eres miembro»…
    · Ficha de una mascota: qué tiene ya cada apartado y qué se ve al escanear su placa.
*/

// ---------- 1. AJUSTES ----------
// Abre un ajuste y lleva hasta él. Lo usan los enlaces con data-ajuste, la Comunidad y las direcciones antiguas.
function abrirAjuste(id, { enfocar = true } = {}) {
  if (pestanaActual !== "ajustes") elegirPestana("ajustes", { subir: false });
  const linea = document.getElementById(id);
  linea.open = true;
  if (enfocar) enfocarFicha(linea.querySelector("summary"));   // js/mi-cuenta.js
}
document.querySelectorAll("[data-ajuste]").forEach((b) => {
  // Si sale de otro apartado con algo sin guardar, se pregunta antes (js/app.js)
  if (!b.closest("#apartado-ajustes")) b.dataset.descarta = "form-perfil form-comunidad form-persona";
  b.addEventListener("click", () => abrirAjuste(b.dataset.ajuste));
});
// El mapa de zonas solo se puede dibujar con la Comunidad abierta (js/comunidad.js)
document.getElementById("ajustes-comunidad").addEventListener("toggle", (e) => {
  if (e.target.id === "ajustes-comunidad" && e.target.open && formComunidad.activo.checked) prepararMapaComunidad();
}, true);

// Si falta algo en un formulario plegado, se abre su línea
document.getElementById("apartado-ajustes").addEventListener("invalid", (e) => { e.target.closest(".ajuste").open = true; }, true);

function ponerResumen(id, texto, falta = false) {
  const el = document.getElementById(id);
  el.textContent = texto;
  el.classList.toggle("resumen--falta", falta);
}
function pintarResumenAjustes() {
  if (planDatos.perfil && !hayCambiosSinGuardar(["form-perfil"])) {
    const nombre = formPerfil.nombre.value.trim(), telefono = formPerfil.telefono.value.trim();
    ponerResumen("ajustes-datos-estado", telefono ? (nombre ? nombre + " · " : "") + telefono : "Falta tu teléfono", !telefono);
  }
  // Notificaciones en este dispositivo: activadas, sin activar o (en este navegador) imposibles
  const puede = puedeRecibirNotificaciones(), enIphone = !puede && esIphone() && !appYaInstalada();
  if (puede && interruptorNotificaciones.checked) ponerResumen("ajustes-avisos-estado", "Notificaciones activadas en este dispositivo");
  else if (puede || enIphone) ponerResumen("ajustes-avisos-estado", enIphone ? "Notificaciones sin activar en este iPhone" : "Notificaciones sin activar en este dispositivo", true);
  else ponerResumen("ajustes-avisos-estado", "Solo por email en este dispositivo");
  if (comunidadCargada) {
    const n = zonas.filter((z) => z._confirmada).length;
    ponerResumen("ajustes-comunidad-estado", miembro && miembro.activo ? (n === 1 ? "Eres miembro · 1 zona" : "Eres miembro · " + n + " zonas") : "No eres miembro");
  }
}

// ---------- 2. FICHA DE UNA MASCOTA ----------
const NOMBRE_DATO = Object.fromEntries([...document.querySelectorAll("#quien-lista [data-fila]")].map((li) => [li.dataset.fila, li.firstElementChild.textContent]));
const botonQuienDe = (campo) => document.querySelector('#quien-lista [data-campo="' + campo + '"]');
const datoEscrito = (campo) => !!formMascota[campo].value.trim();
const FRASES_VE = [["todos", "Lo ve cualquiera:"], ["busqueda", "Lo ve cualquiera, si se pierde:"], ["confianza", "Solo tus contactos:"]];

function pintarResumenFicha() {
  // Quién ve qué: solo salen los datos que tienen algo escrito
  document.querySelectorAll("#quien-lista [data-fila]").forEach((li) => { li.hidden = !datoEscrito(li.dataset.fila); });
  // En «Sobre» y «Cómo cuidarla», una frase con lo mismo, para no llevarse sorpresas
  document.querySelectorAll(".ficha-ve").forEach((p) => {
    const lineas = FRASES_VE.map(([nivel, frase]) => {
      const nombres = p.dataset.ve.split(" ").filter((c) => datoEscrito(c) && botonQuienDe(c).dataset.valor === nivel).map((c) => NOMBRE_DATO[c]);
      if (!nombres.length) return null;
      const linea = document.createElement("span");
      const fuerte = document.createElement("strong");
      fuerte.textContent = frase;
      linea.append(fuerte, " ");
      nombres.forEach((n, i) => { const s = document.createElement("span"); s.textContent = n; linea.append(i ? " · " : "", s); });
      return linea;
    }).filter(Boolean);
    p.hidden = !lineas.length;
    const cambiar = document.createElement("button");
    cambiar.type = "button";
    cambiar.className = "enlace";
    cambiar.dataset.sinCambios = "";   // solo lleva a otro apartado
    cambiar.textContent = "Cambiar quién lo ve";
    cambiar.addEventListener("click", () => {
      const apartado = document.getElementById("ficha-seccion-identificacion");
      apartado.open = true;
      apartado.scrollIntoView({ block: "start" });
      document.getElementById("vista-placa").scrollIntoView({ block: "start" });
      document.getElementById("f-telefono_en_placa").focus({ preventScroll: true });
    });
    p.replaceChildren(...lineas, cambiar);
  });

  const nueva = !editandoId, valor = (c) => formMascota[c].value.trim();
  // Lo que falta en un apartado, con palabras: «Falta su foto» (js/plan.js)
  const falta = (seccion) => datosPedidos().filter((d) => d.campos.length
    ? !d.campos.some(datoEscrito) && d.campos.some((c) => seccion.contains(formMascota[c]))
    : d.ajuste === "ficha_pide_foto" && seccion.id === "ficha-seccion-basico" && !perfilDeLaFicha()).map((d) => d.texto);
  const conLoQueFalta = (id, tiene, vacio) => {
    const f = falta(document.getElementById("ficha-seccion-" + id));
    ponerResumen("ficha-estado-" + id, [...tiene, f.length ? fraseFalta(f) : ""].filter(Boolean).join(" · ") || vacio, f.length > 0);
  };
  // Sobre tu mascota
  const especie = formMascota.especie.selectedOptions[0]?.textContent.replace(/^\S+ /, "") || "";
  if (nueva) ponerResumen("ficha-estado-basico", "Nombre, especie y foto");
  else conLoQueFalta("basico", [especie, valor("raza")], "");
  // Cómo cuidarla
  const tiene = ["dieta", "medicacion", "alergias", "cuidados", "veterinario_nombre"].filter(datoEscrito).map((c) => NOMBRE_DATO[c]);
  if (nueva && !tiene.length) ponerResumen("ficha-estado-cuidados", "Comida, medicación, rutinas y veterinario");
  else if (nueva) ponerResumen("ficha-estado-cuidados", tiene.join(" · "));
  else conLoQueFalta("cuidados", tiene, "Sin rellenar");
  // Contactos: los marcados ahora mismo
  const marcados = [...document.querySelectorAll("#ficha-confianza-lista input:checked")]
    .map((i) => i.closest("label").textContent.trim().replace(/ \(pendiente.*\)$/, ", pendiente").replace(/ \(ha dicho.*\)$/, ", no puede"));
  if (planDatos.contactos) ponerResumen("ficha-estado-cuidadores", marcados.length ? conPuntos(marcados) : nueva ? "Quién puede ayudar" : "Nadie todavía", !nueva && !marcados.some((n) => !n.endsWith(", no puede")));
  // Qué se ve al escanear su placa, sin tener que abrir el apartado
  const cuando = formMascota.telefono_en_placa.value, conFoto = perfilDeLaFicha();
  const conTelefono = (!fichaAbierta || fichaAbierta.propietario_id === usuarioId) && formPerfil.telefono.value.trim();
  ponerResumen("ficha-estado-identificacion", conTelefono && cuando === "siempre" ? (conFoto ? "Se ve su nombre, su foto y tu teléfono." : "Se ve su nombre y tu teléfono.")
    : (conFoto ? "Se ve su nombre y su foto." : "Se ve su nombre.") + (!conTelefono ? "" : cuando === "nunca" ? " Tu teléfono, no." : " Tu teléfono, solo si se pierde."));
  pintarResumenCarta();
  const personas = Number(document.getElementById("ficha-propietarios").dataset.personas);   // js/propietarios.js
  ponerResumen("ficha-estado-familia", !personas ? "Con tu pareja o tu familia" : personas > 1 ? "La compartís " + personas + " personas" : "Solo la tienes tú");
}
function pintarResumenCarta() {
  ponerResumen("ficha-estado-carta", carta && carta.texto ? "Escrita" : carta ? "Sin escribir" : "Lo que no cabe en una ficha");   // carta: js/carta.js
}

pintarResumenAjustes();
