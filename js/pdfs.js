/*
  pdfs.js: crea los PDF para imprimir desde "Mi cuenta"
    1. Placa para la puerta de casa (rojo y blanco, perro bombero, QR a la web y 112)
    2. Placa para el collar de cada mascota (delante el nombre, detrás el QR)
    3. Tarjeta y llavero del propietario (con QR, para la cartera, las llaves o la mochila)
    4. Cartel de búsqueda (A4 con foto, para imprimir y repartir si se pierde)
  Usa dos librerías que solo se cargan al pulsar el botón (así la página va rápida):
    js/jspdf.umd.min.js → crea el PDF
    js/qrcode.js        → calcula el dibujo del código QR
  Todas las medidas están en milímetros.
*/
const DOMINIO = AP_CONFIG.web;          // a dónde llevan los QR
const COLOR = {
  tinta: [20, 33, 61], naranja: [255, 122, 26], naranjaOscuro: [184, 78, 0], amarillo: [255, 192, 105],
  menta: [60, 207, 165], crema: [255, 248, 239], blanco: [255, 255, 255], gris: [91, 97, 120],
};

// ---------- Cargar las librerías la primera vez ----------
function cargarScript(src) {
  return new Promise((ok, fallo) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = fallo;
    document.head.append(s);
  });
}
let cargaPDF = null;
async function cargarLibrerias() {
  if (!cargaPDF) cargaPDF = (async () => {
    if (!window.jspdf) await cargarScript("js/jspdf.umd.min.js");
    if (!window.qrcode) await cargarScript("js/qrcode.js");
    await cargarLogo();
  })().catch(error => { cargaPDF = null; throw error; });
  return cargaPDF;
}

// Lee los dos trazos del logo (símbolo y nombre) de img/logo.svg, el mismo archivo que usa la web
let trazosLogo = null;
async function cargarLogo() {
  if (trazosLogo) return trazosLogo;
  const respuesta = await fetch("/img/logo.svg");
  if (!respuesta.ok) throw new Error("No se ha podido cargar el logo");
  const svg = new DOMParser().parseFromString(await respuesta.text(), "image/svg+xml");
  const trazo = (id) => svg.getElementById(id).getAttribute("d");
  trazosLogo = { simbolo: trazo("logo-simbolo"), nombre: trazo("logo-nombre") };
  return trazosLogo;
}
function nuevoPDF() {
  return new window.jspdf.jsPDF({ unit: "mm", format: "a4" });
}

// ---------- Ayudas de dibujo ----------
function color(doc, tipo, c) {
  if (tipo === "relleno") doc.setFillColor(...c);
  if (tipo === "linea") doc.setDrawColor(...c);
  if (tipo === "texto") doc.setTextColor(...c);
}

// Dibuja un QR de "tam" mm con la esquina de arriba a la izquierda en (x, y)
function dibujarQR(doc, texto, x, y, tam, c = COLOR.tinta) {
  const qr = window.qrcode(0, "M");
  qr.addData(texto);
  qr.make();
  const n = qr.getModuleCount();
  // El tamaño incluye una zona blanca libre de cuatro módulos a cada lado.
  const celda = tam / (n + 8);
  color(doc, "relleno", COLOR.blanco);
  doc.rect(x, y, tam, tam, "F");
  x += 4 * celda; y += 4 * celda;
  color(doc, "relleno", c);
  for (let fila = 0; fila < n; fila++) {
    for (let col = 0; col < n; col++) {
      // +0.02 para que no queden rayitas blancas entre cuadros
      if (qr.isDark(fila, col)) doc.rect(x + col * celda, y + fila * celda, celda + 0.02, celda + 0.02, "F");
    }
  }
}

// Dibuja una huella con el centro en (x, y). "t" es el tamaño aproximado
function dibujarHuella(doc, x, y, t, c) {
  color(doc, "relleno", c);
  doc.ellipse(x, y + t * 0.18, t * 0.3, t * 0.24, "F");               // almohadilla
  [[-0.36, -0.12], [-0.13, -0.33], [0.13, -0.33], [0.36, -0.12]].forEach(([dx, dy]) =>
    doc.ellipse(x + dx * t, y + dy * t, t * 0.11, t * 0.14, "F"));      // dedos
}

