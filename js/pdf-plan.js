/*
  pdf-plan.js: el plan de emergencia en PDF, con el estilo de la web.
  Primera página: responsable, contactos de confianza, lista de mascotas y QR de la tarjeta de emergencia.
  Después, una página nueva para cada mascota. Los textos largos siguen en otra página: nunca se cortan.
*/
const PLAN = {
  tinta: [20, 33, 61], gris: [83, 91, 107], linea: [220, 225, 232], suave: [246, 247, 250], naranja: [255, 122, 26],
  naranjaSuave: [255, 240, 227], naranjaTexto: [166, 68, 0], rojo: [198, 33, 44], blanco: [255, 255, 255],
  verdeFondo: [220, 247, 238], verdeTexto: [15, 92, 69],
};
const PLAN_X = 14, PLAN_ANCHO = 182, PLAN_INICIO = 18, PLAN_FIN = 277, PLAN_RENGLON = 5.4;

// Iconos de la misma familia que los de la web (Lucide, licencia ISC)
const PLAN_ICONOS = {
  comida: '<path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2zm0 0v7"/>',
  medicacion: '<path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7"/><path d="m8.5 8.5 7 7"/>',
  alergias: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  cuidados: '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>',
  veterinario: '<path d="M11 2v2"/><path d="M5 2v2"/><path d="M5 3H4a2 2 0 0 0-2 2v4a6 6 0 0 0 12 0V5a2 2 0 0 0-2-2h-1"/><path d="M8 15a6 6 0 0 0 12 0v-3"/><circle cx="20" cy="10" r="2"/>',
  microchip: '<path d="M10 12h4"/><path d="M10 17h4"/><path d="M10 7h4"/><path d="M18 12h2"/><path d="M18 18h2"/><path d="M18 6h2"/><path d="M4 12h2"/><path d="M4 18h2"/><path d="M4 6h2"/><rect x="6" y="2" width="12" height="20" rx="2"/>',
  otros: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
  telefono: '<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>',
  email: '<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"/><rect x="2" y="4" width="20" height="16" rx="2"/>',
  contactos: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><path d="M16 3.128a4 4 0 0 1 0 7.744"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><circle cx="9" cy="7" r="4"/>',
};
// Pasa los iconos a imagen una sola vez. Si el navegador no puede, el plan sale igual, sin iconos.
async function planCargarIconos() {
  const listos = {};
  await Promise.all(Object.entries(PLAN_ICONOS).map(([nombre, trazos]) => new Promise((ok) => {
    try {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = c.height = 96;
        c.getContext("2d").drawImage(img, 0, 0, 96, 96);
        listos[nombre] = c.toDataURL("image/png");
        ok();
      };
      img.onerror = ok;
      img.src = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="#a64400" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + trazos + "</svg>");
    } catch { ok(); }
  })));
  return listos;
}

