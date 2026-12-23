/*
  pdfs.js: crea los PDF para imprimir desde "Mi cuenta"
    1. Cartel de emergencia para casa (rojo y blanco, en A6 o A5)
    2. Placa para el collar de cada mascota (delante el logo y, si se quiere, el teléfono; detrás el QR)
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

// Dibuja un QR de "tam" mm con la esquina de arriba a la izquierda en (x, y)
// (el tamaño incluye una zona blanca libre de cuatro cuadros a cada lado)
function dibujarQR(doc, texto, x, y, tam, c = COLOR.tinta) {
  color(doc, "relleno", COLOR.blanco);
  doc.rect(x, y, tam, tam, "F");
  const qr = window.qrcode(0, "M");
  qr.addData(texto);
  qr.make();
  const borde = tam * 4 / (qr.getModuleCount() + 8);
  dibujarQRSinMargen(doc, texto, x + borde, y + borde, tam - 2 * borde, c);
}
// Solo los cuadros: el fondo claro de alrededor lo tiene que poner quien lo usa
function dibujarQRSinMargen(doc, texto, x, y, tam, c = COLOR.tinta) {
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
// 1. CARTEL DE EMERGENCIA PARA CASA
// ======================================================
// Esquinas continuas: dos controles coincidentes en el vértice mantienen
// curvatura cero al entrar y salir de cada tramo recto (continuidad G2).
function rectCurvaCartel(doc,x,y,w,h,r,c) {
  color(doc,"relleno",c);
  doc.path([
    {op:"m",c:[x+r,y]}, {op:"l",c:[x+w-r,y]},
    {op:"c",c:[x+w,y,x+w,y,x+w,y+r]},
    {op:"l",c:[x+w,y+h-r]}, {op:"c",c:[x+w,y+h,x+w,y+h,x+w-r,y+h]},
    {op:"l",c:[x+r,y+h]}, {op:"c",c:[x,y+h,x,y+h,x,y+h-r]},
    {op:"l",c:[x,y+r]}, {op:"c",c:[x,y,x,y,x+r,y]},
    {op:"h"}
  ]).fill();
}

// Familia de pictogramas de rescate: trazos originales en una cuadrícula de 48,
// un solo color y peso óptico uniforme. Los puntos representan ojos, no adornos.
const PICTOGRAMAS_CARTEL = {
  perro: {
    trazo:"M 12 16 C 12 7 36 7 36 16 M 12 12 C 5 10 2 17 4 25 C 5 30 9 31 12 26 L 15 18 M 36 12 C 43 10 46 17 44 25 C 43 30 39 31 36 26 L 33 18 M 12 26 C 10 42 38 42 36 26 M 21 29 Q 24 27 27 29 Q 27 32 24 33 Q 21 32 21 29 Z M 24 33 L 24 35 M 19 35 Q 22 38 24 35 Q 26 38 29 35",
    ojos:[[17.5,23],[30.5,23]]
  },
  gato: {
    trazo:"M 8 25 L 8 7 Q 8 4 11 7 L 21 15 Q 24 14 27 15 L 37 7 Q 40 4 40 7 L 40 25 C 44 43 4 43 8 25 Z M 21 29 L 27 29 L 24 32 Z M 24 32 L 24 35 M 20 35 Q 22 37 24 35 Q 26 37 28 35 M 3 28 L 14 30 M 3 35 L 14 33 M 34 30 L 45 28 M 34 33 L 45 35",
    ojos:[[17,24],[31,24]]
  },
  conejo: {
    trazo:"M 14 23 C 8 11 10 3 15 3 C 20 3 22 12 21 21 Q 24 20 27 21 C 26 12 28 3 33 3 C 38 3 40 11 34 23 C 48 36 38 44 24 44 C 10 44 0 36 14 23 Z M 15 9 L 17 17 M 33 9 L 31 17 M 22 34 L 26 34 L 24 37 Z M 24 37 L 24 39",
    ojos:[[16,31],[32,31]]
  },
  hamster: {
    trazo:"M 10 18 C 5 16 6 8 11 8 C 15 8 17 10 17 13 Q 24 9 31 13 C 31 10 33 8 37 8 C 42 8 43 16 38 18 C 40 21 44 25 44 32 C 44 40 35 44 24 42 C 13 44 4 40 4 32 C 4 25 8 21 10 18 Z M 11 12 L 13 14 M 37 12 L 35 14 M 21 27 Q 24 25 27 27 Q 27 30 24 31 Q 21 30 21 27 Z M 24 31 L 24 33 M 18 33 Q 20 36 24 33 Q 28 36 30 33 M 21 35 L 21 38 Q 24 39 27 38 L 27 35 M 24 35 L 24 38 M 9 31 Q 12 29 15 31 M 33 31 Q 36 29 39 31",
    ojos:[[16,23],[32,23]]
  },
  roedor: {
    trazo:"M 9 24 C 2 21 3 9 10 9 C 15 9 18 13 18 17 C 20 15 25 15 30 17 C 34 9 42 11 43 18 C 44 24 40 27 36 27 L 42 32 Q 45 35 40 37 C 30 44 13 42 9 33 C 7 29 7 26 9 24 Z M 42 33 L 46 30 M 42 35 L 46 37 M 13 38 C 6 46 1 43 2 37",
    ojos:[[33,27]]
  },
  ave: {
    trazo:"M 5 29 L 13 25 C 16 21 18 14 24 11 C 32 7 39 12 39 19 L 45 23 L 38 26 C 34 37 26 40 15 37 L 5 40 L 9 33 Z M 15 29 C 19 21 29 22 31 26 C 26 34 20 35 15 29 Z M 23 38 L 22 44 M 29 37 L 30 44 M 19 44 L 25 44 M 27 44 L 33 44",
    ojos:[[34,18]]
  },
  tortuga: {
    trazo:"M 7 27 C 7 8 33 8 35 27 Z M 7 27 L 4 32 L 10 32 L 13 27 M 17 27 L 17 34 L 12 34 M 28 27 L 31 34 L 35 34 M 35 27 C 34 21 37 17 41 18 C 47 19 47 26 42 28 L 35 28 M 7 27 L 2 23 M 20 14 C 15 17 13 22 13 27 M 20 14 C 25 17 29 23 29 27 M 13 23 L 29 23",
    ojos:[[42,22]]
  },
  reptil: {
    trazo:"M 8 34 C 2 40 5 45 13 42 C 20 39 21 30 25 25 C 30 27 34 25 38 20 L 44 14 Q 46 8 40 7 L 33 7 C 29 8 26 12 26 17 C 20 21 15 25 13 33 M 13 33 L 8 34 M 20 23 L 13 18 L 7 19 M 13 18 L 12 12 M 28 25 L 34 31 L 40 30 M 34 31 L 34 37 M 17 31 L 9 26 L 3 28 M 24 28 L 27 36 L 32 39",
    ojos:[[37,12]]
  },
  serpiente: {
    trazo:"M 4 41 C 16 42 35 46 42 37 C 48 28 34 23 23 25 C 16 26 12 23 13 19 C 14 15 21 15 26 17 C 30 22 40 22 43 16 C 46 11 42 7 36 6 C 30 5 25 8 25 11 C 15 9 5 13 5 21 C 5 30 16 34 25 32 C 32 30 37 32 36 35 C 35 40 14 40 4 41 Z M 43 16 L 46 17 L 48 15 M 46 17 L 48 19",
    ojos:[[37,12]]
  },
  pez: {
    trazo:"M 5 24 L 2 10 Q 12 12 17 19 C 27 10 40 14 46 24 C 40 34 27 38 17 29 Q 12 36 2 38 Z M 33 16 Q 29 24 33 32 M 24 16 L 22 9 L 33 15",
    ojos:[[39,23]]
  },
  caballo: {
    trazo:"M 10 42 C 12 35 12 25 17 17 L 20 6 L 25 13 L 32 5 L 35 15 C 38 20 40 25 43 29 C 46 33 43 38 37 37 L 29 30 C 28 34 25 39 24 42 Z M 17 17 C 11 18 7 25 7 33 M 20 16 C 17 23 17 29 16 35",
    ojos:[[32,22]]
  },
  otros: {trazo:""}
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
  if (!icono.trazo) { dibujarHuella(doc,cx,cy,tam*.74,c); return; }
  const escala=tam/48,x=cx-tam/2,y=cy-tam/2;
  doc.saveGraphicsState();
  color(doc,"linea",c); color(doc,"relleno",c);
  doc.setLineWidth(2.15*escala);doc.setLineCap("round");doc.setLineJoin("round");
  doc.path(trazoParaPDF(icono.trazo,{x:0,y:0},x,y,escala)).stroke();
  for(const [ox,oy] of icono.ojos||[]) doc.circle(x+ox*escala,y+oy*escala,1.3*escala,"F");
  doc.restoreGraphicsState();
}

// Tamaños del cartel, en milímetros. El dibujo está pensado en A6 y el A5 es el mismo, más grande.
const TAMANOS_CARTEL = { A6: [105, 148], A5: [148, 210] };

// enlace: QR de la casa o null si se eligió «sin QR». Todo el cartel es vectorial.
async function pdfCartelPuerta(mascotas, enlace = null, tamano = "A6") {
  if (!mascotas.length) throw Error("No hay mascotas");
  if (!TAMANOS_CARTEL[tamano]) throw Error("Tamaño de cartel desconocido");
  await cargarLibrerias();
  const doc = nuevoPDF();
  const rojo = [178, 30, 45], papel = [255, 253, 250];
  const cuenta = new Map();
  mascotas.forEach(m=>cuenta.set(m.especie,(cuenta.get(m.especie)||0)+1));
  let grupos = [...cuenta].sort((a,b)=>b[1]-a[1])
    .map(([esp,n])=>({esp,n,texto:especieConCantidad(esp,n).replace(/^\d+ /,"")}));
  if (grupos.length > 6) {
    const n=grupos.slice(5).reduce((s,g)=>s+g.n,0);
    grupos=grupos.slice(0,5).concat({esp:"otro",n,texto:n===1?"otra mascota":"otras mascotas"});
  }

  // El cartel va centrado en una hoja A4, a tamaño real, con su línea de corte.
  const [W,H]=TAMANOS_CARTEL[tamano], k=W/105, x0=(210-W)/2, y0=(297-H)/2+(tamano==="A6"?0:4);
  const X=v=>x0+v*k, Y=v=>y0+v*k;
  const centrado=(t,x,y,ancho,tam)=>textoQueQuepa(doc,t,X(x),Y(y),ancho*k,tam*k);
  doc.setFont("helvetica","bold");doc.setFontSize(12);color(doc,"texto",COLOR.tinta);
  doc.text("Cartel de emergencia para casa · "+tamano,105,16,{align:"center"});
  doc.setFont("helvetica","normal");doc.setFontSize(10);color(doc,"texto",COLOR.gris);
  doc.text("Imprime al 100 % (sin \"ajustar a la página\") y recorta por la línea de puntos. Mejor si lo plastificas.",105,22,{align:"center"});
  lineaDeCorte(doc);doc.rect(x0-1,y0-1,W+2,H+2,"S");sinRayas(doc);

  rectCurvaCartel(doc,x0,y0,W,H,6*k,rojo);
  dibujarLogo(doc,X(30),Y(7),45*k,COLOR.blanco,COLOR.blanco);
  doc.setFont("helvetica","bold"); color(doc,"texto",COLOR.blanco);
  centrado("En caso de",52.5,20.5,90,14);
  centrado("EMERGENCIA",52.5,30.5,93,33);

  rectCurvaCartel(doc,X(6),Y(38.5),93*k,66*k,5*k,papel);
  color(doc,"texto",COLOR.tinta);
  centrado(mascotas.length===1?"EN ESTA CASA VIVE":"EN ESTA CASA VIVEN",52.5,45,86,11);

  // Una imagen por especie, siempre acompañada de cantidad y nombre.
  // Hasta tres especies: mucha presencia; de cuatro a seis: rejilla compacta.
  const pocos=grupos.length<=3;
  const cols=pocos?grupos.length:grupos.length<=4?2:3;
  // Todos los nombres, del mismo tamaño: el que necesite el más largo
  const anchoCol=86/cols, tamNombre=pocos?[17,14,11.5][cols-1]:cols===2?10:8.5;
  doc.setFontSize(10);
  const masLargo=Math.max(...grupos.map(g=>doc.getTextWidth(g.texto.toUpperCase())))/10;
  const tamTexto=Math.max(6,Math.min(tamNombre,(anchoCol-3)/masLargo));
  grupos.forEach((g,i)=>{
    const fila=Math.floor(i/cols),col=i%cols;
    const enFila=Math.min(cols,grupos.length-fila*cols);
    const x=52.5+(col-(enFila-1)/2)*anchoCol;
    const icono=(cx,cy,t)=>dibujarPictogramaCartel(doc,g.esp,X(cx),Y(cy),t*k,rojo);
    if (pocos) {
      icono(x-8.5,63,cols===3?14:17);
      color(doc,"texto",rojo); centrado(String(g.n),x+8.5,63,14,cols===3?36:42);
      color(doc,"texto",COLOR.tinta); centrado(g.texto.toUpperCase(),x,79,anchoCol-3,tamTexto);
    } else {
      const cy=56+fila*18.5;
      icono(x-6.5,cy,11);
      color(doc,"texto",rojo); centrado(String(g.n),x+6.5,cy,12,24);
      color(doc,"texto",COLOR.tinta); centrado(g.texto.toUpperCase(),x,cy+9,anchoCol-3,tamTexto);
    }
  });
  color(doc,"linea",[226,218,216]);doc.setLineWidth(.2*k);
  doc.line(X(14),Y(89.5),X(91),Y(89.5));
  color(doc,"texto",rojo);
  centrado("AVISA A LOS BOMBEROS",52.5,97,84,18);

  // QR independiente del 112. El espacio en blanco incluye cuatro módulos
  // de margen interno; alto contraste, sin decoración ni logo sobre el código.
  color(doc,"texto",COLOR.blanco);
  if (enlace) {
    dibujarQR(doc,enlace,X(6),Y(109),34*k,COLOR.tinta);
    centrado("Emergencias: 112",71.5,113.5,56,17);
    color(doc,"linea",[236,177,183]);doc.setLineWidth(.25*k);doc.line(X(45),Y(121),X(98),Y(121));
    centrado("Escanea el QR",71.5,128,54,15);
    doc.setFont("helvetica","normal");
    centrado("para avisar a su familia",71.5,134.5,54,11);
    centrado("alertapatas.es",71.5,140.5,54,9);
  } else {
    centrado("Emergencias",52.5,113,90,14);
    centrado("112",52.5,124.5,90,46);
    doc.setFont("helvetica","normal");
    centrado("AlertaPatas.es",52.5,138,90,11);
  }
  doc.save("cartel-emergencia-casa-alertapatas.pdf");
}

// ======================================================
// 2. PLACA PARA EL COLLAR (una por mascota)
// ======================================================
// Círculo de "d" mm con una pestaña arriba para la anilla. (cx, cy) es el centro del círculo.
const PESTANA = 5.2, AGUJERO = 2.2;   // radios en milímetros
function siluetaPlaca(doc, cx, cy, r, c) {
  const py = cy - r - 1.5;
  lineaDeCorte(doc); doc.circle(cx, cy, r + 0.3, "S"); doc.circle(cx, py, PESTANA + 0.3, "S"); sinRayas(doc);
  color(doc, "relleno", c);
  doc.circle(cx, cy, r, "F"); doc.circle(cx, py, PESTANA, "F");
  color(doc, "relleno", COLOR.blanco); doc.circle(cx, py, AGUJERO, "F");
  color(doc, "linea", [120, 120, 120]); doc.setLineWidth(0.2); doc.circle(cx, py, AGUJERO, "S");
}
function dibujarPlaca(doc, m, cx, cy, d, dx, telefono) {
  const r = d / 2;
  if (!m.codigo_placa) throw Error("Falta código de mascota");
  const enlace = DOMINIO + "/p/" + m.codigo_placa;

  // --- Delante: el logo en grande, la web y, si se ha elegido, el teléfono ---
  siluetaPlaca(doc, cx, cy, r, COLOR.naranja);
  dibujarSimbolo(doc, cx, cy - d * (telefono ? 0.16 : 0.09), d * (telefono ? 0.52 : 0.64), COLOR.tinta);
  color(doc, "texto", COLOR.tinta); doc.setFont("Inter", "bold");
  textoQueQuepa(doc, "AlertaPatas.es", cx, cy + d * (telefono ? 0.12 : 0.24), d * (telefono ? 0.6 : 0.68), d);
  if (telefono) {
    doc.setFont("InterTitulo", "normal");
    textoQueQuepa(doc, telefono, cx, cy + d * 0.265, d * 0.74, d * 0.42);
  }

  // --- Detrás: el QR, tan grande como cabe en el círculo, y el código ---
  const bx = cx + dx;
  siluetaPlaca(doc, bx, cy, r, COLOR.blanco);
  const lado = d * 0.61;                                   // solo los cuadros; alrededor queda blanco
  dibujarQRSinMargen(doc, enlace, bx - lado / 2, cy - lado / 2 - d * 0.03, lado);
  doc.setFont("Inter", "bold"); color(doc, "texto", COLOR.tinta);
  textoQueQuepa(doc, m.codigo_placa, bx, cy + d * 0.365, d * 0.5, d * 0.2);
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
    "2. Recorta las dos caras de una medida y pega una con otra.",
    "3. Plastifícala: el papel se moja y se rompe. Después haz el agujero para la anilla.",
    "4. Escanea el QR con el móvil antes de ponérsela.",
  ], 105, 33, { align: "center", lineHeightFactor: 1.55 });

  [[32, 90], [38, 152]].forEach(([d, y]) => {
    dibujarPlaca(doc, m, 70, y, d, 70, telefono);
    doc.setFont("Inter", "normal"); doc.setFontSize(10); color(doc, "texto", COLOR.gris);
    doc.text(d + " mm", 105, y, { align: "center", baseline: "middle" });
  });

  doc.setFont("Inter", "bold"); doc.setFontSize(10.5); color(doc, "texto", COLOR.tinta);
  doc.text("La placa de papel es provisional. Revísala a menudo y cámbiala si se estropea.", 105, 190, { align: "center" });
  doc.save("placa-" + nombreDeArchivo(nombre) + ".pdf");
}

// ======================================================
// 3. TARJETA Y LLAVERO DEL PROPIETARIO (en el mismo PDF)
//    Tarjeta de 85,6 × 54 mm para la cartera y llavero de 38 × 72 mm para las
//    llaves o la mochila. Llevan el QR de /t/CODIGO. No llevan el nombre ni ningún dato:
//    el nombre solo sale en el título del PDF, para saber de quién es.
// ======================================================
async function pdfTarjetaYLlavero(codigoTarjeta, nombre) {
  await cargarLibrerias();
  const doc = nuevoPDF();
  const enlace = DOMINIO + "/t/" + codigoTarjeta;
  if (!codigoTarjeta) throw Error("Falta código de tarjeta");
  await usarLetraWeb(doc);
  nombre = textoWeb(doc, nombre);

  color(doc, "texto", COLOR.tinta); doc.setFont("InterTitulo", "normal");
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
  const W = 38, H = 72;
  dibujarLlavero(doc, enlace, 14, 14 + W + 6, 145, W, H);
  dibujarLlavero(doc, enlace, 210 - 14 - 2 * W - 6, 210 - 14 - W, 145, W, H);

  pieDePagina(doc, "AlertaPatas · Permite pedir ayuda o registrar un objeto encontrado.");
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
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.2); color(doc, "texto", COLOR.blanco);
  doc.text(doc.splitTextToSize(
    "...hay mascotas en casa que dependen de mí. Escanea el QR del otro lado para avisar a mis contactos de confianza.", W - 5),
    x1 + W / 2, y + 45, { align: "center", lineHeightFactor: 1.25 });

  // --- Detrás ---
  color(doc, "relleno", COLOR.crema); doc.roundedRect(x2, y, W, H, 5, 5, "F");
  agujero(x2);
  color(doc, "relleno", COLOR.blanco); doc.roundedRect(x2 + 4, y + 11, W - 8, W - 8, 2, 2, "F");
  dibujarQR(doc, enlace, x2 + 5.5, y + 12.5, W - 11);
  color(doc, "texto", COLOR.naranjaOscuro); doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
  doc.text("¿Urgente? Llama al 112", x2 + W / 2, y + 47, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(8); color(doc, "texto", COLOR.tinta);
  doc.text(["Escanea el QR", "si me pasa algo o", "encuentras mis llaves", "o mi mochila."], x2 + W / 2, y + 52.5, { align: "center", lineHeightFactor: 1.2 });
  color(doc, "texto", COLOR.gris); doc.setFont("helvetica", "bold"); doc.setFontSize(7.5);
  doc.text("alertapatas.es", x2 + W / 2, y + 68.5, { align: "center" });   // el código entero no cabe: ya va en el QR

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
  doc.roundedRect(8, 8, 194, 281, 8, 8, "S");

  // Franja de arriba: ¿HAS VISTO A ...?
  color(doc, "relleno", COLOR.naranja); doc.roundedRect(8, 8, 194, 46, 8, 8, "F");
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
  doc.roundedRect(fx - 3, fy - 3, lado + 6, lado + 6, 5, 5, "FD");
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
  doc.roundedRect(16, cy, 178, alto, 5, 5, "FD");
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
  color(doc, "relleno", COLOR.tinta); doc.roundedRect(8, 268, 194, 21, 8, 8, "F");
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