// Medidas del logo dentro de img/logo.svg: el logo entero y solo el símbolo
const LOGO = { x: 18, y: 15, ancho: 1164, alto: 178 };
const SIMBOLO = { x: 18, y: 15, ancho: 255, alto: 178 };

// Pasa un trazo del SVG (M, L, Q, C, Z) a los pasos que entiende el PDF, en milímetros
function trazoParaPDF(d, zona, x, y, escala) {
  const pasos = [];
  let px = 0, py = 0;
  for (const [, letra, numeros] of d.matchAll(/([MLQCZ])([^MLQCZ]*)/g)) {
    if (letra === "Z") { pasos.push({ op: "h" }); continue; }
    const c = numeros.trim().split(/\s+/).map((n, i) => i % 2 ? y + (n - zona.y) * escala : x + (n - zona.x) * escala);
    if (letra === "Q") {   // el PDF no tiene curvas de un solo punto: se convierten en curvas de dos
      const [qx, qy, fx, fy] = c;
      pasos.push({ op: "c", c: [px + (qx - px) * 2 / 3, py + (qy - py) * 2 / 3, fx + (qx - fx) * 2 / 3, fy + (qy - fy) * 2 / 3, fx, fy] });
    } else pasos.push({ op: letra.toLowerCase(), c });
    [px, py] = c.slice(-2);
  }
  return pasos;
}

// Logo entero (símbolo + nombre) de "ancho" mm, con la esquina de arriba a la izquierda en (x, y). Es vectorial.
function dibujarLogo(doc, x, y, ancho, cNombre, cSimbolo = COLOR.naranja) {
  const escala = ancho / LOGO.ancho;
  color(doc, "relleno", cSimbolo);
  doc.path(trazoParaPDF(trazosLogo.simbolo, LOGO, x, y, escala)).fillEvenOdd();
  color(doc, "relleno", cNombre);
  doc.path(trazoParaPDF(trazosLogo.nombre, LOGO, x, y, escala)).fill();
}
const altoLogo = (ancho) => ancho * LOGO.alto / LOGO.ancho;

// Solo el símbolo, de "ancho" mm, con el centro en (x, y)
function dibujarSimbolo(doc, x, y, ancho, c = COLOR.naranja) {
  const escala = ancho / SIMBOLO.ancho;
  color(doc, "relleno", c);
  doc.path(trazoParaPDF(trazosLogo.simbolo, SIMBOLO, x - ancho / 2, y - SIMBOLO.alto * escala / 2, escala)).fillEvenOdd();
}

// Texto centrado que se hace más pequeño si no cabe en "ancho"
function textoQueQuepa(doc, texto, x, y, ancho, tamMax) {
  let tam = tamMax;
  doc.setFontSize(tam);
  while (doc.getTextWidth(texto) > ancho && tam > 6) { tam = Math.max(6, tam - 1); doc.setFontSize(tam); }
  if (doc.getTextWidth(texto) > ancho) {
    const caracteres = [...texto];
    while (caracteres.length && doc.getTextWidth(caracteres.join("") + "...") > ancho) caracteres.pop();
    texto = caracteres.join("") + "...";
  }
  doc.text(texto, x, y, { align: "center", baseline: "middle" });
}

function lineaDeCorte(doc) {
  color(doc, "linea", [170, 170, 170]);
  doc.setLineWidth(0.2);
  doc.setLineDashPattern([1.5, 1.5], 0);
}
function sinRayas(doc) { doc.setLineDashPattern([], 0); }

function pieDePagina(doc, texto) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  color(doc, "texto", COLOR.gris);
  doc.text(texto, 105, 287, { align: "center" });
}

// ======================================================
// 1. PLACA PARA PUERTA (rojo y blanco de emergencia, con el perro bombero)
// ======================================================
const ROJO = [227, 6, 19], NEGRO = [22, 22, 22];

// Convierte un dibujo .svg de la web en una imagen PNG que el PDF puede usar
async function svgAPng(url, anchoPx) {
  const img = new Image();
  img.src = url;
  await img.decode();
  const alto = Math.round(anchoPx * (img.naturalHeight || 1) / (img.naturalWidth || 1));
  const lienzo = document.createElement("canvas");
  lienzo.width = anchoPx; lienzo.height = alto;
  lienzo.getContext("2d").drawImage(img, 0, 0, anchoPx, alto);
  return lienzo.toDataURL("image/png");
}