function planLetra(doc, tam, estilo = "normal", c = PLAN.tinta) {
  doc.setFont(estilo === "titulo" ? "InterTitulo" : "Inter", estilo === "bold" ? "bold" : "normal");
  doc.setFontSize(tam);
  doc.setTextColor(...c);
}
function planCaja(doc, x, y, w, h, fondo = PLAN.blanco, borde = PLAN.linea) {
  doc.setFillColor(...fondo); doc.setDrawColor(...borde); doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 4, 4, "FD");
}
function planSitio(doc, y, alto) {
  if (y + alto <= PLAN_FIN) return y;
  doc.addPage();
  return PLAN_INICIO;
}
// Trozos de texto que caben en "ancho", con la letra que se vaya a usar
function planLineas(doc, texto, ancho, tam, estilo = "normal") {
  const limpio = textoWeb(doc, texto);   // js/pdfs.js
  planLetra(doc, tam, estilo);
  return doc.splitTextToSize(limpio, ancho);
}
function planTitulo(doc, texto, y) {
  planLetra(doc, 16, "titulo");
  doc.text(texto, PLAN_X, y);
  return y + 6;
}
// Etiqueta redondeada («Confirmado»). Devuelve dónde acaba.
function planEtiqueta(doc, texto, x, y, bien) {
  planLetra(doc, 8.5, "bold", bien ? PLAN.verdeTexto : PLAN.gris);
  const w = doc.getTextWidth(texto) + 6;
  doc.setFillColor(...(bien ? PLAN.verdeFondo : PLAN.suave));
  doc.roundedRect(x, y - 4.2, w, 6, 3, 3, "F");
  doc.text(texto, x + 3, y);
  return x + w;
}
// Foto con las esquinas redondeadas o, si no hay, el dibujo de su especie
async function planFoto(doc, m, enlacesFotos, x, y, lado) {
  const perfil = fotoDePerfil(m.fotos);
  const url = perfil && enlacesFotos?.[perfil.ruta];
  let foto = null;
  if (url) try { foto = await fotoCuadrada(url, 500); } catch { /* sin foto */ }
  if (foto) {
    doc.saveGraphicsState();
    doc.roundedRect(x, y, lado, lado, lado / 8, lado / 8, null); doc.clip(); doc.discardPath();
    doc.addImage(foto, "JPEG", x, y, lado, lado, m.id + "-foto");
    doc.restoreGraphicsState();
  } else {
    doc.setFillColor(...PLAN.naranjaSuave);
    doc.roundedRect(x, y, lado, lado, lado / 8, lado / 8, "F");
    dibujarPictogramaCartel(doc, m.especie, x + lado / 2, y + lado / 2, lado * 0.6, PLAN.naranjaTexto);
  }
}

// Un dato en su tarjeta. Si el texto no cabe, sigue en la página siguiente con «(continuación)».
function planDato(doc, dato, x, y, ancho, iconos, altoMinimo = 0) {
  const margen = 5, destacado = dato.destacado;
  const lineas = planLineas(doc, dato.texto, ancho - 2 * margen, 11);
  let pos = 0;
  do {
    const titulo = planLineas(doc, dato.titulo + (pos ? " (continuación)" : ""), ancho - 2 * margen - 7, 10.5, "bold");
    const cabeza = 6.5 + titulo.length * 4.8;
    y = planSitio(doc, y, cabeza + 4 + Math.min(4, lineas.length - pos) * PLAN_RENGLON);
    const trozo = lineas.slice(pos, pos + Math.max(1, Math.floor((PLAN_FIN - y - cabeza - 4) / PLAN_RENGLON)));
    const alto = Math.max(altoMinimo, cabeza + trozo.length * PLAN_RENGLON + 4);
    planCaja(doc, x, y, ancho, alto, destacado ? PLAN.naranjaSuave : PLAN.blanco, destacado ? [255, 214, 179] : PLAN.linea);
    if (iconos[dato.icono]) doc.addImage(iconos[dato.icono], "PNG", x + margen, y + 3.6, 5, 5, dato.icono);
    planLetra(doc, 10.5, "bold", PLAN.naranjaTexto);
    doc.text(titulo, x + margen + (iconos[dato.icono] ? 7 : 0), y + 7.5, { lineHeightFactor: 1.3 });
    planLetra(doc, 11);
    trozo.forEach((l, i) => doc.text(l, x + margen, y + cabeza + 4 + i * PLAN_RENGLON));
    pos += trozo.length;
    y += alto + 4;
  } while (pos < lineas.length);
  return y;
}
// Los datos cortos van de dos en dos; los largos, a todo el ancho.
function planTarjetas(doc, datos, y, iconos) {
  const medio = (PLAN_ANCHO - 4) / 2;
  const alto = (d) => {
    const n = planLineas(doc, d.texto, medio - 10, 11).length;
    return n <= 5 ? 10.5 + planLineas(doc, d.titulo, medio - 17, 10.5, "bold").length * 4.8 + n * PLAN_RENGLON : Infinity;
  };
  for (let i = 0; i < datos.length; i++) {
    const a = alto(datos[i]), b = datos[i + 1] ? alto(datos[i + 1]) : Infinity;
    if (a < Infinity && b < Infinity) {
      const comun = Math.max(a, b);
      y = planSitio(doc, y, comun);
      planDato(doc, datos[i], PLAN_X, y, medio, iconos, comun);
      planDato(doc, datos[++i], PLAN_X + medio + 4, y, medio, iconos, comun);
      y += comun + 4;
    } else y = planDato(doc, datos[i], PLAN_X, y, PLAN_ANCHO, iconos);
  }
  return y;
}

