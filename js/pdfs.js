/*
  pdfs.js: crea los PDF para imprimir desde "Mi cuenta"
    1. Cartel para la puerta de casa
    2. Placa para el collar de cada mascota (delante el nombre, detrás el QR)
    3. Llavero del propietario (con QR, para las llaves o la mochila)
    4. Cartel de búsqueda (A4 con foto, para imprimir y repartir si se pierde)
  Usa dos librerías que solo se cargan al pulsar el botón (así la página va rápida):
    js/jspdf.umd.min.js → crea el PDF
    js/qrcode.js        → calcula el dibujo del código QR
  Todas las medidas están en milímetros.
*/
const DOMINIO = "https://alertapatas.es";          // a dónde llevan los QR
const COLOR = {
  tinta: [29, 36, 64], coral: [255, 107, 74], amarillo: [255, 201, 60],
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
async function cargarLibrerias() {
  if (!window.jspdf) await cargarScript("js/jspdf.umd.min.js");
  if (!window.qrcode) await cargarScript("js/qrcode.js");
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
  const celda = tam / n;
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

// Texto centrado que se hace más pequeño si no cabe en "ancho"
function textoQueQuepa(doc, texto, x, y, ancho, tamMax) {
  let tam = tamMax;
  doc.setFontSize(tam);
  while (doc.getTextWidth(texto) > ancho && tam > 5) doc.setFontSize(--tam);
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
// 1. CARTEL PARA LA PUERTA
// ======================================================
async function pdfCartelPuerta(mascotas) {
  if (mascotas.length === 0) return alert("Añade primero tus mascotas para poder crear el cartel.");
  await cargarLibrerias();
  const doc = nuevoPDF();

  // Fondo y marco
  color(doc, "relleno", COLOR.crema); doc.rect(0, 0, 210, 297, "F");
  color(doc, "linea", COLOR.coral); doc.setLineWidth(3);
  doc.roundedRect(8, 8, 194, 281, 8, 8, "S");

  // Franja de arriba
  color(doc, "relleno", COLOR.coral); doc.roundedRect(8, 8, 194, 38, 8, 8, "F");
  doc.rect(8, 30, 194, 16, "F");
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.blanco);
  textoQueQuepa(doc, "EN CASO DE EMERGENCIA", 105, 27, 180, 34);

  // Mensaje principal
  color(doc, "texto", COLOR.tinta);
  textoQueQuepa(doc, "AYUDA A MIS MASCOTAS", 105, 68, 180, 36);
  color(doc, "texto", COLOR.coral);
  textoQueQuepa(doc, "A SALIR POR PATAS", 105, 86, 180, 36);
  dibujarHuella(doc, 30, 108, 14, COLOR.amarillo);
  dibujarHuella(doc, 180, 108, 14, COLOR.amarillo);

  // Cuántas hay de cada tipo
  const cuenta = {};
  mascotas.forEach((m) => (cuenta[m.especie] = (cuenta[m.especie] || 0) + 1));
  const lineas = Object.entries(cuenta).map(([esp, n]) => especieConCantidad(esp, n).toUpperCase());
  const altoLinea = lineas.length > 5 ? 11 : 15;
  const altoCaja = 34 + lineas.length * altoLinea;
  color(doc, "relleno", COLOR.blanco); color(doc, "linea", COLOR.tinta); doc.setLineWidth(1.2);
  doc.roundedRect(30, 122, 150, altoCaja, 6, 6, "FD");
  color(doc, "texto", COLOR.tinta); doc.setFont("helvetica", "bold");
  textoQueQuepa(doc, "EN ESTA CASA VIVEN:", 105, 136, 130, 20);
  lineas.forEach((texto, i) => {
    color(doc, "texto", i % 2 ? COLOR.tinta : COLOR.coral);
    textoQueQuepa(doc, texto, 105, 152 + i * altoLinea, 135, lineas.length > 5 ? 20 : 28);
  });

  // Total y mensaje
  const total = mascotas.length;
  doc.setFont("helvetica", "normal"); color(doc, "texto", COLOR.tinta);
  textoQueQuepa(doc, "Total: " + total + (total === 1 ? " animal" : " animales") + ". ¡Gracias por ayudarles!",
    105, 122 + altoCaja + 12, 170, 16);

  // Teléfono de emergencias
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.coral);
  textoQueQuepa(doc, "EMERGENCIAS: 112", 105, 236, 170, 26);

  // Pie
  color(doc, "relleno", COLOR.tinta); doc.roundedRect(8, 255, 194, 34, 8, 8, "F");
  doc.rect(8, 255, 194, 14, "F");
  doc.setFont("helvetica", "bold");
  color(doc, "texto", COLOR.blanco); doc.setFontSize(22);
  doc.text("Alerta", 105, 268, { align: "right", baseline: "middle" });
  color(doc, "texto", COLOR.coral);
  doc.text("Patas", 105, 268, { baseline: "middle" });
  color(doc, "texto", COLOR.amarillo); doc.setFontSize(15);
  doc.text("www.alertapatas.es", 105, 279, { align: "center", baseline: "middle" });

  doc.save("cartel-puerta-alertapatas.pdf");
}

// ======================================================
// 2. PLACA PARA EL COLLAR (una por mascota)
// ======================================================
function dibujarPlaca(doc, m, cx, cy, d, dx) {
  const r = d / 2;
  const enlace = DOMINIO + "/p/" + m.codigo_placa;

  // --- Delante: el nombre ---
  lineaDeCorte(doc); doc.circle(cx, cy, r + 1.5, "S"); sinRayas(doc);
  color(doc, "relleno", COLOR.coral); doc.circle(cx, cy, r, "F");
  dibujarHuella(doc, cx, cy - r * 0.55, r * 0.32, COLOR.amarillo);
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.blanco);
  textoQueQuepa(doc, m.nombre.toUpperCase(), cx, cy + r * 0.02, d * 0.78, d * 1.1);
  doc.setFont("helvetica", "normal");
  textoQueQuepa(doc, "AlertaPatas", cx, cy + r * 0.6, d * 0.5, d * 0.28);

  // --- Detrás: el QR ---
  const bx = cx + dx;
  lineaDeCorte(doc); doc.circle(bx, cy, r + 1.5, "S"); sinRayas(doc);
  color(doc, "relleno", COLOR.blanco); color(doc, "linea", COLOR.tinta); doc.setLineWidth(0.6);
  doc.circle(bx, cy, r, "FD");
  const lado = d * 0.6;                                   // cabe dentro del círculo
  dibujarQR(doc, enlace, bx - lado / 2, cy - lado / 2 + r * 0.04, lado);
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.tinta);
  textoQueQuepa(doc, "ESCANÉAME", bx, cy - r * 0.78, d * 0.4, d * 0.22);
  doc.setFont("helvetica", "normal");
  textoQueQuepa(doc, m.codigo_placa, bx, cy + r * 0.8, d * 0.4, d * 0.2);
}