// Dibujo en blanco y negro de cada especie (archivos en img/emojis, el nombre es el código del emoji)
const DIBUJO_ESPECIE = { perro: "1f415", gato: "1f408", conejo: "1f407" };
function dibujoDeEspecie(valor) {
  if (DIBUJO_ESPECIE[valor]) return DIBUJO_ESPECIE[valor];
  return emojiDeEspecie(valor).codePointAt(0).toString(16);
}

// enlace: dirección de su QR (alertapatas.es/c/CODIGO) o null si la familia eligió «sin QR»
async function pdfCartelPuerta(mascotas, enlace = null) {
  if (mascotas.length === 0) throw Error("No hay mascotas");
  await cargarLibrerias();
  const doc = nuevoPDF();

  // Cuántas hay de cada tipo. Caben 4 casillas: si hay más especies, las últimas van juntas en «Otros»
  const cuenta = {};
  mascotas.forEach((m) => (cuenta[m.especie] = (cuenta[m.especie] || 0) + 1));
  let grupos = Object.entries(cuenta).sort((x, y) => y[1] - x[1])
    .map(([esp, n]) => ({ dibujo: dibujoDeEspecie(esp), n, texto: especieConCantidad(esp, n).replace(/^\d+ /, "") }));
  if (grupos.length > 4) {
    const resto = grupos.slice(3).reduce((suma, g) => suma + g.n, 0);
    grupos = grupos.slice(0, 3).concat({ dibujo: "1f43e", n: resto, texto: resto === 1 ? "otro" : "otros" });
  }

  // Dibujos (se cargan de la web y se pasan a imagen)
  const [perro, telefono, ...iconos] = await Promise.all([
    svgAPng("img/perro-bombero.svg", 800),
    svgAPng("img/telefono.svg", 96),
    ...grupos.map((g) => svgAPng("img/emojis/" + g.dibujo + ".svg", 200).catch(() => svgAPng("img/emojis/1f43e.svg", 200))),
  ]);

  // Placa roja con borde negro y línea blanca por dentro
  doc.setLineWidth(1.5);
  color(doc, "relleno", ROJO); color(doc, "linea", NEGRO);
  doc.roundedRect(8, 8, 194, 281, 10, 10, "FD");
  color(doc, "linea", COLOR.blanco); doc.setLineWidth(1);
  doc.roundedRect(12.5, 12.5, 185, 272, 7, 7, "S");

  // Título
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.blanco);
  textoQueQuepa(doc, "EN CASO DE", 105, 33, 170, 44);
  textoQueQuepa(doc, "EMERGENCIA", 105, 51, 170, 44);

  // Perro bombero en un recuadro blanco
  color(doc, "relleno", COLOR.blanco); color(doc, "linea", NEGRO); doc.setLineWidth(1);
  doc.roundedRect(33, 62, 144, 88, 16, 16, "FD");
  doc.addImage(perro, "PNG", 105 - 48, 68, 96, 81.6);

  // Aquí viven + casillas
  color(doc, "texto", COLOR.blanco);
  doc.setFontSize(24);
  textoQueQuepa(doc, mascotas.length === 1 ? "EN ESTA CASA VIVE" : "EN ESTA CASA VIVEN", 105, 163, 170, 24);

  const hueco = 5, ancho = (166 - hueco * (grupos.length - 1)) / grupos.length;
  const anchoCaja = Math.min(ancho, 52);
  const inicio = 105 - (anchoCaja * grupos.length + hueco * (grupos.length - 1)) / 2;
  grupos.forEach((g, i) => {
    const x = inicio + i * (anchoCaja + hueco), y = 173;
    color(doc, "relleno", COLOR.blanco); color(doc, "linea", NEGRO); doc.setLineWidth(1);
    doc.roundedRect(x, y, anchoCaja, 56, 5, 5, "FD");
    doc.addImage(iconos[i], "PNG", x + anchoCaja / 2 - 9.5, y + 3, 19, 19);
    doc.setFont("helvetica", "bold"); color(doc, "texto", ROJO);
    doc.setFontSize(32);
    doc.text(String(g.n), x + anchoCaja / 2, y + 32, { align: "center", baseline: "middle" });
    color(doc, "texto", NEGRO); doc.setFontSize(12);
    const lineas = doc.splitTextToSize(g.texto.toUpperCase(), anchoCaja - 4).slice(0, 2);
    doc.text(lineas, x + anchoCaja / 2, y + (lineas.length > 1 ? 44 : 47), { align: "center", baseline: "middle", lineHeightFactor: 1.1 });
  });

  // Lema
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.blanco);
  textoQueQuepa(doc, mascotas.length === 1 ? "QUE NECESITA AYUDA" : "QUE NECESITAN AYUDA", 105, 234, 170, 13);
  textoQueQuepa(doc, "¡Ayúdanos a salir por patas!", 105, 243, 170, 20);

  // Pie blanco: QR a la web, nombre y 112
  color(doc, "relleno", COLOR.blanco);
  doc.roundedRect(12.5, 250, 185, 34.5, 7, 7, "F");
  doc.rect(12.5, 250, 185, 10, "F");
  // Con QR: lleva a la página de esta casa («Avisar a su familia»). Sin QR: el texto se corre a la izquierda.
  const xTexto = enlace ? 52 : 22;
  if (enlace) dibujarQR(doc, enlace, 19, 253.5, 27, NEGRO);
  dibujarLogo(doc, xTexto, 256.5, 74, NEGRO, NEGRO);   // en negro: el naranja no pega con el rojo de emergencia
  doc.setFont("helvetica", "normal"); doc.setFontSize(12); color(doc, "texto", COLOR.gris);
  doc.text(enlace ? "Escanea para avisar a su familia" : "Protege a tus mascotas · alertapatas.es", xTexto, 274, { baseline: "middle" });

  color(doc, "relleno", ROJO); color(doc, "linea", NEGRO); doc.setLineWidth(1);
  doc.roundedRect(145, 257, 46, 20, 4, 4, "FD");
  doc.addImage(telefono, "PNG", 149, 261, 12, 12);
  doc.setFont("helvetica", "bold"); doc.setFontSize(30); color(doc, "texto", COLOR.blanco);
  doc.text("112", 177, 267.5, { align: "center", baseline: "middle" });

  if (AP_CONFIG.modoPruebas) { color(doc, "texto", NEGRO); doc.setFont("helvetica", "bold"); textoQueQuepa(doc, "PRUEBA V2 · NO USAR EN EMERGENCIAS", 105, 281, 178, 9); }
  doc.save("placa-puerta-alertapatas.pdf");
}