function planContacto(doc, p, numero, mascotas, y, iconos) {
  const asignadas = mascotas.filter((m) => mascotasDe(p).includes(m.id));
  const xTexto = PLAN_X + 17, anchoTexto = 88, xDatos = PLAN_X + 112, anchoDatos = PLAN_ANCHO - 117;
  const nombre = planLineas(doc, p.nombre, anchoTexto, 12.5, "bold");
  const relacion = p.relacion ? planLineas(doc, p.relacion, anchoTexto, 10) : [];
  const cuida = planLineas(doc, asignadas.length ? "Mascotas: " + asignadas.map((m) => m.nombre).join(", ") : "Sin mascotas asignadas", anchoTexto, 10);
  const datos = [["telefono", p.telefono, 12.5, "bold"], ["email", p.email, 10, "normal"]].filter((d) => d[1])
    .map(([icono, texto, tam, estilo]) => ({ icono, tam, estilo, lineas: planLineas(doc, texto, anchoDatos - 7, tam, estilo) }));
  const altoIzq = nombre.length * 5.6 + 7.5 + (relacion.length + cuida.length) * 4.8;
  const altoDer = datos.reduce((s, d) => s + d.lineas.length * 5.4 + 2.5, 0);
  const alto = Math.max(altoIzq, altoDer) + 9;
  y = planSitio(doc, y, alto);
  planCaja(doc, PLAN_X, y, PLAN_ANCHO, alto);
  doc.setFillColor(...PLAN.tinta); doc.circle(PLAN_X + 9, y + 9, 4, "F");
  planLetra(doc, 10, "bold", PLAN.blanco);
  doc.text(String(numero), PLAN_X + 9, y + 9, { align: "center", baseline: "middle" });
  let ty = y + 8.5;
  const escribe = (lineas, salto) => lineas.forEach((l) => { doc.text(l, xTexto, ty); ty += salto; });
  planLetra(doc, 12.5, "bold"); escribe(nombre, 5.6);
  ty += 1.2;
  planEtiqueta(doc, p.estado === "aceptada" ? "Confirmado" : p.estado === "pendiente" ? "Invitación pendiente" : "No confirmado", xTexto, ty, p.estado === "aceptada");
  ty += 6.3;
  planLetra(doc, 10, "normal", PLAN.gris); escribe(relacion, 4.8);
  planLetra(doc, 10); escribe(cuida, 4.8);
  let dy = y + 8.5;
  for (const d of datos) {
    if (iconos[d.icono]) doc.addImage(iconos[d.icono], "PNG", xDatos, dy - 3.7, 4.5, 4.5, d.icono);
    planLetra(doc, d.tam, d.estilo);
    d.lineas.forEach((l) => { doc.text(l, xDatos + 7, dy); dy += 5.4; });
    dy += 2.5;
  }
  return y + alto + 3;
}

