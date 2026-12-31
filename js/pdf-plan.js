/*
  pdf-plan.js: la hoja de cuidados en PDF, con el estilo de la web. Es para quien cuida sin cuenta o sin internet.
  Arriba, la fecha de los datos, el responsable y un contacto de reserva. Después, las mascotas elegidas,
  varias por página si caben, y el QR de la tarjeta de emergencia. Los textos largos siguen en otra página: nunca se cortan.
*/
const PLAN = {
  tinta: [20, 33, 61], gris: [83, 91, 107], linea: [220, 225, 232], suave: [246, 247, 250], naranja: [255, 122, 26],
  naranjaSuave: [255, 240, 227], naranjaTexto: [166, 68, 0], blanco: [255, 255, 255],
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
  rectSuave(doc, x, y, w, h, 4, "FD");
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
// Foto con las esquinas redondeadas o, si no hay, el dibujo de su especie
async function planFoto(doc, m, enlacesFotos, x, y, lado) {
  const perfil = fotoDePerfil(m.fotos);
  const url = perfil && enlacesFotos?.[perfil.ruta];
  let foto = null;
  if (url) try { foto = await fotoCuadrada(url, 500); } catch { /* sin foto */ }
  if (foto) {
    doc.saveGraphicsState();
    rectSuave(doc, x, y, lado, lado, lado / 7, null); doc.clip(); doc.discardPath();
    doc.addImage(foto, "JPEG", x, y, lado, lado, m.id + "-foto");
    doc.restoreGraphicsState();
  } else {
    doc.setFillColor(...PLAN.naranjaSuave);
    rectSuave(doc, x, y, lado, lado, lado / 7, "F");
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
// Los datos cortos van de dos en dos; los largos, a todo el ancho. Cada fila lleva su altura.
function planFilas(doc, datos) {
  const medio = (PLAN_ANCHO - 4) / 2, filas = [];
  const alto = (d, ancho) => 10.5 + planLineas(doc, d.titulo, ancho - 17, 10.5, "bold").length * 4.8 + planLineas(doc, d.texto, ancho - 10, 11).length * PLAN_RENGLON;
  const corto = (d) => d && planLineas(doc, d.texto, medio - 10, 11).length <= 5;
  for (let i = 0; i < datos.length; i++) {
    if (corto(datos[i]) && corto(datos[i + 1])) {
      filas.push({ datos: [datos[i], datos[i + 1]], ancho: medio, alto: Math.max(alto(datos[i], medio), alto(datos[i + 1], medio)) });
      i++;
    } else filas.push({ datos: [datos[i]], ancho: PLAN_ANCHO, alto: alto(datos[i], PLAN_ANCHO) });
  }
  return filas;
}
function planTarjetas(doc, filas, y, iconos) {
  for (const f of filas) {
    if (f.datos.length === 1) { y = planDato(doc, f.datos[0], PLAN_X, y, PLAN_ANCHO, iconos); continue; }
    y = planSitio(doc, y, f.alto);
    f.datos.forEach((d, i) => planDato(doc, d, PLAN_X + i * (f.ancho + 4), y, f.ancho, iconos, f.alto));
    y += f.alto + 4;
  }
  return y;
}

// Lo que necesita una mascota, en el orden en que hace falta
function planDatosMascota(m) {
  const datos = [
    ["Comida", m.dieta, "comida"], ["Medicación", m.medicacion, "medicacion", true], ["Alergias", m.alergias, "alergias", true],
    ["Veterinario", [m.veterinario_nombre, m.veterinario_telefono].filter(Boolean).join("\n"), "veterinario"],
    ["Cuidados y manías", m.cuidados, "cuidados"],
    ...(m.campos_extra || []).map((d) => [d.nombre, d.valor, "otros"]),
    ["Microchip", m.microchip, "microchip"],
  ].filter((d) => String(d[1] || "").trim()).map(([titulo, texto, icono, destacado]) => ({ titulo, texto: String(texto), icono, destacado }));
  if (!(m.dieta || m.medicacion || m.alergias || m.cuidados))
    datos.push({ titulo: "Faltan sus cuidados", texto: m.sinDatos || "Añádelos en alertapatas.es y descarga la hoja otra vez.", icono: "alergias", destacado: true });
  return datos;
}
// Bloque de una mascota: foto, nombre y sus datos. Si cabe entero en una página, no se parte entre dos.
async function planMascota(doc, m, enlacesFotos, y, iconos) {
  const lado = 18, x = PLAN_X + lado + 5, ancho = PLAN_ANCHO - lado - 5;
  const filas = planFilas(doc, planDatosMascota(m));
  const nombre = planLineas(doc, m.nombre, ancho, 20, "titulo");
  const tipo = planLineas(doc, [nombreDeEspecie(m.especie), m.raza].filter(Boolean).join(" · "), ancho, 11);
  const cabeza = Math.max(lado, 2 + nombre.length * 8 + tipo.length * 5.2) + 4;
  const total = cabeza + filas.reduce((s, f) => s + f.alto + 4, 0) - 4;
  const minimo = cabeza + Math.min(filas[0].alto, 45);
  y = planSitio(doc, y, total <= PLAN_FIN - PLAN_INICIO ? total : minimo);
  await planFoto(doc, m, enlacesFotos, PLAN_X, y, lado);
  let ty = y + 8;
  planLetra(doc, 20, "titulo"); nombre.forEach((l) => { doc.text(l, x, ty); ty += 8; });
  planLetra(doc, 11, "normal", PLAN.gris); tipo.forEach((l) => { doc.text(l, x, ty - 1); ty += 5.2; });
  return planTarjetas(doc, filas, y + cabeza, iconos);
}

// A quién llamar: nombre y teléfono en su caja
function planLlamar(doc, titulo, persona, x, y, ancho, alto) {
  planCaja(doc, x, y, ancho, alto);
  planLetra(doc, 9.5, "bold", PLAN.naranjaTexto); doc.text(titulo, x + 5, y + 7.5);
  planLetra(doc, 13, "bold"); persona.lineas.forEach((l, i) => doc.text(l, x + 5, y + 14 + i * 5.6));
  if (persona.telefono) { planLetra(doc, 13); doc.text(textoWeb(doc, persona.telefono), x + 5, y + 15 + persona.lineas.length * 5.6); }
}

// cuida: si la descarga un contacto desde la alerta, su nombre; sigue: como en la carta
async function pdfHojaDeCuidados({ mascotas, nombre, telefono, reserva, codigoTarjeta, enlacesFotos, cuida, sigue }) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  await usarLetraWeb(doc);
  const iconos = await planCargarIconos();
  const hoy = new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });

  // Cabecera, con la fecha bien visible: así se sabe si la hoja se ha quedado antigua
  doc.setFillColor(...PLAN.tinta); doc.rect(0, 0, 210, 38, "F");
  doc.setFillColor(...PLAN.naranja); doc.rect(0, 38, 210, 1.6, "F");
  dibujarLogo(doc, PLAN_X, 9, 40, PLAN.blanco);
  planLetra(doc, 25, "titulo", PLAN.blanco); doc.text("Hoja de cuidados", PLAN_X, 29);
  planLetra(doc, 12, "bold");
  const fecha = "Datos del " + hoy, anchoFecha = doc.getTextWidth(fecha) + 10;
  doc.setFillColor(...PLAN.blanco); rectSuave(doc, PLAN_X + PLAN_ANCHO - anchoFecha, 20.5, anchoFecha, 11, 4, "F");
  doc.text(fecha, PLAN_X + PLAN_ANCHO - anchoFecha + 5, 27.5);

  // Responsable y contacto de reserva
  let y = 47;
  const ancho = reserva || cuida ? (PLAN_ANCHO - 4) / 2 : PLAN_ANCHO;
  const llamar = [["Responsable", nombre || "Sin nombre guardado", telefono], ...(reserva ? [["Si no contesta", reserva.nombre, reserva.telefono]] : cuida ? [["A su cargo ahora", cuida]] : [])]
    .map(([titulo, quien, tel]) => ({ titulo, telefono: tel, lineas: planLineas(doc, quien, ancho - 10, 13, "bold") }));
  const altoLlamar = Math.max(...llamar.map((p) => 14.5 + p.lineas.length * 5.6 + (p.telefono ? 5 : 0)));
  llamar.forEach((p, i) => planLlamar(doc, p.titulo, p, PLAN_X + i * (ancho + 4), y, ancho, altoLlamar));
  y += altoLlamar + 7;

  for (const [i, m] of mascotas.entries()) y = await planMascota(doc, m, enlacesFotos, y + (i ? 3 : 0), iconos);

  // QR de la tarjeta de emergencia
  if (codigoTarjeta) {
    y = planSitio(doc, y + 2, 34);
    planCaja(doc, PLAN_X, y, PLAN_ANCHO, 34, PLAN.suave);
    dibujarQR(doc, AP_CONFIG.web + "/t/" + codigoTarjeta, PLAN_X + 4, y + 2, 30, PLAN.tinta);
    const titulo = planLineas(doc, nombre ? "¿Le ha pasado algo a " + nombre + "?" : "¿Le ha pasado algo a su responsable?", PLAN_ANCHO - 50, 13, "bold").slice(0, 2);
    planLetra(doc, 13, "bold"); doc.text(titulo, PLAN_X + 40, y + 9);
    const texto = planLineas(doc, "Escanea este QR con la cámara del móvil y avisaremos a sus contactos de confianza. Si una persona está en peligro, llama al 112.", PLAN_ANCHO - 50, 11);
    planLetra(doc, 11); doc.text(texto, PLAN_X + 40, y + 9.5 + titulo.length * 6, { lineHeightFactor: 1.35 });
  }

  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setDrawColor(...PLAN.linea); doc.setLineWidth(0.3); doc.line(PLAN_X, 283, PLAN_X + PLAN_ANCHO, 283);
    planLetra(doc, 8.5, "normal", PLAN.gris);
    doc.text((i > 1 ? fecha + ". " : "") + "Documento privado. Si cambian sus cuidados, descarga una hoja nueva.", PLAN_X, 289);
    doc.text(i + " de " + paginas, PLAN_X + PLAN_ANCHO, 289, { align: "right" });
  }
  if (sigue && !await sigue()) throw new Error("Ya no está a su cargo");
  doc.save("hoja-de-cuidados" + (mascotas.length === 1 ? "-" + nombreDeArchivo(mascotas[0].nombre) : "") + ".pdf");
}