// ======================================================
// 2. PLACA PARA EL COLLAR (una por mascota)
// ======================================================
function dibujarPlaca(doc, m, cx, cy, d, dx) {
  const r = d / 2;
  if (!m.codigo_placa) throw Error("Falta código de mascota");
  const enlace = DOMINIO + "/p/" + m.codigo_placa;

  // --- Delante: el nombre ---
  lineaDeCorte(doc); doc.circle(cx, cy, r + 1.5, "S"); sinRayas(doc);
  color(doc, "relleno", COLOR.naranja); doc.circle(cx, cy, r, "F");
  dibujarSimbolo(doc, cx, cy - r * 0.55, r * 0.62, COLOR.tinta);
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.tinta);
  textoQueQuepa(doc, m.nombre.toUpperCase(), cx, cy + r * 0.02, d * 0.78, d * 1.1);
  doc.setFont("helvetica", "normal");
  textoQueQuepa(doc, AP_CONFIG.modoPruebas ? "PRUEBA V2" : "AlertaPatas", cx, cy + r * 0.6, d * 0.5, d * 0.28);

  // --- Detrás: el QR ---
  const bx = cx + dx;
  lineaDeCorte(doc); doc.circle(bx, cy, r + 1.5, "S"); sinRayas(doc);
  color(doc, "relleno", COLOR.blanco); color(doc, "linea", COLOR.tinta); doc.setLineWidth(0.6);
  doc.circle(bx, cy, r, "FD");
  const lado = d * 0.69;                                   // cabe dentro del círculo
  dibujarQR(doc, enlace, bx - lado / 2, cy - lado / 2 + r * 0.04, lado);
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.tinta);
  textoQueQuepa(doc, "ESCANEA", bx, cy - r * 0.78, d * 0.50, d * 0.22);
  doc.setFont("helvetica", "normal");
  textoQueQuepa(doc, m.codigo_placa, bx, cy + r * 0.8, d * 0.4, d * 0.2);
}

