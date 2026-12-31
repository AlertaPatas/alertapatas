/*
  pdfs.js: crea los PDF para imprimir desde "Mi cuenta"
    1. Cartel de emergencia para casa (rojo y blanco, en A6 o A5)
    2. Placa para el collar de cada mascota (cuadrada; delante el logo y, si se quiere, el teléfono; detrás el QR)
    3. Tarjeta o llavero del propietario (con QR, para la cartera, las llaves o la mochila)
    4. Cartel de búsqueda (A4 con foto, para imprimir y repartir si se pierde)
  Usa dos librerías que solo se cargan al pulsar el botón (así la página va rápida):
    js/jspdf.umd.min.js → crea el PDF
    js/qrcode.js        → calcula el dibujo del código QR
  Todas las medidas están en milímetros.
*/
const DOMINIO = AP_CONFIG.web;          // a dónde llevan los QR
const COLOR = {
  tinta: [20, 33, 61], naranja: [255, 122, 26], naranjaOscuro: [184, 78, 0], amarillo: [255, 192, 105],
  naranjaSuave: [255, 240, 227], crema: [255, 248, 239], blanco: [255, 255, 255], gris: [91, 97, 120],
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

// ---------- La letra de la web (Inter), para que los PDF se parezcan a ella ----------
// "Inter" tiene normal y negrita; "InterTitulo", la más gruesa. Incluye alfabeto latino, griego y cirílico.
const LETRAS_WEB = [["inter-400.ttf", "Inter", "normal"], ["inter-700.ttf", "Inter", "bold"], ["inter-800.ttf", "InterTitulo", "normal"]];
let letrasWeb = null;
async function usarLetraWeb(doc) {
  if (!letrasWeb) letrasWeb = Promise.all(LETRAS_WEB.map(async ([archivo]) => {
    const respuesta = await fetch("/fonts/" + archivo);
    if (!respuesta.ok) throw new Error("Fuente no disponible");
    return enBinario(await respuesta.arrayBuffer());
  })).catch(error => { letrasWeb = null; throw error; });
  (await letrasWeb).forEach((binario, i) => {
    const [archivo, familia, estilo] = LETRAS_WEB[i];
    doc.addFileToVFS(archivo, binario);
    doc.addFont(archivo, familia, estilo);
  });
}
function enBinario(datos) {
  const bytes = new Uint8Array(datos);
  let binario = "";
  for (let i = 0; i < bytes.length; i += 8192) binario += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return binario;
}
// Quita los emojis y pone «?» en las letras que Inter no tiene, para no imprimir símbolos sin sentido
function textoWeb(doc, valor) {
  doc.setFont("Inter", "normal");
  const glifo = (c) => doc.getFont().metadata.characterToGlyph(c.codePointAt(0));
  return [...textoCartelImprimible(valor)].map((c) => /\s/u.test(c) || glifo(c) ? c : "?").join("");
}

// Nombre de una mascota para el nombre del archivo: sin tildes ni símbolos, que dan problemas en algunos móviles
function nombreDeArchivo(nombre) {
  return nombre.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "mascota";
}

// ---------- Ayudas de dibujo ----------
function color(doc, tipo, c) {
  if (tipo === "relleno") doc.setFillColor(...c);
  if (tipo === "linea") doc.setDrawColor(...c);
  if (tipo === "texto") doc.setTextColor(...c);
}

// Rectángulo con las esquinas de un iPhone: la curva entra poco a poco en el lado recto.
// "r" es el radio. Los números son la curva de Apple medida en radios: [distancia por el borde, separación del borde].
// Con modo null solo deja el trazo preparado (para recortar una foto).
const ESQUINA_IPHONE = [[1.52866, 0], [1.08849, 0], [0.86841, 0], [0.66993, 0.0655], [0.63149, 0.07491], [0.37282, 0.16906],
  [0.16906, 0.37282], [0.07491, 0.63149], [0, 0.86841], [0, 1.08849], [0, 1.52866]];
function rectSuave(doc, x, y, w, h, r, modo) {
  const R = Math.min(r, Math.min(w, h) / 2 / ESQUINA_IPHONE[0][0]);
  const trazo = [];
  // Cada esquina: su punto, y hacia dónde se va por el lado de antes (ax, ay) y por el de después (bx, by)
  [[x + w, y, -1, 0, 0, 1], [x + w, y + h, 0, -1, -1, 0], [x, y + h, 1, 0, 0, -1], [x, y, 0, 1, 1, 0]].forEach(([ex, ey, ax, ay, bx, by], i) => {
    const p = ESQUINA_IPHONE.map(([a, b]) => [ex + R * (a * ax + b * bx), ey + R * (a * ay + b * by)]);
    trazo.push({ op: i ? "l" : "m", c: p[0] }, { op: "c", c: [...p[1], ...p[2], ...p[3]] }, { op: "l", c: p[4] },
      { op: "c", c: [...p[5], ...p[6], ...p[7]] }, { op: "c", c: [...p[8], ...p[9], ...p[10]] });
  });
  doc.path([...trazo, { op: "h" }]);
  if (modo === "F") doc.fill(); else if (modo === "S") doc.stroke(); else if (modo === "FD") doc.fillStroke();
}

// QR de un texto. En los enlaces propios (/p/, /t/ y /c/) la dirección va en mayúsculas, que ocupan menos dentro
// de un QR: sale con 25 cuadros por lado en vez de 29, más grandes y fáciles de leer. El móvil abre la misma página,
// porque en una dirección las mayúsculas del dominio dan igual. La «p», «t» o «c» y el código se quedan como están.
function crearQR(texto) {
  const qr = window.qrcode(0, "M");
  const partes = texto.match(/^(https:\/\/[a-z0-9.-]+\/)([ptc])(\/[A-Z0-9]+)$/);
  if (partes) {
    qr.addData(partes[1].toUpperCase(), "Alphanumeric");
    qr.addData(partes[2]);
    qr.addData(partes[3], "Alphanumeric");
  } else qr.addData(texto);
  qr.make();
  return qr;
}

// Dibuja un QR de "tam" mm con la esquina de arriba a la izquierda en (x, y)
// (el tamaño incluye una zona blanca libre de cuatro cuadros a cada lado)
function dibujarQR(doc, texto, x, y, tam, c = COLOR.tinta) {
  color(doc, "relleno", COLOR.blanco);
  rectSuave(doc, x, y, tam, tam, tam * 0.08, "F");
  const qr = crearQR(texto);
  const borde = tam * 4 / (qr.getModuleCount() + 8);
  dibujarQRSinMargen(doc, texto, x + borde, y + borde, tam - 2 * borde, c);
}
// Solo los cuadros: el fondo claro de alrededor lo tiene que poner quien lo usa
function dibujarQRSinMargen(doc, texto, x, y, tam, c = COLOR.tinta) {
  const qr = crearQR(texto);
  const n = qr.getModuleCount();
  const celda = tam / n;
  color(doc, "relleno", c);
  for (let fila = 0; fila < n; fila++) {
    for (let col = 0; col < n; col++) {
      // +0.02 para que no queden rayitas blancas entre cuadros
      if (qr.isDark(fila, col)) doc.rect(x + col * celda, y + fila * celda, celda + 0.02, celda + 0.02, "F");
    }
  }
}

// Huella de los carteles: icono «paw» de Tabler Icons (licencia MIT), con los dedos algo más separados.
// Está centrada en (0, 0) y mide 19.3 de ancho.
const HUELLA = "M 0 -2.21 C -1.32 -2.21 -1.98 -1.79 -2.93 -0.29 L -3.17 0.11 L -3.57 0.8 C -3.62 0.88 -3.66 0.97 -3.71 1.05 C -3.95 1.49 -4.28 1.81 -4.85 2.2 L -5.4 2.56 C -6.34 3.19 -6.83 3.68 -7.11 4.52 C -7.23 4.85 -7.3 5.37 -7.3 5.8 C -7.3 7.48 -6.1 8.79 -4.5 8.79 L -4.26 8.78 C -4.14 8.78 -4.02 8.77 -3.9 8.75 L -3.66 8.71 L -3.52 8.68 L -3.23 8.61 L -3.07 8.56 L -2.5 8.39 L -1.74 8.15 L -1.28 8.01 C -0.75 7.86 -0.34 7.79 0 7.79 C 0.34 7.79 0.75 7.86 1.28 8.01 L 1.74 8.15 L 2.5 8.39 L 3.07 8.56 L 3.38 8.65 C 3.48 8.67 3.57 8.69 3.66 8.71 L 3.9 8.75 C 4.02 8.77 4.14 8.78 4.26 8.78 L 4.5 8.79 C 6.1 8.79 7.3 7.48 7.3 5.79 C 7.3 5.36 7.23 4.85 7.09 4.48 C 6.86 3.76 6.42 3.26 5.61 2.65 L 5.36 2.46 L 4.83 2.08 C 4.19 1.61 3.83 1.26 3.58 0.81 L 3.31 0.32 L 3.05 -0.11 C 2.04 -1.81 1.44 -2.21 0 -2.21 Z M 7.72 -4.79 L 7.69 -4.79 C 6.62 -4.77 5.62 -3.85 5.13 -2.59 C 4.52 -1.02 4.82 0.69 6.08 1.23 C 6.3 1.32 6.54 1.37 6.78 1.37 C 7.87 1.37 8.88 0.44 9.37 -0.83 C 9.98 -2.39 9.67 -4.11 8.42 -4.65 C 8.2 -4.74 7.96 -4.79 7.72 -4.79 L 7.72 -4.79 Z M -2.95 -8.79 C -3.05 -8.79 -3.11 -8.79 -3.19 -8.78 L -3.27 -8.76 C -4.62 -8.58 -5.38 -7.01 -5.12 -5.37 C -4.88 -3.85 -3.84 -2.63 -2.55 -2.63 L -2.39 -2.63 C -2.36 -2.64 -2.34 -2.64 -2.31 -2.64 L -2.23 -2.66 C -0.88 -2.84 -0.12 -4.41 -0.38 -6.05 C -0.62 -7.57 -1.66 -8.79 -2.95 -8.79 Z M 2.95 -8.79 C 1.66 -8.79 0.62 -7.57 0.38 -6.05 C 0.12 -4.41 0.88 -2.84 2.29 -2.65 C 2.38 -2.64 2.47 -2.63 2.55 -2.63 C 3.78 -2.63 4.79 -3.74 5.08 -5.17 L 5.12 -5.37 C 5.38 -7.01 4.62 -8.58 3.21 -8.77 C 3.12 -8.78 3.03 -8.79 2.95 -8.79 Z M -7.72 -4.79 C -7.96 -4.79 -8.2 -4.74 -8.42 -4.65 C -9.68 -4.11 -9.98 -2.39 -9.37 -0.83 C -8.87 0.44 -7.86 1.37 -6.78 1.37 C -6.54 1.37 -6.3 1.32 -6.08 1.23 C -4.82 0.69 -4.52 -1.03 -5.13 -2.59 C -5.63 -3.86 -6.64 -4.79 -7.72 -4.79 Z";
// Dibuja una huella con el centro en (x, y). "t" es el tamaño aproximado
function dibujarHuella(doc, x, y, t, c) {
  color(doc, "relleno", c);
  doc.path(trazoParaPDF(HUELLA, { x: 0, y: 0 }, x, y, t * 0.94 / 19.3)).fill();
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

// ======================================================
// 1. CARTEL DE EMERGENCIA PARA CASA
// ======================================================
// Familia de pictogramas de rescate: trazos originales en una cuadrícula de 48,
// un solo color y peso óptico uniforme. Los puntos representan ojos, no adornos.
const PICTOGRAMAS_CARTEL = {
  perro: {
    trazo:"M 13.5 16 C 13.5 10 18 8 24 8 C 30 8 34.5 10 34.5 16 L 35 31 Q 35 42 24 42 Q 13 42 13 31 Z M 14.5 12.5 C 8 8 3 13 3 20 L 3.5 26 C 4 31 10 31 11.5 26 L 13.3 21 M 33.5 12.5 C 40 8 45 13 45 20 L 44.5 26 C 44 31 38 31 36.5 26 L 34.7 21 M 21.5 28.8 L 26.5 28.8 L 24 31.6 Z M 24 31.6 L 24 34.4 M 19.8 34.9 Q 22.3 35.8 24 34.4 Q 25.7 35.8 28.2 34.9",
    ojos:[[18.8,22],[29.2,22]]
  },
  gato: {
    trazo:"M 8 7 L 17 14 L 31 14 L 40 7 L 40 27 Q 40 42 24 42 Q 8 42 8 27 Z M 3 27 L 12 28.5 M 3 34 L 12.5 33 M 45 27 L 36 28.5 M 45 34 L 35.5 33 M 21.5 28.8 L 26.5 28.8 L 24 31.6 Z M 24 31.6 L 24 34.4 M 19.8 34.9 Q 22.3 35.8 24 34.4 Q 25.7 35.8 28.2 34.9",
    ojos:[[17.5,23.5],[30.5,23.5]]
  },
  conejo: {
    trazo:"M 15.5 22 C 7 27 8 44 24 44 C 40 44 41 27 32.5 22 C 37 12 37 3 32 3 C 27 3 26 12 26.5 19.5 Q 24 19 21.5 19.5 C 22 12 21 3 16 3 C 11 3 11 12 15.5 22 Z M 21.5 32 L 26.5 32 L 24 34.8 Z M 24 34.8 L 24 37.6 M 19.8 38.1 Q 22.3 39 24 37.6 Q 25.7 39 28.2 38.1",
    ojos:[[18.3,28.5],[29.7,28.5]]
  },
  hamster: {
    trazo:"M 24 9.5 C 31 9.5 34.5 13.5 36 19.5 C 41.5 22 44 26.5 43.5 31.5 C 42.5 39 35 42.5 24 42.5 C 13 42.5 5.5 39 4.5 31.5 C 4 26.5 6.5 22 12 19.5 C 13.5 13.5 17 9.5 24 9.5 Z M 12.6 17.5 C 8.5 15 7.5 9.5 10.5 7 C 13 6.5 16 8 17.6 10.8 M 35.4 17.5 C 39.5 15 40.5 9.5 37.5 7 C 35 6.5 32 8 30.4 10.8 M 22 24.8 L 26 24.8 L 24 27 Z M 24 27 L 24 29.5 M 18 30.3 Q 21 31 24 29.5 Q 27 31 30 30.3 M 21.3 30.6 L 21.3 35.2 L 26.7 35.2 L 26.7 30.6 M 24 29.5 L 24 35.2 M 8.5 28.5 L 13 29 M 9.3 33.8 L 13.4 32.8 M 39.5 28.5 L 35 29 M 38.7 33.8 L 34.6 32.8",
    ojos:[[17.8,20],[30.2,20]]
  },
  roedor: {
    trazo:"M 34.6 20.6 C 39.5 23.3 43.3 27.5 45 32.5 Q 46 35 43.5 35 L 6 35 C 6 25 12 17 22 17 M 35 18 C 35 26.3 21.8 26.3 21.8 18 C 21.8 9.7 35 9.7 35 18 Z M 6 35 C 0 35 0 43 7 43 L 22 43",
    ojos:[[38.3,27.5]]
  },
  ave: {
    trazo:"M 37 17.5 C 37 10.5 32 6.5 26.5 6.5 C 20.5 6.5 17 10.5 15.5 16 C 14 21.5 12 25 8.5 27 L 3 29.5 L 7.5 33.5 L 4.5 39.5 L 14.5 36.5 C 28 40 37 33.5 37 22.5 Z M 36.7 14 L 45 18.3 L 37 22 M 15.5 28 C 18 21.5 25.5 20.5 29.5 24.5 C 27 31.5 20 33 15.5 28 Z M 21.5 38 L 21.5 44 M 28 36.8 L 28 44",
    ojos:[[30,14.5]]
  },
  tortuga: {
    trazo:"M 7 31 C 7 11 34 11 34 31 Z M 34 26 C 33 17 46 16 46 24 Q 46 31 39 31 L 34 31 M 11 31 L 11 37.5 L 17.5 37.5 L 17.5 31 M 24 31 L 24 37.5 L 30.5 37.5 L 30.5 31 M 7 31 L 2.5 33 M 13.5 19.5 L 20.5 24.5 L 27.5 19.5 M 20.5 24.5 L 20.5 31 M 45.5 27.3 L 42 27.3",
    ojos:[[40.6,22.8]]
  },
  reptil: {
    trazo:"M 24 2.5 C 29 3 33 8 32 12 C 31 14.5 28.5 14.5 28 16 C 31 20 31 26 28.2 30 C 27.5 36 31 40 40 41 C 30 48 20 42 19.8 30 C 17 26 17 20 20 16 C 19.5 14.5 17 14.5 16 12 C 15 8 19 3 24 2.5 Z M 18.2 19 L 11 19.5 L 7.5 12 M 3.5 13 L 7.5 12 L 8.5 7.5 M 29.8 19 L 37 19.5 L 40.5 12 M 44.5 13 L 40.5 12 L 39.5 7.5 M 18.6 27.5 L 11 27 L 7.5 34 M 3.5 33 L 7.5 34 L 8.5 38 M 29.4 27.5 L 37 27 L 40.5 33 M 44.5 32 L 40.5 33 L 39.8 36.5",
    ojos:[[20.3,9.3,1.5],[27.7,9.3,1.5]]
  },
  serpiente: {
    trazo:"M 12 34 L 36 34 Q 42 34 42 39 Q 42 44 36 44 L 12 44 Q 6 44 6 39 Q 6 34 12 34 Z M 14 34 Q 10 33.5 10 29.5 Q 10 25 15 25 L 33 25 Q 38 25 38 29.5 Q 38 33.5 34 34 M 18 25 L 18 14 Q 18 4.5 27 4.5 L 33 4.5 Q 39 4.5 39 9.7 Q 39 15 33 15 L 30 15 Q 28 15 28 17 L 28 25 M 39 9.7 L 43 9.7 L 46 7.5 M 43 9.7 L 46 12",
    ojos:[[32.5,9.7]]
  },
  pez: {
    trazo:"M 14 24 C 20 12 36 10 46 24 C 36 38 20 36 14 24 Z M 14 24 L 3 14 L 3 34 Z M 32.5 15.5 Q 28 24 32.5 32.5",
    ojos:[[38.3,21.8]]
  },
  caballo: {
    trazo:"M 7 44 C 7 26 11 13 21.5 9.5 L 22.5 3 L 28 9 C 32 13 36 19 40.5 25.5 C 44 31 41 35.5 36.5 35.5 C 32.5 35.5 32 31.5 27 30.5 C 25.5 30.2 24.5 29.5 23.5 28.5 C 24 35 28 38 29 44 Z M 20 15.5 C 15.5 19.5 13.5 26 13.5 34 M 41 31.3 L 36.3 30.3",
    ojos:[[28.5,17.5],[37.6,25.8,1.1]]
  },
  otros: {
    trazo:"M 24 21.9 C 28.5 21.9 30.5 25.4 33.5 28.4 C 38 32.9 36.5 39.9 30.5 39.9 C 28 39.9 26.8 38.4 24 38.4 C 21.2 38.4 20 39.9 17.5 39.9 C 11.5 39.9 10 32.9 14.5 28.4 C 17.5 25.4 19.5 21.9 24 21.9 Z M 12.7 20.6 C 13.6 23 13.1 25.5 11.4 26.2 C 9.7 26.8 7.5 25.4 6.5 23 C 5.6 20.6 6.1 18.1 7.8 17.4 C 9.5 16.8 11.7 18.2 12.7 20.6 Z M 21.9 12.9 C 22.3 15.7 21 18.2 19 18.5 C 17 18.7 15.1 16.7 14.7 13.9 C 14.3 11.1 15.6 8.6 17.6 8.3 C 19.6 8.1 21.5 10.1 21.9 12.9 Z M 33.3 13.9 C 32.9 16.7 31 18.7 29 18.5 C 27 18.2 25.7 15.7 26.1 12.9 C 26.5 10.1 28.4 8.1 30.4 8.3 C 32.4 8.6 33.7 11.1 33.3 13.9 Z M 41.5 23 C 40.5 25.4 38.3 26.8 36.6 26.2 C 34.9 25.5 34.4 23 35.3 20.6 C 36.3 18.2 38.5 16.8 40.2 17.4 C 41.9 18.1 42.4 20.6 41.5 23 Z",
    ojos:[]
  }
};
function pictogramaDeEspecie(esp) {
  if (["perro","gato","conejo","hamster","serpiente","pez"].includes(esp)) return esp;
  if (["cobaya","chinchilla","degu","jerbo","rata","raton"].includes(esp)) return "roedor";
  if (["tortuga-terrestre","tortuga-acuatica"].includes(esp)) return "tortuga";
  if (["gecko","dragon-barbudo","iguana","camaleon"].includes(esp)) return "reptil";
  if (["caballo","poni","burro"].includes(esp)) return "caballo";
  if (ESPECIES["Aves"].some(e=>e[0]===esp)) return "ave";
  return "otros";
}
function dibujarPictogramaCartel(doc,esp,cx,cy,tam,c) {
  const icono=PICTOGRAMAS_CARTEL[pictogramaDeEspecie(esp)];
  const escala=tam/48,x=cx-tam/2,y=cy-tam/2;
  doc.saveGraphicsState();
  color(doc,"linea",c); color(doc,"relleno",c);
  doc.setLineWidth(2.15*escala);doc.setLineCap("round");doc.setLineJoin("round");
  doc.path(trazoParaPDF(icono.trazo,{x:0,y:0},x,y,escala)).stroke();
  for(const [ox,oy,r=1.8] of icono.ojos) doc.circle(x+ox*escala,y+oy*escala,r*escala,"F");
  doc.restoreGraphicsState();
}

// Tamaños del cartel, en milímetros. El dibujo está pensado en A6 y el A5 es el mismo, más grande.
const TAMANOS_CARTEL = { A6: [105, 148], A5: [148, 210] };

// El nombre de una especie en mayúsculas: en una línea o, si no cabe en "ancho" con letra de "tam" puntos, en dos.
function lineasDeEspecie(doc, nombre, ancho, tam) {
  const texto = nombre.toUpperCase();
  doc.setFontSize(tam);
  const cabe = (t) => doc.getTextWidth(t) <= ancho;
  if (cabe(texto) || !texto.includes(" ")) return [texto];
  // El corte que deja las dos líneas más parecidas
  const palabras = texto.split(" ");
  const cortes = palabras.slice(1).map((_, i) => [palabras.slice(0, i + 1).join(" "), palabras.slice(i + 1).join(" ")]);
  const largo = (c) => Math.max(...c.map((t) => doc.getTextWidth(t)));
  return cortes.sort((a, b) => largo(a) - largo(b))[0];
}

// enlace: QR de la casa o null si se eligió «sin QR». Todo el cartel es vectorial.
// Es el mismo diseño que el cartel rígido del kit: una ficha por especie, con el dibujo, el tipo y la cantidad.
async function pdfCartelPuerta(mascotas, enlace = null, tamano = "A6", casa = null) {
  if (!mascotas.length) throw Error("No hay mascotas");
  if (!TAMANOS_CARTEL[tamano]) throw Error("Tamaño de cartel desconocido");
  await cargarLibrerias();
  const doc = nuevoPDF();
  await usarLetraWeb(doc);
  const rojo = [178, 30, 45], papel = [255, 253, 250];
  const cuenta = new Map();
  mascotas.forEach(m=>cuenta.set(m.especie,(cuenta.get(m.especie)||0)+1));
  let grupos = [...cuenta].sort((a,b)=>b[1]-a[1])
    .map(([esp,n])=>({esp,n,texto:esp==="otro"?(n===1?"Otra":"Otras"):especieConCantidad(esp,n).replace(/^\d+ /,"")}));
  if (grupos.length > 6) {
    grupos=grupos.slice(0,5).concat({esp:"otro",n:grupos.slice(5).reduce((s,g)=>s+g.n,0),texto:"Otras"});
  }

  // El cartel va centrado en una hoja A4, a tamaño real, con su línea de corte.
  const [W,H]=TAMANOS_CARTEL[tamano], k=W/105, x0=(210-W)/2, y0=(297-H)/2+(tamano==="A6"?0:4);
  const X=v=>x0+v*k, Y=v=>y0+v*k;
  // Todo en Inter extragruesa. "cap" es la altura de las mayúsculas, en mm; "base", la línea sobre la que se apoyan.
  const puntos=cap=>cap*k/.727/.352778;
  const escribir=(t,x,base,cap,c,align="center")=>{
    doc.setFont("InterTitulo","normal");doc.setFontSize(puntos(cap));color(doc,"texto",c);
    doc.text(t,X(x),Y(base),{align});
    return doc.getTextWidth(t)/k;
  };
  doc.setFont("Inter","bold");doc.setFontSize(12);color(doc,"texto",COLOR.tinta);
  // El nombre de la casa va fuera de la línea de corte: sirve para no confundir los carteles y no se queda en la puerta
  doc.text(doc.splitTextToSize("Cartel de emergencia para casa · "+tamano+(casa?" · "+textoWeb(doc,casa):""),190)[0],105,16,{align:"center"});
  doc.setFont("Inter","normal");doc.setFontSize(10);color(doc,"texto",COLOR.gris);
  doc.text("Imprime al 100 % (sin \"ajustar a la página\") y recorta por la línea de puntos. Mejor si lo plastificas.",105,22,{align:"center"});
  lineaDeCorte(doc);rectSuave(doc,x0-.5,y0-.5,W+1,H+1,10.3*k,"S");sinRayas(doc);

  color(doc,"relleno",rojo);rectSuave(doc,x0,y0,W,H,10*k,"F");
  dibujarLogo(doc,X(29.9),Y(6),45.2*k,COLOR.blanco,COLOR.blanco);
  escribir("En caso de",52.5,19.6,3.9,COLOR.blanco);
  escribir("EMERGENCIA",52.5,32,9.85,COLOR.blanco);
  escribir(mascotas.length===1?"EN ESTA CASA VIVE":"EN ESTA CASA VIVEN",52.5,40,3.7,COLOR.blanco);

  // Una ficha por especie: hasta cuatro, en una fila; con cinco o seis, en dos filas de tres.
  const cols=grupos.length<=4?grupos.length:3, filas=Math.ceil(grupos.length/cols);
  const anchoFicha=[40,34,28.4,21.6][cols-1], hueco=[0,8,3.9,2.2][cols-1];
  const altoFicha=filas===1?41:21.5, corte=filas===1?27:14.9;
  const capNumero=filas===1?9.6:4.8;
  // Todos los nombres, del mismo tamaño: el que necesite el más largo
  let capNombre=filas===1?[4.2,4,3.4,2.8][cols-1]:2.1;
  doc.setFont("InterTitulo","normal");
  const anchoTexto=(anchoFicha-2.4)*k;
  const enLineas=()=>grupos.map(g=>lineasDeEspecie(doc,g.texto,anchoTexto,puntos(capNombre)));
  let nombres=enLineas();
  const noCaben=()=>{doc.setFontSize(puntos(capNombre));return nombres.flat().some(t=>doc.getTextWidth(t)>anchoTexto)};
  while (noCaben()&&capNombre>1.4) { capNombre-=.1; nombres=enLineas(); }
  // Si algún nombre ocupa dos líneas, se guarda ese hueco en todas las fichas para que los dibujos queden a la misma altura
  const salto=capNombre*1.28, altoNombre=capNombre+(Math.max(...nombres.map(l=>l.length))-1)*salto;
  const aire=filas===1?1.9:.8, tamIcono=Math.min(filas===1?[20,20,18.2,17][cols-1]:10,corte-altoNombre-aire*3.1);
  grupos.forEach((g,i)=>{
    const fila=Math.floor(i/cols), enFila=Math.min(cols,grupos.length-fila*cols);
    const x=52.5+(i%cols-(enFila-1)/2)*(anchoFicha+hueco), y=(filas===1?43.8:42.6)+fila*(altoFicha+1.3);
    color(doc,"relleno",papel);rectSuave(doc,X(x-anchoFicha/2),Y(y),anchoFicha*k,altoFicha*k,2.8*k,"F");
    dibujarPictogramaCartel(doc,g.esp,X(x),Y(y+aire+tamIcono/2),tamIcono*k,rojo);
    const lineas=nombres[i], baja=(altoNombre-capNombre-(lineas.length-1)*salto)/2;
    lineas.forEach((t,l)=>escribir(t,x,y+corte-aire*1.3-altoNombre+baja+capNombre+l*salto,capNombre,rojo));
    color(doc,"linea",rojo);doc.setLineWidth(.25*k);doc.line(X(x-anchoFicha/2),Y(y+corte),X(x+anchoFicha/2),Y(y+corte));
    escribir(String(g.n),x,y+corte+(altoFicha-corte+capNumero)/2,capNumero,rojo);
  });
  escribir("AVISA A LOS BOMBEROS",52.5,filas===1?94.9:95.7,5.15,COLOR.blanco);

  color(doc,"relleno",papel);rectSuave(doc,X(4.6),Y(100.6),95.8*k,41.4*k,2.8*k,"F");
  if (enlace) {
    // Alrededor del QR quedan sus cuatro cuadros de margen en claro
    dibujarQRSinMargen(doc,enlace,X(9.8),Y(105.8),31*k,COLOR.tinta);
    const ancho=escribir("Emergencias",47.6,113.4,3.07,COLOR.tinta,"left");
    escribir("112",47.6+ancho+2.1,113.4,7.27,rojo,"left");
    color(doc,"relleno",COLOR.tinta);doc.rect(X(47.8),Y(116.4),45.4*k,.7*k,"F");
    escribir("Escanea el QR",47.6,124,4.5,COLOR.tinta,"left");
    escribir("para avisar",47.6,129.5,3.2,COLOR.tinta,"left");
    escribir("a su familia",47.6,134.2,3.2,COLOR.tinta,"left");
    escribir("alertapatas.es",47.6,138.9,2.9,COLOR.tinta,"left");
  } else {
    escribir("Emergencias",52.5,111.5,4.8,rojo);
    escribir("112",52.5,132,17,rojo);
    escribir("alertapatas.es",52.5,138.4,3.2,rojo);
  }
  doc.save("cartel-emergencia-casa-"+(casa?nombreDeArchivo(casa)+"-":"")+"alertapatas.pdf");
}

// ======================================================
// 2. PLACA PARA EL COLLAR (una por mascota)
// ======================================================
// Las dos caras van pegadas por un lado: se recorta todo junto y se dobla por la línea naranja.
function lineaDeDoblar(doc, x, y1, y2, nota = "doblar") {
  color(doc, "linea", COLOR.naranjaOscuro); doc.setLineWidth(0.3); doc.setLineDashPattern([2, 1.2], 0);
  doc.line(x, y1, x, y2); sinRayas(doc);
  doc.setFont("Inter", "normal"); doc.setFontSize(8); color(doc, "texto", COLOR.naranjaOscuro);
  doc.text(nota, x, y2 + 4, { align: "center" });
}

// Cara cuadrada de "d" mm con una pestaña arriba para la anilla
const PESTANA = 6.2, AGUJERO = 2.2, PESTANA_ALTO = 1.8;   // radios y altura del centro sobre el borde, en milímetros
// La pestaña se une a la placa con una curva a cada lado: en un ángulo cerrado se rasgaría antes.
// "margen" la agranda un poco para la línea de corte.
function trazoPestana(doc, cx, y, d, margen, modo) {
  const r = PESTANA + margen, cy = y - PESTANA_ALTO, borde = y - margen;
  const ancho = Math.min(10.2, d * 0.3) + margen, giro = 24 * Math.PI / 180, tira = 3.2;
  const px = r * Math.cos(giro), py = cy - r * Math.sin(giro), sen = Math.sin(giro), cos = Math.cos(giro);
  const k = r * 4 / 3 * Math.tan((Math.PI / 2 - giro) / 4);
  doc.path([
    { op: "m", c: [cx - ancho, borde] },
    { op: "c", c: [cx - ancho + tira, borde, cx - px - sen * tira, py + cos * tira, cx - px, py] },
    { op: "c", c: [cx - px + sen * k, py - cos * k, cx - k, cy - r, cx, cy - r] },
    { op: "c", c: [cx + k, cy - r, cx + px - sen * k, py - cos * k, cx + px, py] },
    { op: "c", c: [cx + px + sen * tira, py + cos * tira, cx + ancho - tira, borde, cx + ancho, borde] },
    ...(modo === "F" ? [{ op: "l", c: [cx + ancho, y + 1.5] }, { op: "l", c: [cx - ancho, y + 1.5] }, { op: "h" }] : []),
  ]);
  if (modo === "F") doc.fill(); else doc.stroke();
}
function siluetaPlaca(doc, x, y, d, c) {
  const cx = x + d / 2, py = y - PESTANA_ALTO;
  lineaDeCorte(doc); rectSuave(doc, x - 0.3, y - 0.3, d + 0.6, d + 0.6, d * 0.2, "S"); trazoPestana(doc, cx, y, d, 0.3, "S"); sinRayas(doc);
  color(doc, "relleno", c);
  rectSuave(doc, x, y, d, d, d * 0.2, "F"); trazoPestana(doc, cx, y, d, 0, "F");
  color(doc, "relleno", COLOR.blanco); doc.circle(cx, py, AGUJERO, "F");
  color(doc, "linea", [120, 120, 120]); doc.setLineWidth(0.2); doc.circle(cx, py, AGUJERO, "S");
}
// (x, y) es la esquina de arriba a la izquierda de la cara de delante
function dibujarPlaca(doc, m, x, y, d, telefono) {
  if (!m.codigo_placa) throw Error("Falta código de mascota");

  // --- Delante: el logo en grande, la web y, si se ha elegido, el teléfono ---
  const cx = x + d / 2;
  siluetaPlaca(doc, x, y, d, COLOR.naranja);
  dibujarSimbolo(doc, cx, y + d * (telefono ? 0.36 : 0.43), d * (telefono ? 0.6 : 0.7), COLOR.tinta);
  color(doc, "texto", COLOR.tinta); doc.setFont("Inter", "bold");
  textoQueQuepa(doc, "AlertaPatas.es", cx, y + d * (telefono ? 0.655 : 0.79), d * (telefono ? 0.6 : 0.74), d);
  if (telefono) {
    doc.setFont("InterTitulo", "normal");
    textoQueQuepa(doc, telefono, cx, y + d * 0.82, d * 0.84, d * 0.5);
  }

  // --- Detrás: solo el QR, tan grande como cabe ---
  const bx = x + d + d / 2, lado = d * 0.8;               // solo los cuadros; alrededor queda claro
  siluetaPlaca(doc, x + d, y, d, COLOR.naranjaSuave);
  dibujarQRSinMargen(doc, DOMINIO + "/p/" + m.codigo_placa, bx - lado / 2, y + d * 0.1, lado);

  lineaDeDoblar(doc, x + d, y - 2, y + d + 3);
}

// telefono: el número que se imprime delante, o null
async function pdfPlaca(m, telefono = null) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  await usarLetraWeb(doc);
  telefono = telefono ? textoWeb(doc, telefono) : null;
  const nombre = textoWeb(doc, m.nombre);
  color(doc, "texto", COLOR.tinta); doc.setFont("InterTitulo", "normal");
  textoQueQuepa(doc, nombre ? "Placa de " + nombre : "Placa para mascota", 105, 22, 185, 22);
  doc.setFont("Inter", "normal"); doc.setFontSize(10.5); color(doc, "texto", COLOR.gris);
  doc.text([
    "1. Imprime al 100 % (sin \"ajustar a la página\"): las dos medidas están a tamaño real.",
    "2. Recorta las dos caras juntas, dobla por la línea naranja y pégalas.",
    "3. Plastifícala: el papel se moja y se rompe. Después haz el agujero para la anilla.",
    "4. Escanea el QR con el móvil antes de ponérsela.",
  ], 105, 33, { align: "center", lineHeightFactor: 1.55 });

  [[32, 75], [38, 135]].forEach(([d, y]) => {
    dibujarPlaca(doc, m, 105 - d, y, d, telefono);
    doc.setFont("Inter", "normal"); doc.setFontSize(10); color(doc, "texto", COLOR.gris);
    doc.text(d + " mm", 105 - d - 8, y + d / 2, { align: "right", baseline: "middle" });
  });

  doc.setFont("Inter", "bold"); doc.setFontSize(10.5); color(doc, "texto", COLOR.tinta);
  doc.text("La placa de papel es provisional. Revísala a menudo y cámbiala si se estropea.", 105, 196, { align: "center" });
  doc.save("placa-" + nombreDeArchivo(nombre) + ".pdf");
}

// ======================================================
// 3. TARJETA Y LLAVERO DEL PROPIETARIO (un PDF cada uno; comparten el QR)
//    Tarjeta de 85,6 × 54 mm para la cartera y un llavero de 40 × 70 mm. Llevan el QR de /t/CODIGO.
//    No llevan el nombre ni ningún dato: el nombre solo sale en el título de la hoja.
// ======================================================
async function pdfTarjetaOLlavero(forma, codigoTarjeta, nombre) {
  const llavero = forma === "llavero";
  await cargarLibrerias();
  const doc = nuevoPDF();
  if (!codigoTarjeta) throw Error("Falta código de tarjeta");
  await usarLetraWeb(doc);
  nombre = textoWeb(doc, nombre);

  color(doc, "texto", COLOR.tinta); doc.setFont("InterTitulo", "normal");
  textoQueQuepa(doc, (llavero ? "Llavero" : "Tarjeta") + (nombre ? " de " + nombre : " de emergencia"), 105, 22, 185, 22);
  doc.setFont("Inter", "normal"); doc.setFontSize(10.5); color(doc, "texto", COLOR.gris);
  doc.text([
    "1. Imprime al 100 % (sin \"ajustar a la página\").",
    "2. Recorta las dos caras juntas, dobla por la línea naranja y pégalas.",
    llavero ? "3. Plastifícalo y haz el agujero." : "3. Plastifícala.",
  ], 105, 33, { align: "center", lineHeightFactor: 1.55 });

  if (llavero) dibujarLlavero(doc, codigoTarjeta, 105 - 40, 62); else dibujarTarjeta(doc, codigoTarjeta, 105 - 85.6, 62);
  doc.save((llavero ? "llavero" : "tarjeta") + "-alertapatas.pdf");
}

function caraConCorte(doc, x, y, w, h, r, c) {
  lineaDeCorte(doc); rectSuave(doc, x - 0.3, y - 0.3, w + 0.6, h + 0.6, r, "S"); sinRayas(doc);
  color(doc, "relleno", c); rectSuave(doc, x, y, w, h, r, "F");
}
// Número en un círculo naranja, como los pasos de la web
function pasoNumerado(doc, n, x, y, r) {
  color(doc, "relleno", COLOR.naranja); doc.circle(x, y, r, "F");
  doc.setFont("Inter", "bold"); doc.setFontSize(r * 4); color(doc, "texto", COLOR.tinta);
  doc.text(String(n), x, y, { align: "center", baseline: "middle" });
}

// Tarjeta de 85,6 × 54 mm (como una tarjeta de crédito)
function dibujarTarjeta(doc, codigo, x, y) {
  const W = 85.6, H = 54, R = 5, x2 = x + W;
  // --- Delante ---
  caraConCorte(doc, x, y, W, H, R, COLOR.tinta);
  dibujarLogo(doc, x + 8, y + 8, 36, COLOR.blanco);
  doc.setFont("InterTitulo", "normal"); doc.setFontSize(19);
  color(doc, "texto", COLOR.naranja); doc.text("Si me pasa algo,", x + 8, y + 30);
  color(doc, "texto", COLOR.blanco); doc.text(["mis mascotas", "necesitan ayuda."], x + 8, y + 38, { lineHeightFactor: 1.15 });

  // --- Detrás ---
  caraConCorte(doc, x2, y, W, H, R, COLOR.naranjaSuave);
  color(doc, "relleno", COLOR.blanco); rectSuave(doc, x2 + 6, y + 6, 42, 42, 4, "F");
  dibujarQRSinMargen(doc, DOMINIO + "/t/" + codigo, x2 + 10.5, y + 10.5, 33);
  const tx = x2 + 53;
  // Dos casos distintos: una emergencia (112 y escanear) o una tarjeta perdida (solo escanear)
  color(doc, "texto", COLOR.tinta); doc.setFont("Inter", "bold"); doc.setFontSize(8.2);
  doc.text("En una emergencia", tx, y + 9);
  pasoNumerado(doc, 1, tx + 2.5, y + 14.5, 2.5);
  pasoNumerado(doc, 2, tx + 2.5, y + 22, 2.5);
  doc.setFont("Inter", "bold"); doc.setFontSize(10); color(doc, "texto", COLOR.tinta);
  doc.text("Llama al 112", tx + 6.5, y + 14.5, { baseline: "middle" });
  doc.text("Escanea", tx + 6.5, y + 22, { baseline: "middle" });
  doc.setFont("Inter", "normal"); doc.setFontSize(8.2);
  doc.text(["Avisará a mis", "contactos de", "confianza."], tx + 6.5, y + 27, { lineHeightFactor: 1.25 });
  doc.setFont("Inter", "bold"); doc.text("¿La has encontrado?", tx, y + 43);
  doc.setFont("Inter", "normal"); doc.text("Solo escanéala.", tx, y + 46.7);

  lineaDeDoblar(doc, x2, y - 4, y + H + 4);
}

function dibujarLlavero(doc, codigo, x, y) {
  const W = 40, H = 70, R = 5, x2 = x + W;
  const agujero = (cx) => {
    color(doc, "relleno", COLOR.blanco); doc.circle(cx, y + 6, 2.5, "F");
    color(doc, "linea", [120, 120, 120]); doc.setLineWidth(0.2); doc.circle(cx, y + 6, 2.5, "S");
  };
  // --- Delante ---
  caraConCorte(doc, x, y, W, H, R, COLOR.tinta); agujero(x + W / 2);
  dibujarSimbolo(doc, x + W / 2, y + 23, 23, COLOR.naranja);
  doc.setFont("InterTitulo", "normal"); doc.setFontSize(12.5);
  color(doc, "texto", COLOR.naranja); doc.text("Si me pasa algo,", x + W / 2, y + 45, { align: "center" });
  color(doc, "texto", COLOR.blanco); doc.text(["mis mascotas", "necesitan", "ayuda."], x + W / 2, y + 50.5, { align: "center", lineHeightFactor: 1.2 });

  // --- Detrás ---
  caraConCorte(doc, x2, y, W, H, R, COLOR.naranjaSuave); agujero(x2 + W / 2);
  color(doc, "relleno", COLOR.blanco); rectSuave(doc, x2 + 4, y + 11, 32, 32, 3.5, "F");
  dibujarQRSinMargen(doc, DOMINIO + "/t/" + codigo, x2 + 7.5, y + 14.5, 25);
  color(doc, "texto", COLOR.tinta); doc.setFont("Inter", "bold"); doc.setFontSize(7.6);
  doc.text("En una emergencia", x2 + W / 2, y + 46.8, { align: "center" });
  pasoNumerado(doc, 1, x2 + 7.5, y + 51, 2.1);
  pasoNumerado(doc, 2, x2 + 7.5, y + 56.4, 2.1);
  doc.setFont("Inter", "bold"); doc.setFontSize(9.5); color(doc, "texto", COLOR.tinta);
  doc.text("Llama al 112", x2 + 11.5, y + 51, { baseline: "middle" });
  doc.text("Escanea el QR", x2 + 11.5, y + 56.4, { baseline: "middle" });
  doc.setFont("Inter", "bold"); doc.setFontSize(7.6);
  doc.text("¿Lo has encontrado?", x2 + W / 2, y + 63, { align: "center" });
  doc.setFont("Inter", "normal"); doc.text("Solo escanéalo.", x2 + W / 2, y + 66.3, { align: "center" });

  lineaDeDoblar(doc, x2, y - 4, y + H + 3);
}

// ======================================================
// 4. CARTEL DE BÚSQUEDA (solo con el modo búsqueda activado)
//    Solo lleva datos públicos (los marcados con 👀 Público en la ficha).
//    datos = { mascota, telefono, foto, lugar } · foto es un enlace a la imagen (o null);
//    lugar es la zona que ha escrito la familia (o nada)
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

let fuentesCartel = null;
async function cargarFuentesCartel(doc) {
  if (!fuentesCartel) fuentesCartel = Promise.all(["normal","bold","italic"].map(async estilo => {
    const archivo = "cartel-" + estilo + ".ttf";
    const respuesta = await fetch("/fonts/" + archivo);
    if (!respuesta.ok) throw new Error("Fuente no disponible");
    const binario = enBinario(await respuesta.arrayBuffer());
    return {estilo,archivo,binario};
  })).catch(error => { fuentesCartel = null; throw error; });
  for (const f of await fuentesCartel) {
    doc.addFileToVFS(f.archivo,f.binario);
    doc.addFont(f.archivo,"Cartel",f.estilo);
  }
  return "Cartel";
}
function textoCartelImprimible(valor) {
  return String(valor || "").normalize("NFC").replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D\u20E3]/gu,"").trim();
}