async function pdfPlaca(m) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  color(doc, "texto", COLOR.tinta); doc.setFont("helvetica", "bold"); doc.setFontSize(22);
  doc.text("Placa de " + m.nombre, 105, 22, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); color(doc, "texto", COLOR.gris);
  doc.text([
    "A la izquierda, la cara de delante; a la derecha, la de detrás. Están a tamaño real: imprime al 100 %",
    "(sin \"ajustar a la página\"). Recorta por la línea de puntos y pega una cara con la otra.",
    "Te damos tres tamaños: para un QR fácil de leer, mejor 32 mm o más.",
    "El QR lleva a " + DOMINIO.replace("https://", "") + "/p/" + m.codigo_placa + ", donde quien la encuentre puede avisarte.",
  ], 105, 32, { align: "center", lineHeightFactor: 1.5 });

  [[25, 72], [32, 120], [38, 178]].forEach(([d, y]) => {
    dibujarPlaca(doc, m, 70, y, d, 70);
    doc.setFontSize(10); color(doc, "texto", COLOR.gris);
    doc.text(d + " mm", 105, y, { align: "center", baseline: "middle" });
  });

  pieDePagina(doc, "AlertaPatas · El diseño es vectorial: también sirve para grabarlo con láser.");
  doc.save("placa-" + m.nombre.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/gi, "-") + ".pdf");
}