async function pdfPlaca(m) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  color(doc, "texto", COLOR.tinta); doc.setFont("helvetica", "bold"); doc.setFontSize(22);
  textoQueQuepa(doc, "Placa de " + m.nombre, 105, 22, 185, 22);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); color(doc, "texto", COLOR.gris);
  doc.text([
    "A la izquierda, la cara de delante; a la derecha, la de detrás. Están a tamaño real: imprime al 100 %",
    "(sin \"ajustar a la página\"). Recorta por la línea de puntos y pega una cara con la otra.",
    "Preferiblemente 32 o 38 mm. Comprueba la lectura del QR antes de usarlo.",
    "El QR lleva a la ficha de tu mascota.",
  ], 105, 32, { align: "center", lineHeightFactor: 1.5 });

  [[25, 72], [32, 120], [38, 178]].forEach(([d, y]) => {
    dibujarPlaca(doc, m, 70, y, d, 70);
    doc.setFontSize(10); color(doc, "texto", COLOR.gris);
    doc.text(d + " mm", 105, y, { align: "center", baseline: "middle" });
  });

  pieDePagina(doc, AP_CONFIG.modoPruebas ? "PRUEBA V2 · No usar en emergencias reales." : "AlertaPatas · El diseño es vectorial: también sirve para grabarlo con láser.");
  doc.save("placa-" + m.nombre.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/gi, "-") + ".pdf");
}

// ======================================================
// 3. TARJETA Y LLAVERO DEL PROPIETARIO (en el mismo PDF)
//    Tarjeta de 85,6 × 54 mm para la cartera y llavero de 38 × 64 mm para las
//    llaves o la mochila. Llevan el QR de /t/CODIGO. No llevan el nombre ni ningún dato:
//    el nombre solo sale en el título del PDF, para saber de quién es.
// ======================================================
async function pdfTarjetaYLlavero(codigoTarjeta, nombre) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  const enlace = DOMINIO + "/t/" + codigoTarjeta;

  color(doc, "texto", COLOR.tinta); doc.setFont("helvetica", "bold"); doc.setFontSize(22);
  if (!codigoTarjeta) throw Error("Falta código de tarjeta");
  textoQueQuepa(doc, nombre ? "Tarjeta y llavero de " + nombre : "Tu tarjeta y tu llavero AlertaPatas", 105, 20, 185, 22);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); color(doc, "texto", COLOR.gris);
  doc.text([
    "Imprime al 100 % (sin \"ajustar a la página\"). Recorta por la línea de puntos y pega las dos caras.",
    "Mejor si lo plastificas. Elige lo que prefieras: la tarjeta para la cartera o el llavero.",
  ], 105, 29, { align: "center", lineHeightFactor: 1.5 });

  // Tarjeta para la cartera: se dobla por la línea naranja
  subtitulo(doc, "Tarjeta para la cartera (dobla por la línea naranja)", 50);
  dibujarTarjeta(doc, enlace, codigoTarjeta, 58);

  // Dos llaveros (llaves y mochila): delante y detrás de cada uno
  subtitulo(doc, "Dos llaveros, para las llaves y la mochila (haz el agujero en el círculo)", 137);
  const W = 38, H = 64;
  dibujarLlavero(doc, enlace, 14, 14 + W + 6, 145, W, H);
  dibujarLlavero(doc, enlace, 210 - 14 - 2 * W - 6, 210 - 14 - W, 145, W, H);

  pieDePagina(doc, AP_CONFIG.modoPruebas ? "PRUEBA V2 · No usar en emergencias reales." : "AlertaPatas · Permite pedir ayuda o registrar un objeto encontrado.");
  doc.save("tarjeta-y-llavero-alertapatas.pdf");
}

function subtitulo(doc, texto, y) {
  doc.setFont("helvetica", "bold"); doc.setFontSize(11); color(doc, "texto", COLOR.tinta);
  doc.text(texto, 105, y, { align: "center" });
}