async function pdfCartelBusqueda({ mascota: m, telefono, foto, lugar }) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  m = {...m};
  for (const campo of ["nombre","raza","senas","mensaje_perdida"]) m[campo] = textoCartelImprimible(m[campo]);
  lugar = textoCartelImprimible(lugar);
  if (!m.nombre) throw new Error("CARTEL_TEXTO_NO_COMPATIBLE");
  // El cartel es de búsqueda: vale lo Público y lo marcado «Modo búsqueda» (SQL 31)
  const publico = (campo) => ["todos", "busqueda"].includes((m.visibilidad || {})[campo]);
  // El QR del cartel lleva a su ficha SIN teléfono (SQL 28): el teléfono solo se ve al escanear la placa
  const codigo = m.codigo_compartir || m.codigo_placa;
  const enlace = DOMINIO + "/p/" + codigo;

  const textos = [m.nombre,m.nombre.toUpperCase(),m.raza && publico("raza") ? m.raza : "",
    m.senas && publico("senas") ? m.senas : "",m.mensaje_perdida,telefono,lugar];
  const unicode = textos.some(t => /[^\u0020-\u007e\u00a0-\u00ff\r\n\t€‘’“”–—…]/u.test(String(t || "")));
  const fuente = unicode ? await cargarFuentesCartel(doc) : "helvetica";
  if (unicode) {
    // Comprobar los glifos realmente disponibles, no solo el alfabeto declarado.
    for (const estilo of ["normal","bold","italic"]) {
      doc.setFont(fuente,estilo);
      const glyph = doc.getFont().metadata.characterToGlyph.bind(doc.getFont().metadata);
      if (textos.some(t => [...String(t || "")].some(c => !/\s/u.test(c) && !glyph(c.codePointAt(0)))))
        throw new Error("CARTEL_TEXTO_NO_COMPATIBLE");
    }
  }

  doc.setFont(fuente,"bold");
  doc.setFontSize(6);
  if (doc.getTextWidth(m.nombre.toUpperCase()+"?") > 180) throw new Error("CARTEL_TEXTO_LARGO");
  // Fondo y marco
  color(doc, "relleno", COLOR.crema); doc.rect(0, 0, 210, 297, "F");
  color(doc, "linea", COLOR.naranja); doc.setLineWidth(3);
  rectSuave(doc, 8, 8, 194, 281, 8, "S");

  // Franja de arriba: ¿HAS VISTO A ...?
  color(doc, "relleno", COLOR.naranja); rectSuave(doc, 8, 8, 194, 46, 8, "F");
  doc.rect(8, 36, 194, 18, "F");
  doc.setFont(fuente, "bold"); color(doc, "texto", COLOR.tinta);   // azul noche: sobre naranja se lee mucho mejor que el blanco
  textoQueQuepa(doc, "¿HAS VISTO A", 105, 19, 170, 24);
  textoQueQuepa(doc, m.nombre.toUpperCase() + "?", 105, 39, 180, 58);

  // Primero preparamos los textos, para saber cuánto sitio le queda a la foto
  const datos = [nombreDeEspecie(m.especie)];
  if (m.raza && publico("raza")) datos.push(m.raza);
  if (["macho", "hembra"].includes(m.sexo) && publico("sexo")) datos.push(m.sexo === "macho" ? "Macho" : "Hembra");
  let tamParrafo = 12, senas = [], mensaje = [];
  for (const tam of [12,11,10,9.5]) {
    tamParrafo = tam;
    doc.setFontSize(tam);
    doc.setFont(fuente,"normal");
    senas = m.senas && publico("senas") ? doc.splitTextToSize(m.senas,172) : [];
    doc.setFont(fuente,"italic");
    mensaje = m.mensaje_perdida ? doc.splitTextToSize("«" + m.mensaje_perdida + "»",172) : [];
    if (senas.length <= 3 && mensaje.length <= 4) break;
  }
  if (senas.length > 3 || mensaje.length > 4) throw new Error("CARTEL_TEXTO_LARGO");
  const fecha = m.perdida_desde
    ? new Date(m.perdida_desde).toLocaleDateString("es-ES", { day: "numeric", month: "long" }) : null;
  const ALTO_LINEA = 5.5;
  const altoTextos = 10 + (senas.length ? 4 + senas.length * ALTO_LINEA : 0) +
    (fecha ? 9 : 0) + (lugar ? 9 : 0) + (mensaje.length ? 4 + mensaje.length * ALTO_LINEA : 0);

  // Foto (o una huella grande si no hay foto pública): tan grande como quepa
  const fy = 63, finTextos = 197;
  const lado = Math.max(60, Math.min(112, finTextos - fy - 10 - altoTextos));
  const fx = 105 - lado / 2;
  const imagen = foto ? await fotoCuadrada(foto) : null;
  color(doc, "relleno", COLOR.blanco); color(doc, "linea", COLOR.tinta); doc.setLineWidth(1.5);
  rectSuave(doc, fx - 3, fy - 3, lado + 6, lado + 6, 5, "FD");
  if (imagen) doc.addImage(imagen, "JPEG", fx, fy, lado, lado);
  else dibujarHuella(doc, 105, fy + lado / 2, lado * 0.55, COLOR.naranja);

  // Cómo es, desde cuándo y el mensaje de la familia
  let y = fy + lado + 12;
  doc.setFont(fuente, "bold"); color(doc, "texto", COLOR.tinta);
  textoQueQuepa(doc, datos.join(" · "), 105, y, 180, 18);
  y += 5;
  const parrafo = (lineas) => {
    doc.setFontSize(tamParrafo);
    doc.text(lineas, 105, y + 4, { align: "center", baseline: "top", lineHeightFactor: 1.3 });
    y += 4 + lineas.length * ALTO_LINEA;
  };
  if (senas.length) { doc.setFont(fuente, "normal"); color(doc, "texto", COLOR.tinta); parrafo(senas); }
  if (fecha) {
    y += 6;
    doc.setFont(fuente, "bold"); color(doc, "texto", COLOR.naranjaOscuro);
    textoQueQuepa(doc, "Se busca desde el " + fecha, 105, y, 170, 15);
    y += 3;
  }
  if (lugar) {
    y += 6;
    doc.setFont(fuente, "bold"); color(doc, "texto", COLOR.naranjaOscuro);
    textoQueQuepa(doc, "Zona: " + lugar, 105, y, 176, 17);
    y += 3;
  }
  if (mensaje.length) { doc.setFont(fuente, "italic"); color(doc, "texto", COLOR.gris); parrafo(mensaje); }

  // Caja de abajo: QR + teléfono, grandes para que se lean en la calle
  const cy = 203, alto = 60, tx = 80, ancho = 107;
  color(doc, "relleno", COLOR.blanco); color(doc, "linea", COLOR.tinta); doc.setLineWidth(1.2);
  rectSuave(doc, 16, cy, 178, alto, 5, "FD");
  dibujarQR(doc, enlace, 18, cy + 1, alto - 2);
  const linea = (texto, dy, tam, estilo, c) => {
    doc.setFont(fuente, estilo); color(doc, "texto", c);
    textoQueQuepa(doc, texto, tx + ancho / 2, cy + dy, ancho, tam);
  };
  if (telefono) {
    linea("LLAMA AL", 9, 18, "bold", COLOR.naranjaOscuro);
    linea(telefono, 23, 46, "bold", COLOR.tinta);
    linea("O ESCANEA EL QR", 40, 18, "bold", COLOR.naranjaOscuro);
    linea("y avisa a su familia al momento", 49, 14, "normal", COLOR.tinta);
  } else {
    linea("ESCANEA EL QR", 18, 32, "bold", COLOR.naranjaOscuro);
    linea("y avisa a su familia al momento", 32, 16, "normal", COLOR.tinta);
    linea(DOMINIO.replace("https://", "") + "/p/" + codigo, 45, 12, "bold", COLOR.gris);
  }

  // Pie
  color(doc, "relleno", COLOR.tinta); rectSuave(doc, 8, 268, 194, 21, 8, "F");
  doc.rect(8, 268, 194, 10, "F");
  doc.setFont(fuente, "bold"); color(doc, "texto", COLOR.blanco); doc.setFontSize(14);
  doc.text("¡Gracias por ayudar a que vuelva a casa!", 105, 275, { align: "center", baseline: "middle" });
  // Logo + "· www.alertapatas.es", centrado
  const anchoMarca = 34;
  doc.setFont(fuente, "normal"); doc.setFontSize(10);
  const web = "  ·  www.alertapatas.es", anchoWeb = doc.getTextWidth(web);
  const x0 = 105 - (anchoMarca + anchoWeb) / 2;
  color(doc, "texto", COLOR.amarillo); doc.text(web, x0 + anchoMarca, 283, { baseline: "middle" });
  dibujarLogo(doc, x0, 283 - altoLogo(anchoMarca) / 2, anchoMarca, COLOR.blanco);

  doc.save("cartel-busqueda-" + m.nombre.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/gi, "-") + ".pdf");
}