// ---------- La carta para quien cuide de una mascota (js/carta.js y js/alerta.js) ----------
const fechaCarta = (fecha) => new Date(fecha).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
// sigue: justo antes de guardarla se vuelve a preguntar si sigue autorizada; si no, no se entrega
async function pdfCarta({ mascota, texto, fecha, firma, enlacesFotos, sigue }) {
  await cargarLibrerias();
  const doc = nuevoPDF(), x = 24, ancho = 162, renglon = 6.85, fin = 272;
  await usarLetraWeb(doc);
  dibujarLogo(doc, x, 18, 34, PLAN.tinta);
  planLetra(doc, 10, "normal", PLAN.gris); doc.text(fechaCarta(fecha), x + ancho, 24, { align: "right" });
  await planFoto(doc, mascota, enlacesFotos, x, 38, 34);
  const nombre = planLineas(doc, mascota.nombre, ancho - 42, 30, "titulo").slice(0, 2);
  planLetra(doc, 12, "normal", PLAN.naranjaTexto); doc.text("Una carta para quien cuide de", x + 42, 51);
  planLetra(doc, 30, "titulo"); doc.text(nombre, x + 42, 64);
  let y = 78 + nombre.length * 12;
  // Renglón a renglón: un párrafo largo sigue en la página siguiente
  const escribir = (linea) => {
    if (y > fin) { doc.addPage(); y = 30; }
    planLetra(doc, 12.5); doc.text(linea, x, y); y += renglon;
  };
  for (const parrafo of texto.replace(/\r/g, "").split(/\n+/)) {
    if (!parrafo.trim()) continue;
    planLineas(doc, parrafo, ancho, 12.5).forEach(escribir);
    y += 4;
  }
  if (firma) {
    if (y + 4 > fin) { doc.addPage(); y = 30; }
    planLetra(doc, 15, "bold"); doc.text(planLineas(doc, firma, ancho, 15, "bold")[0], x, y + 4);
  }
  const paginas = doc.getNumberOfPages();
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setDrawColor(...PLAN.linea); doc.setLineWidth(0.3); doc.line(x, 280, x + ancho, 280);
    planLetra(doc, 9, "normal", PLAN.gris);
    doc.text("Su comida, medicación y teléfonos están en la hoja de cuidados.", x, 286);
    if (paginas > 1) doc.text(i + " de " + paginas, x + ancho, 286, { align: "right" });
  }
  if (sigue && !await sigue()) throw new Error("La carta ya no está disponible");
  doc.save("carta-" + nombreDeArchivo(mascota.nombre) + ".pdf");
}