// Tarjeta de 85,6 × 54 mm (como una tarjeta de crédito): delante a la izquierda, detrás a la derecha
function dibujarTarjeta(doc, enlace, codigoTarjeta, y) {
  const W = 85.6, H = 54, x1 = (210 - 2 * W) / 2, x2 = x1 + W;
  // --- Delante ---
  color(doc, "relleno", COLOR.tinta); doc.roundedRect(x1, y, W, H, 3, 3, "F");
  doc.rect(x1 + W - 4, y, 4, H, "F");
  dibujarLogo(doc, x1 + 6, y + 5, 38, COLOR.blanco);
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.amarillo); doc.setFontSize(15);
  doc.text("SI ME PASA ALGO...", x1 + 6, y + 21);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.6); color(doc, "texto", COLOR.blanco);
  doc.text(doc.splitTextToSize(
    "...hay mascotas en casa que dependen de mí y necesitan que alguien las cuide. " +
    "Por favor, escanea el código del reverso para avisar a mis contactos de confianza.", W - 12),
    x1 + 6, y + 29, { lineHeightFactor: 1.35 });
  if (AP_CONFIG.modoPruebas) { color(doc, "texto", COLOR.amarillo); doc.setFontSize(7); doc.text("PRUEBA V2 · NO USAR EN EMERGENCIAS", x1 + 6, y + 49); }

  // --- Detrás ---
  color(doc, "relleno", COLOR.crema); doc.rect(x2, y, 4, H, "F");
  doc.roundedRect(x2, y, W, H, 3, 3, "F");
  color(doc, "relleno", COLOR.blanco); doc.roundedRect(x2 + 4, y + 5, 40, 40, 2, 2, "F");
  dibujarQR(doc, enlace, x2 + 6, y + 7, 36);
  color(doc, "texto", COLOR.naranjaOscuro); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
  doc.text("1. ¿Es urgente?", x2 + 48, y + 11);
  color(doc, "texto", COLOR.tinta); doc.setFontSize(13); doc.text("Llama al 112", x2 + 48, y + 17);
  color(doc, "texto", COLOR.naranjaOscuro); doc.setFontSize(10); doc.text("2. Escanea el QR", x2 + 48, y + 26);
  doc.setFont("helvetica", "normal"); color(doc, "texto", COLOR.tinta); doc.setFontSize(7.5);
  doc.text(doc.splitTextToSize("si me pasa algo o encuentras mis cosas.", 34), x2 + 48, y + 31);
  color(doc, "texto", COLOR.gris); doc.setFontSize(6.5);
  textoQueQuepa(doc, DOMINIO.replace("https://", "") + "/t/" + codigoTarjeta, x2 + W / 2, y + 50, W - 8, 6.5);

  // Líneas de corte y de doblez
  lineaDeCorte(doc); doc.rect(x1 - 1, y - 1, 2 * W + 2, H + 2, "S");
  color(doc, "linea", COLOR.naranja); doc.line(x2, y - 6, x2, y + H + 6); sinRayas(doc);
  doc.setFontSize(8); color(doc, "texto", COLOR.naranjaOscuro);
  doc.text("doblar", x2, y + H + 10, { align: "center" });

}