// Página de una mascota: foto, quién puede ayudar y todo lo que necesita
async function planPaginaMascota(doc, m, personas, enlacesFotos, iconos) {
  let y = PLAN_INICIO;
  const primera = doc.getNumberOfPages();
  const lado = 44, x = PLAN_X + lado + 8, ancho = PLAN_ANCHO - lado - 8;
  await planFoto(doc, m, enlacesFotos, PLAN_X, y, lado);
  const nombre = planLineas(doc, m.nombre, ancho, 26, "titulo");
  let ty = y + 10;
  planLetra(doc, 26, "titulo"); nombre.forEach((l) => { doc.text(l, x, ty); ty += 10; });
  const tipo = planLineas(doc, [nombreDeEspecie(m.especie), m.raza].filter(Boolean).join(" · "), ancho, 12);
  planLetra(doc, 12, "normal", PLAN.gris); tipo.forEach((l) => { doc.text(l, x, ty); ty += 5.6; });
  ty += 3;
  const cuidan = personas.filter((p) => mascotasDe(p).includes(m.id));
  const confirmados = cuidan.filter((p) => p.estado === "aceptada"), pendientes = cuidan.filter((p) => p.estado !== "aceptada");
  const ayuda = (titulo, texto) => {
    planLetra(doc, 9.5, "bold", PLAN.naranjaTexto); doc.text(titulo, x, ty); ty += 5.2;
    const lineas = planLineas(doc, texto, ancho, 11);
    planLetra(doc, 11);
    lineas.forEach((l) => { if (ty > PLAN_FIN) { doc.addPage(); ty = PLAN_INICIO; } doc.text(l, x, ty); ty += 5.2; });
    ty += 2;
  };
  ayuda("Puede cuidar de " + textoWeb(doc, m.nombre), confirmados.length
    ? confirmados.map((p) => p.nombre + (p.telefono ? " (" + p.telefono + ")" : "")).join(", ") : "Nadie ha confirmado todavía.");
  if (pendientes.length) ayuda("Pendientes de confirmar", pendientes.map((p) => p.nombre).join(", "));
  y = Math.max(ty, doc.getNumberOfPages() === primera ? y + lado : ty) + 6;

  const datos = [
    ["Comida", m.dieta, "comida"], ["Medicación", m.medicacion, "medicacion", true], ["Alergias", m.alergias, "alergias", true],
    ["Cuidados", m.cuidados, "cuidados"],
    ["Veterinario", [m.veterinario_nombre, m.veterinario_telefono].filter(Boolean).join("\n"), "veterinario"],
    ["Microchip", m.microchip, "microchip"], ["Señas", m.senas, "otros"],
    ...(m.campos_extra || []).map((d) => [d.nombre, d.valor, "otros"]),
  ].filter((d) => String(d[1] || "").trim()).map(([titulo, texto, icono, destacado]) => ({ titulo, texto: String(texto), icono, destacado }));
  if (!(m.dieta || m.medicacion || m.alergias || m.cuidados || m.veterinario_nombre))
    datos.push({ titulo: "Ficha sin completar", texto: "Faltan sus cuidados. Añádelos en alertapatas.es y descarga el plan otra vez.", icono: "alergias", destacado: true });
  planTarjetas(doc, datos, y, iconos);
}

