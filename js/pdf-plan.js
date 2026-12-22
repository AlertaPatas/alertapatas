/*
  pdf-plan.js: PDF «Plan de emergencia» de tus mascotas (botón en Ajustes y al final de «Tu plan»).

  Es el plan entero en papel, para dejarlo en casa (en la nevera, junto a las llaves)
  o dárselo a tus contactos de confianza:
    · Quién las cuida (tus contactos de confianza, en orden)
    · Una ficha por mascota: foto, comida, medicación, alergias, cuidados, veterinario y otros datos
    · El QR de tu tarjeta de emergencia y el 112
  Lleva datos privados (teléfonos, medicación), por eso no se imprime nada de esto en la placa ni en la tarjeta.
  Va en un archivo aparte de js/pdfs.js para no chocar con los cambios de colores de ese archivo.
  Usa cargarLibrerias, dibujarQR, dibujarLogo y fotoCuadrada de js/pdfs.js.
*/
const PLAN_TINTA = [20, 33, 61], PLAN_ROJO = [227, 6, 19], PLAN_GRIS = [96, 104, 124], PLAN_LINEA = [222, 226, 234], PLAN_FONDO = [246, 247, 250];
const PLAN_MARGEN = 16, PLAN_ANCHO = 210 - 2 * PLAN_MARGEN, PLAN_FIN = 278;

function planColor(doc, c) { doc.setTextColor(...c); }
function planLetra(doc, tam, negrita = false, c = PLAN_TINTA) {
  doc.setFont("helvetica", negrita ? "bold" : "normal"); doc.setFontSize(tam); planColor(doc, c);
}

// Si lo siguiente (de "alto" mm) no cabe, pasa a una página nueva
function planSitio(doc, y, alto) {
  if (y + alto <= PLAN_FIN) return y;
  doc.addPage();
  return 20;
}

function planTituloSeccion(doc, texto, y) {
  y = planSitio(doc, y, 20);
  planLetra(doc, 13, true);
  doc.text(texto.toUpperCase(), PLAN_MARGEN, y);
  doc.setDrawColor(...PLAN_TINTA); doc.setLineWidth(0.6);
  doc.line(PLAN_MARGEN, y + 2.5, PLAN_MARGEN + PLAN_ANCHO, y + 2.5);
  return y + 10;
}

// Una fila «Etiqueta: valor» con el valor partido en líneas. Devuelve la nueva y.
function planFila(doc, etiqueta, valor, x, y, ancho) {
  if (!valor) return y;
  planLetra(doc, 10.5);
  const lineas = doc.splitTextToSize(String(valor), ancho - 38);
  const alto = Math.max(1, lineas.length) * 5 + 2.5;
  y = planSitio(doc, y, alto);
  planLetra(doc, 9, true, PLAN_GRIS);
  doc.text(etiqueta, x, y);
  planLetra(doc, 10.5);
  doc.text(lineas, x + 38, y, { lineHeightFactor: 1.35 });
  return y + alto;
}