// ======================================================
// 3. LLAVERO DEL PROPIETARIO (38 × 64 mm, para las llaves o la mochila)
//    Lleva el QR de su tarjeta (/t/CODIGO). No lleva el nombre ni ningún dato:
//    el nombre solo sale en el título del PDF, para saber de quién es.
// ======================================================
async function pdfLlavero(codigoTarjeta, nombre) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  const W = 38, H = 64;
  const enlace = DOMINIO + "/t/" + codigoTarjeta;

  color(doc, "texto", COLOR.tinta); doc.setFont("helvetica", "bold"); doc.setFontSize(22);
  doc.text(nombre ? "Llavero de " + nombre : "Tu llavero AlertaPatas", 105, 22, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(10.5); color(doc, "texto", COLOR.gris);
  doc.text([
    "Imprime al 100 % (sin \"ajustar a la página\"). Van dos llaveros: uno para las llaves y otro para la mochila.",
    "Recorta las dos caras por la línea de puntos y pégalas espalda con espalda. Mejor si lo plastificas.",
    "Después haz el agujero en el círculo y pásale una anilla.",
  ], 105, 32, { align: "center", lineHeightFactor: 1.5 });

  // Dos llaveros, cada uno con su cara de delante (izquierda) y de detrás (derecha)
  [60, 150].forEach((y) => {
    dibujarLlavero(doc, enlace, 105 - W - 6, 105 + 6, y, W, H);
  });

  pieDePagina(doc, "AlertaPatas · El QR no muestra ningún dato tuyo: solo permite avisar a tus personas de confianza.");
  doc.save("llavero-alertapatas.pdf");
}