async function pdfPlanDeEmergencia({ mascotas, personas, nombre, telefono, codigoTarjeta, enlacesFotos }) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  await usarLetraWeb(doc);
  const iconos = await planCargarIconos();
  const hoy = new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });

  // Cabecera
  doc.setFillColor(...PLAN.tinta); doc.rect(0, 0, 210, 46, "F");
  doc.setFillColor(...PLAN.naranja); doc.rect(0, 46, 210, 1.6, "F");
  dibujarLogo(doc, PLAN_X, 10, 44, PLAN.blanco);
  planLetra(doc, 27, "titulo", PLAN.blanco); doc.text("Plan de emergencia", PLAN_X, 31);
  planLetra(doc, 10.5, "normal", PLAN.blanco);
  doc.text("Si me pasa algo, aquí está lo que " + (mascotas.length === 1 ? "necesita mi mascota." : "necesitan mis mascotas."), PLAN_X, 39);
  doc.text(hoy, PLAN_X + PLAN_ANCHO, 15, { align: "right" });

  // Responsable y 112
  let y = 56;
  const medio = (PLAN_ANCHO - 4) / 2;
  const quien = planLineas(doc, nombre || "Sin nombre guardado", medio - 10, 13, "bold");
  const altoArriba = 20 + quien.length * 5.6 - 5.6 + (telefono ? 7 : 0);
  planCaja(doc, PLAN_X, y, medio, altoArriba);
  planLetra(doc, 9.5, "bold", PLAN.naranjaTexto); doc.text("Responsable", PLAN_X + 5, y + 7.5);
  planLetra(doc, 13, "bold"); quien.forEach((l, i) => doc.text(l, PLAN_X + 5, y + 14 + i * 5.6));
  if (telefono) { planLetra(doc, 13); doc.text(textoWeb(doc, telefono), PLAN_X + 5, y + 14 + quien.length * 5.6 + 1); }
  doc.setFillColor(...PLAN.rojo); doc.roundedRect(PLAN_X + medio + 4, y, medio, altoArriba, 4, 4, "F");
  planLetra(doc, 9.5, "bold", PLAN.blanco); doc.text("Si es urgente", PLAN_X + medio + 9, y + 7.5);
  planLetra(doc, 20, "titulo", PLAN.blanco); doc.text("Llama al 112", PLAN_X + medio + 9, y + 16.5);
  y += altoArriba + 12;

  // Contactos
  y = planTitulo(doc, "Contactos de confianza", y);
  if (!personas.length) y = planDato(doc, { titulo: "Aún no hay contactos", texto: "Añádelos en alertapatas.es y descarga el plan otra vez.", icono: "contactos", destacado: true }, PLAN_X, y, PLAN_ANCHO, iconos);
  personas.forEach((p, i) => { y = planContacto(doc, p, i + 1, mascotas, y, iconos); });

  // Lista de mascotas: la página se escribe al final, cuando ya se sabe cuál es
  y = planSitio(doc, y + 9, 26);
  y = planTitulo(doc, mascotas.length === 1 ? "Mi mascota" : "Mis mascotas", y);
  const indice = [];
  for (const m of mascotas) {
    y = planSitio(doc, y, 18);
    planCaja(doc, PLAN_X, y, PLAN_ANCHO, 18);
    await planFoto(doc, m, enlacesFotos, PLAN_X + 3, y + 3, 12);
    const linea = planLineas(doc, m.nombre, 120, 12.5, "bold");
    planLetra(doc, 12.5, "bold"); doc.text(linea[0] + (linea.length > 1 ? "…" : ""), PLAN_X + 20, y + 8);
    planLetra(doc, 10, "normal", PLAN.gris); doc.text(nombreDeEspecie(m.especie), PLAN_X + 20, y + 13.2);
    indice.push({ pagina: doc.getNumberOfPages(), y: y + 10.8 });
    y += 21;
  }

  // QR de la tarjeta de emergencia
  if (codigoTarjeta) {
    y = planSitio(doc, y + 2, 42);
    planCaja(doc, PLAN_X, y, PLAN_ANCHO, 40, PLAN.suave);
    dibujarQR(doc, AP_CONFIG.web + "/t/" + codigoTarjeta, PLAN_X + 4, y + 4, 32, PLAN.tinta);
    planLetra(doc, 13, "bold"); doc.text("Avisa a todos a la vez", PLAN_X + 43, y + 13);
    planLetra(doc, 11);
    doc.text(planLineas(doc, "Escanea el QR de su tarjeta de emergencia con la cámara del móvil y avisaremos a sus contactos de confianza.", PLAN_ANCHO - 50, 11), PLAN_X + 43, y + 20, { lineHeightFactor: 1.35 });
  }

  for (const [i, m] of mascotas.entries()) {
    doc.addPage();
    const pagina = doc.getNumberOfPages();
    await planPaginaMascota(doc, m, personas, enlacesFotos, iconos);
    const fin = doc.getNumberOfPages();
    doc.setPage(indice[i].pagina);
    planLetra(doc, 10.5, "bold", PLAN.naranjaTexto);
    doc.text("Página " + pagina, PLAN_X + PLAN_ANCHO - 6, indice[i].y, { align: "right" });
    doc.setPage(fin);
  }

  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setDrawColor(...PLAN.linea); doc.setLineWidth(0.3); doc.line(PLAN_X, 283, PLAN_X + PLAN_ANCHO, 283);
    planLetra(doc, 8.5, "normal", PLAN.gris);
    doc.text("Documento privado. Compártelo solo con tus contactos de confianza.", PLAN_X, 289);
    doc.text(i + " de " + paginas, PLAN_X + PLAN_ANCHO, 289, { align: "right" });
  }
  const archivo = mascotas.length === 1 ? "plan-de-emergencia-" + nombreDeArchivo(mascotas[0].nombre) : "plan-de-emergencia";
  doc.save(archivo + ".pdf");
}