function dibujarLlavero(doc, enlace, x1, x2, y, W, H) {
  const agujero = (x) => {
    color(doc, "relleno", COLOR.blanco); doc.circle(x + W / 2, y + 6, 2.6, "F");
    lineaDeCorte(doc); doc.circle(x + W / 2, y + 6, 2.6, "S"); sinRayas(doc);
  };

  // --- Delante ---
  color(doc, "relleno", COLOR.tinta); doc.roundedRect(x1, y, W, H, 5, 5, "F");
  agujero(x1);
  dibujarLogo(doc, x1 + 4, y + 15, W - 8, COLOR.blanco);
  doc.setFont("helvetica", "bold");
  color(doc, "texto", COLOR.amarillo); doc.setFontSize(11.5);
  doc.text(["SI ME PASA", "ALGO..."], x1 + W / 2, y + 32, { align: "center", lineHeightFactor: 1.15 });
  doc.setFont("helvetica", "normal"); doc.setFontSize(6.6); color(doc, "texto", COLOR.blanco);
  doc.text(doc.splitTextToSize(
    "...hay mascotas en casa que dependen de mí. Escanea el QR del otro lado para avisar a mis contactos de confianza.", W - 6),
    x1 + W / 2, y + 44, { align: "center", lineHeightFactor: 1.3 });

  // --- Detrás ---
  color(doc, "relleno", COLOR.crema); doc.roundedRect(x2, y, W, H, 5, 5, "F");
  agujero(x2);
  color(doc, "relleno", COLOR.blanco); doc.roundedRect(x2 + 4, y + 11, W - 8, W - 8, 2, 2, "F");
  dibujarQR(doc, enlace, x2 + 5.5, y + 12.5, W - 11);
  color(doc, "texto", COLOR.naranjaOscuro); doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
  doc.text("¿Urgente? Llama al 112", x2 + W / 2, y + 46.5, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(6.4); color(doc, "texto", COLOR.tinta);
  doc.text(["Escanea el QR si me pasa", "algo o encuentras mis llaves", "o mi mochila."], x2 + W / 2, y + 50.5, { align: "center", lineHeightFactor: 1.2 });
  color(doc, "texto", COLOR.gris); doc.setFont("helvetica", "bold"); doc.setFontSize(6);
  doc.text(AP_CONFIG.modoPruebas ? "PRUEBA V2" : "alertapatas.es", x2 + W / 2, y + 60, { align: "center" });   // el código entero no cabe: ya va en el QR

  // Líneas de corte alrededor de cada cara
  lineaDeCorte(doc);
  doc.roundedRect(x1 - 0.8, y - 0.8, W + 1.6, H + 1.6, 5.5, 5.5, "S");
  doc.roundedRect(x2 - 0.8, y - 0.8, W + 1.6, H + 1.6, 5.5, 5.5, "S");
  sinRayas(doc);
  doc.setFontSize(8); color(doc, "texto", COLOR.gris);
  doc.text("delante", x1 + W / 2, y + H + 6, { align: "center" });
  doc.text("detrás", x2 + W / 2, y + H + 6, { align: "center" });
}

// ======================================================
// 4. CARTEL DE BÚSQUEDA (solo con el modo búsqueda activado)
//    Solo lleva datos públicos (los marcados con 👀 Público en la ficha).
//    datos = { mascota, telefono, foto } · foto es un enlace a la imagen (o null)
// ======================================================

// Convierte una foto en un cuadrado recortado por el centro (como una foto de perfil)
function fotoCuadrada(url, lado = 900) {
  return new Promise((ok) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = lado;
      const corte = Math.min(img.width, img.height);
      c.getContext("2d").drawImage(img, (img.width - corte) / 2, (img.height - corte) / 2, corte, corte, 0, 0, lado, lado);
      try { ok(c.toDataURL("image/jpeg", 0.88)); } catch { ok(null); }
    };
    img.onerror = () => ok(null);
    img.src = url;
  });
}