function dibujarLlavero(doc, enlace, x1, x2, y, W, H) {
  const agujero = (x) => {
    color(doc, "relleno", COLOR.blanco); doc.circle(x + W / 2, y + 6, 2.6, "F");
    lineaDeCorte(doc); doc.circle(x + W / 2, y + 6, 2.6, "S"); sinRayas(doc);
  };

  // --- Delante ---
  color(doc, "relleno", COLOR.tinta); doc.roundedRect(x1, y, W, H, 5, 5, "F");
  agujero(x1);
  doc.setFont("helvetica", "bold"); doc.setFontSize(10);
  const ancho = doc.getTextWidth("AlertaPatas"), xl = x1 + (W - ancho) / 2;
  color(doc, "texto", COLOR.blanco); doc.text("Alerta", xl, y + 16);
  color(doc, "texto", COLOR.coral); doc.text("Patas", xl + doc.getTextWidth("Alerta"), y + 16);
  dibujarHuella(doc, x1 + W / 2, y + 22.5, 6, COLOR.amarillo);
  color(doc, "texto", COLOR.amarillo); doc.setFontSize(11.5);
  doc.text(["SI ME PASA", "ALGO..."], x1 + W / 2, y + 32, { align: "center", lineHeightFactor: 1.15 });
  doc.setFont("helvetica", "normal"); doc.setFontSize(6.6); color(doc, "texto", COLOR.blanco);
  doc.text(doc.splitTextToSize(
    "...hay mascotas en casa que dependen de mí. Escanea el QR del otro lado para avisar a mis personas de confianza.", W - 6),
    x1 + W / 2, y + 44, { align: "center", lineHeightFactor: 1.3 });

  // --- Detrás ---
  color(doc, "relleno", COLOR.crema); doc.roundedRect(x2, y, W, H, 5, 5, "F");
  agujero(x2);
  color(doc, "relleno", COLOR.blanco); doc.roundedRect(x2 + 4, y + 11, W - 8, W - 8, 2, 2, "F");
  dibujarQR(doc, enlace, x2 + 5.5, y + 12.5, W - 11);
  color(doc, "texto", COLOR.coral); doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
  doc.text("¿Urgente? Llama al 112", x2 + W / 2, y + 46.5, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(6.4); color(doc, "texto", COLOR.tinta);
  doc.text(["Después escanea el QR para", "avisar a mis personas de confianza"], x2 + W / 2, y + 51.5, { align: "center", lineHeightFactor: 1.3 });
  color(doc, "texto", COLOR.gris); doc.setFont("helvetica", "bold"); doc.setFontSize(6);
  doc.text("alertapatas.es", x2 + W / 2, y + 60, { align: "center" });   // el código entero no cabe: ya va en el QR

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
  const publico = (campo) => ((m.visibilidad || {})[campo] || "todos") === "todos";
  const enlace = DOMINIO + "/p/" + m.codigo_placa;

  // Fondo y marco
  color(doc, "relleno", COLOR.crema); doc.rect(0, 0, 210, 297, "F");
  color(doc, "linea", COLOR.coral); doc.setLineWidth(3);
  doc.roundedRect(8, 8, 194, 281, 8, 8, "S");

  // Franja de arriba: ¿HAS VISTO A ...?
  color(doc, "relleno", COLOR.coral); doc.roundedRect(8, 8, 194, 50, 8, 8, "F");
  doc.rect(8, 40, 194, 18, "F");
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.blanco);
  textoQueQuepa(doc, "¿HAS VISTO A", 105, 22, 170, 26);
  color(doc, "texto", COLOR.amarillo);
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
  else dibujarHuella(doc, 105, fy + lado / 2, lado * 0.55, COLOR.coral);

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
    doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.coral);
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
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.coral); doc.setFontSize(17);
  doc.text("ESCANEA EL QR", tx, cy + 11);
  doc.setFont("helvetica", "normal"); color(doc, "texto", COLOR.tinta); doc.setFontSize(11);
  doc.text("y avisa a su familia al momento, desde donde estés.", tx, cy + 18);
  if (telefono) {
    doc.setFont("helvetica", "bold"); doc.setFontSize(20);
    doc.text("o llama al " + telefono, tx, cy + 30);
  } else {
    doc.setFontSize(9.5); color(doc, "texto", COLOR.gris);
    doc.text(DOMINIO.replace("https://", "") + "/p/" + m.codigo_placa, tx, cy + 29);
  }

  // Pie
  color(doc, "relleno", COLOR.tinta); doc.roundedRect(8, 258, 194, 31, 8, 8, "F");
  doc.rect(8, 258, 194, 12, "F");
  doc.setFont("helvetica", "bold"); color(doc, "texto", COLOR.blanco); doc.setFontSize(16);
  doc.text("¡Gracias por ayudar a que vuelva a casa!", 105, 268, { align: "center", baseline: "middle" });
  // "AlertaPatas · www.alertapatas.es" centrado, con cada trozo de su color
  doc.setFontSize(12);
  const anchoMarca = doc.getTextWidth("AlertaPatas"), anchoA = doc.getTextWidth("Alerta");
  doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  const web = "  ·  www.alertapatas.es", anchoWeb = doc.getTextWidth(web);
  const x0 = 105 - (anchoMarca + anchoWeb) / 2;
  color(doc, "texto", COLOR.amarillo); doc.text(web, x0 + anchoMarca, 280, { baseline: "middle" });
  doc.setFont("helvetica", "bold"); doc.setFontSize(12);
  color(doc, "texto", COLOR.blanco); doc.text("Alerta", x0, 280, { baseline: "middle" });
  color(doc, "texto", COLOR.coral); doc.text("Patas", x0 + anchoA, 280, { baseline: "middle" });

  doc.save("cartel-busqueda-" + m.nombre.toLowerCase().replace(/[^a-z0-9áéíóúñü]+/gi, "-") + ".pdf");
}