async function pdfPlanDeEmergencia({ mascotas, personas, nombre, codigoTarjeta, enlacesFotos }) {
  await cargarLibrerias();   // js/pdfs.js
  const doc = new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
  const uno = mascotas.length === 1;

  // ---------- Cabecera ----------
  doc.setFillColor(...PLAN_ROJO); doc.rect(0, 0, 210, 30, "F");
  planLetra(doc, 22, true, [255, 255, 255]);
  doc.text(uno ? "Plan de emergencia de " + mascotas[0].nombre : "Plan de emergencia de mis mascotas", PLAN_MARGEN, 14);
  planLetra(doc, 11, false, [255, 255, 255]);
  doc.text("Si me pasa algo, aquí está todo lo que " + (uno ? "necesita" : "necesitan") + " y quién " + (uno ? "la cuida" : "las cuida") + ".", PLAN_MARGEN, 23);
  let y = 42;
  if (nombre) {
    planLetra(doc, 10, false, PLAN_GRIS);
    doc.text("Plan de " + nombre + " · actualizado el " + new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }), PLAN_MARGEN, y);
    y += 10;
  }

  // ---------- Quién las cuida ----------
  y = planTituloSeccion(doc, uno ? "Quién la cuida" : "Quién las cuida", y);
  if (!personas.length) {
    planLetra(doc, 10.5, false, PLAN_GRIS);
    doc.text("Aún no hay contactos de confianza. Añádelos en alertapatas.es (Mi cuenta).", PLAN_MARGEN, y);
    y += 8;
  }
  personas.forEach((p, i) => {
    y = planSitio(doc, y, 12);
    planLetra(doc, 11, true);
    doc.text((i + 1) + ". " + p.nombre + (p.relacion ? " (" + p.relacion + ")" : ""), PLAN_MARGEN, y);
    planLetra(doc, 10.5);
    const datos = [p.telefono, p.email].filter(Boolean).join("  ·  ");
    if (datos) doc.text(datos, PLAN_MARGEN + 6, y + 5);
    if (p.estado !== "aceptada") { planLetra(doc, 9, false, PLAN_GRIS); doc.text("(aún no ha aceptado)", PLAN_MARGEN + PLAN_ANCHO, y, { align: "right" }); }
    y += datos ? 12 : 8;
  });
  y += 4;

  // ---------- Una ficha por mascota ----------
  for (const m of mascotas) {
    y = planTituloSeccion(doc, m.nombre + " · " + nombreDeEspecie(m.especie), y);   // nombreDeEspecie: js/especies.js
    const perfil = fotoDePerfil(m.fotos);                                            // js/especies.js
    const url = perfil && enlacesFotos[perfil.ruta];
    const foto = url ? await fotoCuadrada(url, 500) : null;                          // js/pdfs.js
    const xDatos = foto ? PLAN_MARGEN + 40 : PLAN_MARGEN, anchoDatos = PLAN_ANCHO - (xDatos - PLAN_MARGEN);
    const yFoto = y - 4;
    if (foto) doc.addImage(foto, "JPEG", PLAN_MARGEN, yFoto, 34, 34);

    const cuidan = personas.filter((p) => mascotasDe(p).includes(m.id)).map((p) => p.nombre + (p.estado === "aceptada" ? "" : " (aún no ha aceptado)"));   // mascotasDe: js/confianza.js
    y = planFila(doc, "Comida", m.dieta, xDatos, y, anchoDatos);
    y = planFila(doc, "Medicación", m.medicacion, xDatos, y, anchoDatos);
    y = planFila(doc, "Alergias", m.alergias, xDatos, y, anchoDatos);
    y = planFila(doc, "Cuidados", m.cuidados, xDatos, y, anchoDatos);
    y = planFila(doc, "Veterinario", [m.veterinario_nombre, m.veterinario_telefono].filter(Boolean).join(" · "), xDatos, y, anchoDatos);
    y = planFila(doc, "Microchip", m.microchip, xDatos, y, anchoDatos);
    y = planFila(doc, "La cuidan", cuidan.join(", "), xDatos, y, anchoDatos);
    y = planFila(doc, "Raza", m.raza, xDatos, y, anchoDatos);
    y = planFila(doc, "Señas", m.senas, xDatos, y, anchoDatos);
    (m.campos_extra || []).forEach((d) => { y = planFila(doc, d.nombre, d.valor, xDatos, y, anchoDatos); });
    if (foto) y = Math.max(y, yFoto + 38);
    if (!(m.dieta || m.medicacion || m.alergias || m.cuidados || m.veterinario_nombre)) {
      planLetra(doc, 10, false, PLAN_GRIS);
      doc.text("Falta completar su ficha en alertapatas.es (Mi cuenta).", xDatos, y);
      y += 8;
    }
    y += 6;
  }

  // ---------- Tarjeta de emergencia y 112 ----------
  if (codigoTarjeta) {
    y = planSitio(doc, y, 44);
    doc.setFillColor(...PLAN_FONDO); doc.setDrawColor(...PLAN_LINEA); doc.setLineWidth(0.3);
    doc.roundedRect(PLAN_MARGEN, y, PLAN_ANCHO, 40, 3, 3, "FD");
    dibujarQR(doc, AP_CONFIG.web + "/t/" + codigoTarjeta, PLAN_MARGEN + 4, y + 4, 32, PLAN_TINTA);   // js/pdfs.js
    planLetra(doc, 12, true);
    doc.text("Para avisar a mis contactos de confianza", PLAN_MARGEN + 42, y + 11);
    planLetra(doc, 10.5);
    doc.text(doc.splitTextToSize("Escanea este código con la cámara del móvil. Es el mismo que el de mi tarjeta de emergencia.", PLAN_ANCHO - 48),
      PLAN_MARGEN + 42, y + 18, { lineHeightFactor: 1.35 });
    planLetra(doc, 12, true, PLAN_ROJO);
    doc.text("¿Es urgente? Llama al 112", PLAN_MARGEN + 42, y + 33);
  }

  // ---------- Pie en cada página ----------
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    planLetra(doc, 8.5, false, PLAN_GRIS);
    const texto = "  ·  Tiene datos privados: guárdalo en casa o dáselo solo a tus contactos de confianza." +
      (paginas > 1 ? "  " + i + "/" + paginas : "");
    const anchoLogo = 24, x = 105 - (anchoLogo + doc.getTextWidth(texto)) / 2;
    dibujarLogo(doc, x, 289 - altoLogo(anchoLogo) / 2, anchoLogo, PLAN_TINTA);   // js/pdfs.js
    doc.text(texto, x + anchoLogo, 290);
  }
  const archivo = uno ? "plan-de-emergencia-" + mascotas[0].nombre.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/g, "-") : "plan-de-emergencia";
  doc.save(archivo + ".pdf");
}