async function pdfCartelBusqueda({ mascota: m, telefono, foto }) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  // El cartel es de búsqueda: vale lo Público y lo marcado «Modo búsqueda» (SQL 31)
  const publico = (campo) => ["todos", "busqueda"].includes((m.visibilidad || {})[campo] || "todos");
  // El QR del cartel lleva a su ficha SIN teléfono (SQL 28): el teléfono solo se ve al escanear la placa
  const codigo = m.codigo_compartir || m.codigo_placa;
  const enlace = DOMINIO + "/p/" + codigo;

  // Fondo y marco
  color(doc, "relleno", COLOR.crema); doc.rect(0, 0, 210, 297, "F");
  color(doc, "linea", COLOR.naranja); doc.setLineWidth(3);
  doc.roundedRect(8, 8, 194, 281, 8, 8, "S");

  // Franja de arriba: ¿HAS VISTO A ...?
  color(doc, "relleno", COLOR.naranja); doc.roundedRect(8, 8, 194, 50, 8, 8, "F");
  doc.rect(8, 40, 194, 18, "F");
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.tinta);   // azul noche: sobre naranja se lee mucho mejor que el blanco
  textoQueQuepa(doc, "¿HAS VISTO A", 105, 22, 170, 26);
  textoQueQuepa(doc, m.nombre.toUpperCase() + "?", 105, 43, 180, 60);

  // Primero preparamos los textos, para saber cuánto sitio le queda a la foto
  const datos = [nombreDeEspecie(m.especie)];
  if (m.raza && publico("raza")) datos.push(m.raza);
  if (["macho", "hembra"].includes(m.sexo) && publico("sexo")) datos.push(m.sexo === "macho" ? "Macho" : "Hembra");
  doc.setFontSize(12);
  doc.setFont("helvetica", "normal");
  const senas = m.senas && publico("senas") ? doc.splitTextToSize(m.senas, 172).slice(0, 3) : [];
  doc.setFont("helvetica", "italic");
  const mensaje = m.mensaje_perdida ? doc.splitTextToSize("«" + m.mensaje_perdida.trim() + "»", 172).slice(0, 4) : [];
  const fecha = m.perdida_desde
    ? new Date(m.perdida_desde).toLocaleDateString("es-ES", { day: "numeric", month: "long" }) : null;
  const ALTO_LINEA = 5.5;
  const altoTextos = 10 + (senas.length ? 4 + senas.length * ALTO_LINEA : 0) +
    (fecha ? 9 : 0) + (mensaje.length ? 4 + mensaje.length * ALTO_LINEA : 0);

  // Foto (o una huella grande si no hay foto pública): tan grande como quepa
  const fy = 68, finTextos = 206;
  const lado = Math.max(60, Math.min(112, finTextos - fy - 10 - altoTextos));
  const fx = 105 - lado / 2;
  const imagen = foto ? await fotoCuadrada(foto) : null;
  color(doc, "relleno", COLOR.blanco); color(doc, "linea", COLOR.tinta); doc.setLineWidth(1.5);
  doc.roundedRect(fx - 3, fy - 3, lado + 6, lado + 6, 5, 5, "FD");
  if (imagen) doc.addImage(imagen, "JPEG", fx, fy, lado, lado);
  else dibujarHuella(doc, 105, fy + lado / 2, lado * 0.55, COLOR.naranja);

  // Cómo es, desde cuándo y el mensaje de la familia
  let y = fy + lado + 12;
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.tinta);
  textoQueQuepa(doc, datos.join(" · "), 105, y, 180, 18);
  y += 5;
  const parrafo = (lineas) => {
    doc.setFontSize(12);
    doc.text(lineas, 105, y + 4, { align: "center", baseline: "top", lineHeightFactor: 1.3 });
    y += 4 + lineas.length * ALTO_LINEA;
  };
  if (senas.length) { doc.setFont("helvetica", "normal"); color(doc, "texto", COLOR.tinta); parrafo(senas); }
  if (fecha) {
    y += 6;
    doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.naranjaOscuro);
    textoQueQuepa(doc, "Se busca desde el " + fecha, 105, y, 170, 15);
    y += 3;
  }
  if (mensaje.length) { doc.setFont("helvetica", "italic"); color(doc, "texto", COLOR.gris); parrafo(mensaje); }

  // Caja de abajo: QR + teléfono
  const cy = 214, alto = 38;
  color(doc, "relleno", COLOR.blanco); color(doc, "linea", COLOR.tinta); doc.setLineWidth(1.2);
  doc.roundedRect(20, cy, 170, alto, 5, 5, "FD");
  dibujarQR(doc, enlace, 24, cy + 4, alto - 8);
  const tx = 24 + alto - 8 + 7;
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.naranjaOscuro); doc.setFontSize(17);
  doc.text("ESCANEA EL QR", tx, cy + 11);
  doc.setFont("helvetica", "normal"); color(doc, "texto", COLOR.tinta); doc.setFontSize(11);
  doc.text("y avisa a su familia al momento, desde donde estés.", tx, cy + 18);
  if (telefono) {
    doc.setFont("helvetica", "bold"); doc.setFontSize(20);
    doc.text("o llama al " + telefono, tx, cy + 30);
  } else {
    doc.setFontSize(9.5); color(doc, "texto", COLOR.gris);
    doc.text(DOMINIO.replace("https://", "") + "/p/" + codigo, tx, cy + 29);
  }

  // Pie
  color(doc, "relleno", COLOR.tinta); doc.roundedRect(8, 258, 194, 31, 8, 8, "F");
  doc.rect(8, 258, 194, 12, "F");
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.blanco); doc.setFontSize(16);
  doc.text("¡Gracias por ayudar a que vuelva a casa!", 105, 268, { align: "center", baseline: "middle" });
  // Logo + "· www.alertapatas.es", centrado
  const anchoMarca = 34;
  doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  const web = "  ·  www.alertapatas.es", anchoWeb = doc.getTextWidth(web);
  const x0 = 105 - (anchoMarca + anchoWeb) / 2;
  color(doc, "texto", COLOR.amarillo); doc.text(web, x0 + anchoMarca, 280, { baseline: "middle" });
  dibujarLogo(doc, x0, 280 - altoLogo(anchoMarca) / 2, anchoMarca, COLOR.blanco);

  doc.save("cartel-busqueda-" + m.nombre.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/gi, "-") + ".pdf");
}