// ---------- La autorización para el veterinario: BORRADOR, pendiente de que la revise un profesional ----------
// Una sola página. Los DNI, el límite de gasto, las casillas y las firmas van a mano: la web no los pide ni los guarda.
async function pdfAutorizacion({ mascota, nombre, telefono, contacto }) {
  await cargarLibrerias();
  const doc = nuevoPDF(), medio = (PLAN_ANCHO - 4) / 2, x2 = PLAN_X + medio + 4;
  await usarLetraWeb(doc);
  const linea = (x, y, ancho) => { doc.setDrawColor(...PLAN.gris); doc.setLineWidth(0.25); doc.line(x, y, x + ancho, y); };
  // En una línea y sin cortar nombres: si no cabe, letra más pequeña
  const escribir = (texto, x, y, ancho, tam, estilo, color) => {
    const limpio = textoWeb(doc, texto);
    planLetra(doc, tam, estilo, color);
    while (tam > 5 && doc.getTextWidth(limpio) > ancho) planLetra(doc, tam -= 0.5, estilo, color);
    doc.text(limpio, x, y);
  };
  const titulo = (texto, y) => { planLetra(doc, 13, "bold"); doc.text(texto, PLAN_X, y); };
  const casilla = (x, y, texto) => {
    doc.setDrawColor(...PLAN.tinta); doc.setLineWidth(0.4); doc.setFillColor(...PLAN.blanco); doc.rect(x, y - 3.8, 4.6, 4.6, "FD");
    planLetra(doc, 11); doc.text(texto, x + 7.5, y);
  };

  doc.setFillColor(...PLAN.tinta); doc.rect(0, 0, 210, 38, "F");
  doc.setFillColor(...PLAN.naranja); doc.rect(0, 38, 210, 1.6, "F");
  dibujarLogo(doc, PLAN_X, 9, 40, PLAN.blanco);
  planLetra(doc, 23, "titulo", PLAN.blanco); doc.text("Autorización para el veterinario", PLAN_X, 29);

  // Quién autoriza y a quién. Lo que falte queda con su raya, para escribirlo
  const persona = (x, y, cabeza, p) => {
    planCaja(doc, x, y, medio, 34);
    planLetra(doc, 9.5, "bold", PLAN.naranjaTexto); doc.text(cabeza, x + 5, y + 7);
    [["Nombre", p.nombre], ["Teléfono", p.telefono], ["DNI o NIE", ""]].forEach(([dato, valor], i) => {
      const ty = y + 14.5 + i * 7.2;
      planLetra(doc, 9.5, "normal", PLAN.gris); doc.text(dato, x + 5, ty);
      if (valor) escribir(valor, x + 28, ty, medio - 33, 11, "bold");
      else linea(x + 28, ty + 0.8, medio - 33);
    });
  };
  persona(PLAN_X, 46, "Yo autorizo", { nombre, telefono });
  persona(x2, 46, "A esta persona", contacto || {});

  planCaja(doc, PLAN_X, 84, PLAN_ANCHO, 27);
  planLetra(doc, 9.5, "bold", PLAN.naranjaTexto); doc.text("Para cuidar de", PLAN_X + 5, 91);
  escribir(mascota.nombre, PLAN_X + 5, 99, medio - 10, 15, "bold");
  escribir([nombreDeEspecie(mascota.especie), mascota.raza].filter(Boolean).join(" · "), PLAN_X + 5, 105.5, medio - 10, 10.5, "normal", PLAN.gris);
  [["Microchip", mascota.microchip], ["Veterinario", mascota.veterinario_nombre], ["Su teléfono", mascota.veterinario_telefono]].forEach(([dato, valor], i) => {
    const ty = 91 + i * 7.2;
    planLetra(doc, 9.5, "normal", PLAN.gris); doc.text(dato, x2 + 5, ty);
    if (valor) escribir(valor, x2 + 30, ty, medio - 35, 10.5, "bold");
    else linea(x2 + 30, ty + 0.8, medio - 35);
  });

  let y = 121;
  titulo("Si no me localizan, esta persona puede:", y); y += 7.5;
  for (const punto of ["Ir a por " + mascota.nombre + " y acompañarle a un centro veterinario.",
    "Pedir y recibir información sobre su salud.",
    "Aceptar o rechazar las pruebas, los tratamientos y las operaciones que le proponga el veterinario."]) {
    doc.setFillColor(...PLAN.naranja); doc.circle(PLAN_X + 2, y - 1.3, 0.9, "F");
    const lineas = planLineas(doc, punto, PLAN_ANCHO - 8, 11);
    planLetra(doc, 11); doc.text(lineas, PLAN_X + 6, y, { lineHeightFactor: 1.35 }); y += lineas.length * 5.3 + 1.6;
  }

  y += 5; titulo("Cuánto puede gastar en mi nombre", y); y += 8;
  casilla(PLAN_X, y, "Hasta"); linea(PLAN_X + 20, y + 0.8, 30); planLetra(doc, 11); doc.text("€ en total", PLAN_X + 52, y);
  casilla(x2, y, "Lo que haga falta, sin límite"); y += 7.5;
  planLetra(doc, 10, "normal", PLAN.gris); doc.text("Esos gastos los pago yo. Por encima de esa cantidad hay que hablar antes conmigo.", PLAN_X, y);

  y += 11; titulo("Si el veterinario recomienda la eutanasia para que no sufra", y); y += 8;
  casilla(PLAN_X, y, "Puede autorizarla"); casilla(x2, y, "No puede autorizarla");

  y += 12; titulo("Hasta cuándo vale", y); y += 7;
  planLetra(doc, 11); doc.text("Desde el día de la firma hasta que yo la anule por escrito. Si me localizan, decido yo.", PLAN_X, y);

  y += 8;
  const firma = (x, cabeza) => {
    planCaja(doc, x, y, medio, 41);
    planLetra(doc, 10.5, "bold"); doc.text(cabeza, x + 5, y + 7);
    planLetra(doc, 9.5, "normal", PLAN.gris); doc.text("Lugar y fecha", x + 5, y + 15); linea(x + 30, y + 15.8, medio - 35);
    doc.text("Firma", x + 5, y + 23);
  };
  firma(PLAN_X, "Quien autoriza"); firma(x2, "Quien acepta");

  doc.setDrawColor(...PLAN.linea); doc.setLineWidth(0.3); doc.line(PLAN_X, 283, PLAN_X + PLAN_ANCHO, 283);
  planLetra(doc, 8.5, "bold", PLAN.naranjaTexto); doc.text("Borrador pendiente de revisión por un profesional. No lo uses todavía.", PLAN_X, 289);

  // Marca de agua, encima de todo para que no se pueda pasar por alto
  doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.13 }));
  planLetra(doc, 112, "titulo", PLAN.naranjaTexto); doc.text("BORRADOR", 48, 238, { angle: 52 });
  doc.restoreGraphicsState();
  doc.save("borrador-autorizacion-" + nombreDeArchivo(mascota.nombre) + ".pdf");
}
