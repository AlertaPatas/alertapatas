/*
  admin.js: lo que hace la página admin.html (panel de administración)
  1. Comprueba que has entrado y que tu cuenta es de administración
  2. Pinta las cifras de "ahora mismo" (admin_resumen)
  3. Pinta el histórico en gráficas de barras (admin_serie), con tabla
  4. Muestra los ajustes y los guarda (admin_guardar_ajuste)
  5. Muestra el listado de cuentas (admin_cuentas): email, nombre y números.
     Nunca teléfonos, nombres de mascotas ni ubicaciones.
*/
const aviso = document.getElementById("aviso");
const tooltip = document.getElementById("tooltip");
let diasElegidos = 30;

// Qué gráficas se pintan y de dónde sale cada una (tipo y, si hace falta, detalle)
const GRAFICAS = [
  { titulo: "Cuentas nuevas", tipo: "cuenta_nueva" },
  { titulo: "Mascotas nuevas", tipo: "mascota_nueva" },
  { titulo: "Escaneos de placa", tipo: "escaneo_placa" },
  { titulo: "«Avisar a su familia» desde la placa", tipo: "aviso_encontrada" },
  { titulo: "Búsquedas iniciadas", tipo: "busqueda_activada" },
  { titulo: "Mascotas que volvieron a casa", tipo: "busqueda_resultado", detalle: "volvio" },
  { titulo: "Alertas enviadas a la Comunidad", tipo: "alerta_comunidad" },
  { titulo: "Miembros nuevos de la Comunidad", tipo: "miembro_nuevo" },
  { titulo: "Alertas de la tarjeta de emergencia", tipo: "aviso_accidente" },
  { titulo: "Pruebas del plan («Probar tu plan»)", tipo: "prueba_plan" },
  { titulo: "Contactos de confianza que aceptan", tipo: "invitacion_aceptada" },
];

// ---------- 1. ¿PUEDE ENTRAR? ----------
async function empezar() {
  const { data } = await bd.auth.getSession();
  document.getElementById("cargando").hidden = true;
  if (!data.session) {
    document.getElementById("sin-permiso").hidden = false;
    return;
  }
  const { data: resumen, error } = await bd.rpc("admin_resumen");
  if (error) {   // NO_ADMIN u otro problema: no enseñamos nada
    document.getElementById("sin-permiso").hidden = false;
    return;
  }
  document.getElementById("panel").hidden = false;
  pintarResumen(resumen);
  cargarHistorico();
  cargarAjustes();
  cargarCuentas();
}

// ---------- 2. AHORA MISMO ----------
const NOMBRES_ESPECIE = { perro: "perros", gato: "gatos", otro: "otras" };

function pintarResumen(r) {
  const n = (x) => (x == null ? "–" : Number(x).toLocaleString("es-ES"));
  const especies = Object.entries(r.por_especie || {})
    .sort((a, b) => b[1] - a[1])
    .map(([e, c]) => n(c) + " " + (NOMBRES_ESPECIE[e] || e)).join(" · ");
  const terminadas = (r.volvieron || 0) + (r.terminadas_otro || 0);
  const espera = Object.entries(r.lista_espera || {}).map(([s, c]) => n(c) + " " + s).join(" · ");

  const cifras = [
    ["Cuentas", n(r.cuentas), n(r.cuentas_activas_30) + " han entrado en los últimos 30 días"],
    ["Mascotas", n(r.mascotas), especies || "Todavía ninguna"],
    ["En búsqueda ahora", n(r.en_busqueda), "Mascotas con el modo búsqueda activado"],
    ["Han vuelto a casa", n(r.volvieron),
      terminadas ? "De " + n(terminadas) + " búsquedas respondidas" +
        (r.horas_mediana != null ? " · mitad en menos de " + n(r.horas_mediana) + " h" : "")
      : "Se cuenta desde hoy, al desactivar el modo búsqueda"],
    ["Contactos de confianza", n(r.confianza_aceptadas), n(r.confianza_pendientes) + " invitaciones sin aceptar"],
    ["Tarjetas creadas", n(r.con_tarjeta), "Cuentas con tarjeta Patas en buenas manos"],
    ["Comunidad AlertaPatas", n(r.miembros), n(r.miembros_sin_mascota) + " miembros sin mascota"],
    ["Zonas de la Comunidad", n(r.zonas), r.radio_medio != null ? "Radio medio " + n(r.radio_medio) + " km" : "Todavía ninguna"],
    ["Cómo se enteran", n(r.miembros_movil) + " / " + n(r.miembros_email),
      "Miembros por móvil / por email" + (r.alertas_dia_media != null ? " · eligen " + n(r.alertas_dia_media) + " alertas al día de media" : "")],
    ["Avisos al móvil activados", n(r.movil_activado), "Cuentas con avisos al móvil"],
    ["Lista de espera", n(Object.values(r.lista_espera || {}).reduce((a, b) => a + b, 0)), espera || "Nadie apuntado todavía"],
  ];
  const caja = document.getElementById("cifras");
  caja.replaceChildren(...cifras.map(([titulo, valor, nota]) => {
    const t = document.createElement("div");
    t.className = "admin-cifra";
    const h = document.createElement("p"); h.className = "admin-cifra__titulo"; h.textContent = titulo;
    const v = document.createElement("p"); v.className = "admin-cifra__valor"; v.textContent = valor;
    const p = document.createElement("p"); p.className = "admin-cifra__nota"; p.textContent = nota;
    t.append(h, v, p);
    return t;
  }));

  document.getElementById("contando-desde").textContent = r.contando_desde
    ? "El contador funciona desde el " + new Date(r.contando_desde).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }) +
      ". Lo anterior se ha recuperado de lo que seguía guardado."
    : "El contador empieza a contar con lo próximo que pase en la web. Lo anterior se ha recuperado de lo que seguía guardado.";
}

// ---------- 3. HISTÓRICO ----------
document.querySelectorAll(".admin-periodo button").forEach((b) => {
  b.addEventListener("click", () => {
    diasElegidos = Number(b.dataset.dias);
    document.querySelectorAll(".admin-periodo button").forEach((o) =>
      o.classList.toggle("boton--secundario", o !== b));
    cargarHistorico();
  });
});

// Fecha "AAAA-MM-DD" de hoy en España (para que los días cuadren con la base de datos)
function hoyEnEspana() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
}
function sumarDias(fecha, dias) {
  const d = new Date(fecha + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
// Lunes de la semana de una fecha
function lunes(fecha) {
  const d = new Date(fecha + "T12:00:00Z");
  return sumarDias(fecha, -((d.getUTCDay() + 6) % 7));
}

// Los "cajones" de las barras: un día (30 días), una semana (90) o un mes (1 año)
function cajones(dias) {
  const hoy = hoyEnEspana();
  const inicio = sumarDias(hoy, -(dias - 1));
  const lista = [];
  if (dias <= 31) {
    for (let f = inicio; f <= hoy; f = sumarDias(f, 1)) lista.push({ clave: f, desde: f, hasta: f });
  } else if (dias <= 120) {
    for (let f = lunes(inicio); f <= hoy; f = sumarDias(f, 7)) lista.push({ clave: f, desde: f, hasta: sumarDias(f, 6) });
  } else {
    let [a, m] = inicio.split("-").map(Number);
    const [ah, mh] = hoy.split("-").map(Number);
    while (a < ah || (a === ah && m <= mh)) {
      const clave = a + "-" + String(m).padStart(2, "0");
      lista.push({ clave, desde: clave + "-01", hasta: clave + "-31" });
      m++; if (m > 12) { m = 1; a++; }
    }
  }
  return lista;
}

function nombreCajon(c, dias) {
  const d = new Date(c.desde + "T12:00:00Z");
  if (dias <= 31) return d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  if (dias <= 120) return "Semana del " + d.toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
  return d.toLocaleDateString("es-ES", { month: "long", year: "numeric", timeZone: "UTC" });
}
function etiquetaEje(c, dias) {
  const d = new Date(c.desde + "T12:00:00Z");
  if (dias > 120) return d.toLocaleDateString("es-ES", { month: "short", year: "2-digit", timeZone: "UTC" }).replace(".", "");
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: "UTC" }).replace(".", "");
}

async function cargarHistorico() {
  const { data, error } = await bd.rpc("admin_serie", { p_dias: diasElegidos });
  if (error) return mostrarAviso(aviso, "No se ha podido cargar el histórico: " + error.message, "error");
  const lista = cajones(diasElegidos);
  const cajonDe = (dia) => (diasElegidos <= 31 ? dia : diasElegidos <= 120 ? lunes(dia) : dia.slice(0, 7));

  document.getElementById("explica-barras").textContent = diasElegidos <= 31
    ? "Cada barra es un día. Pasa el dedo o el ratón por encima para ver el número."
    : diasElegidos <= 120 ? "Cada barra es una semana. Pasa el dedo o el ratón por encima para ver el número."
    : "Cada barra es un mes. Pasa el dedo o el ratón por encima para ver el número.";

  const series = GRAFICAS.map((g) => {
    const valores = Object.fromEntries(lista.map((c) => [c.clave, 0]));
    (data || []).forEach((fila) => {
      if (fila.tipo !== g.tipo || (g.detalle && fila.detalle !== g.detalle)) return;
      const clave = cajonDe(fila.dia);
      if (clave in valores) valores[clave] += Number(fila.total);
    });
    return { ...g, valores };
  });

  const caja = document.getElementById("graficas");
  caja.replaceChildren(...series.map((s) => grafica(s, lista)));
  pintarTabla(series, lista);
}

// Una gráfica de barras sencilla (SVG), con el total del periodo arriba
const SVG = "http://www.w3.org/2000/svg";
function grafica(serie, lista) {
  const valores = lista.map((c) => serie.valores[c.clave]);
  const total = valores.reduce((a, b) => a + b, 0);
  const maximo = Math.max(...valores, 1);

  const tarjeta = document.createElement("figure");
  tarjeta.className = "admin-grafica";
  const titulo = document.createElement("figcaption");
  const nombre = document.createElement("span"); nombre.textContent = serie.titulo;
  const cifra = document.createElement("strong"); cifra.textContent = total.toLocaleString("es-ES");
  titulo.append(nombre, cifra);

  const ancho = 320, alto = 110, abajo = 18, arriba = 14;
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${ancho} ${alto}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", serie.titulo + ": " + total + " en el periodo");

  // Línea de base y valor máximo (para saber la escala)
  const base = document.createElementNS(SVG, "line");
  Object.entries({ x1: 0, x2: ancho, y1: alto - abajo, y2: alto - abajo, class: "admin-grafica__base" })
    .forEach(([k, v]) => base.setAttribute(k, v));
  svg.append(base);
  const tope = document.createElementNS(SVG, "text");
  Object.entries({ x: 0, y: 10, class: "admin-grafica__eje" }).forEach(([k, v]) => tope.setAttribute(k, v));
  tope.textContent = "máx. " + Math.max(...valores).toLocaleString("es-ES");
  svg.append(tope);

  const paso = ancho / lista.length;
  const hueco = Math.min(2, paso * 0.25);
  lista.forEach((c, i) => {
    const v = valores[i];
    const h = v ? Math.max(3, (v / maximo) * (alto - abajo - arriba)) : 0;
    const x = i * paso + hueco / 2;
    if (h) {
      const barra = document.createElementNS(SVG, "path");
      const w = paso - hueco, y = alto - abajo - h, r = Math.min(4, w / 2, h);
      barra.setAttribute("d", `M${x},${alto - abajo} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${alto - abajo} Z`);
      barra.setAttribute("class", "admin-grafica__barra");
      svg.append(barra);
    }
    // Zona invisible más grande que la barra, para el tooltip
    const zona = document.createElementNS(SVG, "rect");
    Object.entries({ x: i * paso, y: 0, width: paso, height: alto - abajo, class: "admin-grafica__zona" })
      .forEach(([k, val]) => zona.setAttribute(k, val));
    const texto = nombreCajon(c, diasElegidos) + ": " + v.toLocaleString("es-ES");
    zona.addEventListener("pointerenter", (e) => mostrarTooltip(e, texto));
    zona.addEventListener("pointermove", (e) => mostrarTooltip(e, texto));
    zona.addEventListener("pointerleave", () => (tooltip.hidden = true));
    svg.append(zona);
  });

  // Fechas del eje: la primera y la última
  [[0, "start"], [lista.length - 1, "end"]].forEach(([i, ancla]) => {
    const t = document.createElementNS(SVG, "text");
    Object.entries({ x: ancla === "start" ? 0 : ancho, y: alto - 4, "text-anchor": ancla, class: "admin-grafica__eje" })
      .forEach(([k, v]) => t.setAttribute(k, v));
    t.textContent = etiquetaEje(lista[i], diasElegidos);
    svg.append(t);
  });

  tarjeta.append(titulo, svg);
  return tarjeta;
}

function mostrarTooltip(e, texto) {
  tooltip.textContent = texto;
  tooltip.hidden = false;
  const x = Math.min(e.clientX + 12, window.innerWidth - tooltip.offsetWidth - 8);
  tooltip.style.left = x + "px";
  tooltip.style.top = (e.clientY - tooltip.offsetHeight - 10) + "px";
}

function pintarTabla(series, lista) {
  const tabla = document.createElement("table");
  const cabecera = tabla.createTHead().insertRow();
  ["Periodo", ...series.map((s) => s.titulo)].forEach((t) => {
    const th = document.createElement("th"); th.textContent = t; cabecera.append(th);
  });
  const cuerpo = tabla.createTBody();
  [...lista].reverse().forEach((c) => {
    const fila = cuerpo.insertRow();
    fila.insertCell().textContent = nombreCajon(c, diasElegidos);
    series.forEach((s) => (fila.insertCell().textContent = s.valores[c.clave].toLocaleString("es-ES")));
  });
  const envoltorio = document.createElement("div");
  envoltorio.className = "admin-tabla__scroll";
  envoltorio.append(tabla);
  document.getElementById("tabla").replaceChildren(envoltorio);
}

// ---------- 4. AJUSTES ----------
// Hay dos tipos: los que son iguales para todo el mundo («Para todos») y los
// que cambian según el plan («Gratis» y «Con suscripción»).
const formAjustes = document.getElementById("form-ajustes");
// Hay cambios sin guardar si algún botón «Guardar» está activo: entonces, antes de salir
// de la página, se pregunta. (vigilarCambios está en js/app.js, que se carga después de este archivo)
document.addEventListener("DOMContentLoaded", () => vigilarCambios(
  () => !!formAjustes.querySelector("[data-guardar]:not(:disabled)"),
  () => formAjustes.querySelectorAll("[data-guardar]:not(:disabled)").forEach((b) => b.click())));
// Orden de los grupos (de lo que más se toca a lo que menos) y una frase que explica cada uno
const ORDEN_GRUPOS = ["Suscripción", "Gratis y suscripción", "Invitaciones", "Ficha completa", "Fichas de mascotas",
  "Placa y tarjeta", "Comunidad AlertaPatas"];
const INTRO_GRUPOS = {
  "Suscripción": "Precio y prueba gratis.",
  "Gratis y suscripción": "Lo que tiene cada cuenta según su plan.",
  "Invitaciones": "El premio por invitar a alguien.",
  "Ficha completa": "Qué datos hacen falta para que el paso «Completa su ficha» de «Tu plan» cuente como hecho. " +
    "En la ficha salen marcados como «Necesario». Nunca impiden guardarla.",
  "Fichas de mascotas": "Límites de cada ficha.",
  "Placa y tarjeta": "Frenos contra abusos al escanear.",
  "Comunidad AlertaPatas": "Zonas y alertas de los miembros.",
};

async function cargarAjustes() {
  const { data, error } = await bd.from("ajustes").select("*").order("orden");
  if (error) return mostrarAviso(aviso, "No se han podido cargar los ajustes: " + error.message, "error");
  const grupos = {};
  data.forEach((a) => (grupos[a.grupo] ||= []).push(a));
  const nombres = Object.keys(grupos).sort((x, y) =>
    (ORDEN_GRUPOS.indexOf(x) + 1 || 99) - (ORDEN_GRUPOS.indexOf(y) + 1 || 99));
  formAjustes.replaceChildren(...nombres.map((grupo) => {
    const fieldset = document.createElement("fieldset");
    fieldset.className = "grupo";
    const legend = document.createElement("legend"); legend.textContent = grupo;
    fieldset.append(legend);
    if (INTRO_GRUPOS[grupo]) {
      const intro = document.createElement("p");
      intro.className = "grupo__nota nota-visible";
      intro.textContent = INTRO_GRUPOS[grupo];
      fieldset.append(intro);
    }
    fieldset.append(...grupos[grupo].map(filaAjuste));
    return fieldset;
  }));
}

// Formato de un número con sus decimales (15,90)
const conDecimales = (a, v) => Number(v).toLocaleString("es-ES",
  { minimumFractionDigits: a.decimales || 0, maximumFractionDigits: a.decimales || 0 });

// Los ajustes de 0 a 1 sin decimales son un «Sí / No»: se enseñan como interruptor
const esSiNo = (a) => Number(a.minimo) === 0 && Number(a.maximo) === 1 && !a.decimales;

function casilla(a, id, valor, titulo) {
  const caja = document.createElement("label");
  caja.className = "admin-ajuste__casilla";
  const texto = document.createElement("span"); texto.textContent = titulo;
  const entrada = document.createElement("input");
  entrada.id = id;
  if (esSiNo(a)) {
    entrada.type = "checkbox";
    entrada.className = "admin-si-no";
    entrada.checked = Number(valor) === 1;
    caja.classList.add("admin-ajuste__casilla--si-no");
    entrada.setAttribute("aria-label", a.nombre + (titulo === "Sí" ? "" : " · " + titulo));
    // Con un solo interruptor sobra la palabra «Sí»; con dos se dice cuál es cuál
    caja.append(...(titulo === "Sí" ? [] : [texto]), entrada);
    return { caja, entrada, leer: () => (entrada.checked ? 1 : 0), poner: (v) => (entrada.checked = Number(v) === 1) };
  }
  entrada.type = "number";
  entrada.min = a.minimo; entrada.max = a.maximo;
  entrada.step = a.decimales ? 1 / 10 ** a.decimales : 1;
  entrada.value = Number(valor).toFixed(a.decimales || 0);
  caja.append(texto, entrada);
  return { caja, entrada, leer: () => Number(entrada.value), poner: (v) => (entrada.value = Number(v).toFixed(a.decimales || 0)) };
}

function filaAjuste(a) {
  const doble = a.valor_gratis !== null && a.valor_gratis !== undefined;
  const siNo = esSiNo(a);
  const fila = document.createElement("div");
  fila.className = "admin-ajuste";
  const texto = document.createElement("div");
  const etiqueta = document.createElement("p");
  etiqueta.className = "admin-ajuste__nombre";
  etiqueta.textContent = a.nombre;
  if (a.se_aplica === false) {
    const marca = document.createElement("span");
    marca.className = "admin-ajuste__pronto";
    marca.textContent = "Se aplicará con la suscripción";
    etiqueta.append(" ", marca);
  }
  texto.append(etiqueta);
  const explicacion = (a.explicacion || "") + (siNo ? "" : " (entre " + conDecimales(a, a.minimo) + " y " + conDecimales(a, a.maximo) + ")");
  if (explicacion.trim()) {
    const nota = document.createElement("p");
    nota.className = "grupo__nota";
    nota.textContent = explicacion.trim();
    texto.append(nota);
  }

  const gratis = doble ? casilla(a, "ajuste-" + a.clave + "-gratis", a.valor_gratis, "Gratis") : null;
  const general = casilla(a, "ajuste-" + a.clave, a.valor, doble ? "Con suscripción" : siNo ? "Sí" : "Para todos");
  const guardar = document.createElement("button");
  guardar.type = "button";
  guardar.className = "boton boton--pequeno";
  guardar.textContent = "Guardar";
  guardar.disabled = true;
  guardar.dataset.guardar = "";   // para saber si hay cambios sin guardar (abajo)
  const cambiado = () => general.leer() !== Number(a.valor) ||
    (doble && gratis.leer() !== Number(a.valor_gratis));
  [general, gratis].forEach((c) => c && ["input", "change"].forEach((ev) =>
    c.entrada.addEventListener(ev, () => (guardar.disabled = !cambiado()))));

  guardar.addEventListener("click", async () => {
    const valor = general.leer();
    const valorGratis = doble ? gratis.leer() : null;
    const fuera = (v) => !Number.isFinite(v) || v < a.minimo || v > a.maximo;
    if (fuera(valor) || (doble && fuera(valorGratis))) {
      return mostrarAviso(aviso, "«" + a.nombre + "» tiene que estar entre " +
        conDecimales(a, a.minimo) + " y " + conDecimales(a, a.maximo) + ".", "error");
    }
    guardar.disabled = true;
    const { error } = await bd.rpc("admin_guardar_ajuste", { p_clave: a.clave, p_valor: valor, p_valor_gratis: valorGratis });
    if (error) {
      guardar.disabled = false;
      return mostrarAviso(aviso, "No se ha guardado: " + error.message, "error");
    }
    const redondear = (v) => Math.round(v * 10 ** (a.decimales || 0)) / 10 ** (a.decimales || 0);
    a.valor = redondear(valor);
    general.poner(a.valor);
    if (doble) { a.valor_gratis = redondear(valorGratis); gratis.poner(a.valor_gratis); }
    const decir = (v) => (siNo ? (v === 1 ? "sí" : "no") : conDecimales(a, v));
    mostrarAviso(aviso, "Guardado: «" + a.nombre + "» ahora es " +
      (doble ? decir(a.valor_gratis) + " gratis y " + decir(a.valor) + " con suscripción." : decir(a.valor) + "."));
  });

  const controles = document.createElement("div");
  controles.className = "admin-ajuste__controles";
  if (gratis) controles.append(gratis.caja);
  controles.append(general.caja, guardar);
  fila.append(texto, controles);
  return fila;
}

empezar();

// ---------- 5. LISTADO DE CUENTAS ----------
let cuentas = [];

async function cargarCuentas() {
  const nota = document.getElementById("cuentas-nota");
  const { data, error } = await bd.rpc("admin_cuentas");
  if (error) {
    nota.textContent = "No se ha podido cargar el listado de cuentas." +
      (/admin_cuentas/.test(error.message || "") ? " Falta pegar el SQL 15 en Supabase." : "");
    return;
  }
  cuentas = data || [];
  const buscar = document.getElementById("cuentas-buscar");
  buscar.hidden = cuentas.length === 0;
  buscar.addEventListener("input", pintarCuentas);
  pintarCuentas();
}

function pintarCuentas() {
  const texto = document.getElementById("cuentas-buscar").value.trim().toLowerCase();
  const lista = texto
    ? cuentas.filter((c) => (c.email || "").toLowerCase().includes(texto) || (c.nombre || "").toLowerCase().includes(texto))
    : cuentas;
  const n = (x) => Number(x || 0).toLocaleString("es-ES");
  document.getElementById("cuentas-nota").textContent = cuentas.length
    ? (texto ? n(lista.length) + " de " + n(cuentas.length) + (cuentas.length === 1 ? " cuenta" : " cuentas") : (cuentas.length === 1 ? "1 cuenta" : n(cuentas.length) + " cuentas, de la más nueva a la más antigua"))
    : "Todavía no hay cuentas.";

  const fecha = (f) => f ? new Date(f).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "Nunca";
  const siNo = (b) => (b ? "Sí" : "–");
  const columnas = [
    ["Email", (c) => c.email + (c.es_admin ? "" : "")],
    ["Nombre", (c) => c.nombre || "–"],
    ["Alta", (c) => fecha(c.alta)],
    ["Último acceso", (c) => fecha(c.ultimo_acceso)],
    ["Email confirmado", (c) => (c.email_confirmado ? "Sí" : "No")],
    ["Mascotas", (c) => n(c.mascotas) + (c.en_busqueda ? " (" + n(c.en_busqueda) + " en búsqueda)" : "")],
    ["Sus contactos de confianza", (c) => n(c.contactos_confianza)],
    ["Es contacto de confianza de", (c) => n(c.es_contacto_de)],
    ["Comunidad", (c) => (c.comunidad ? "Sí · " + n(c.zonas) + (c.zonas == 1 ? " zona" : " zonas") : "–")],
    ["Avisos al móvil", (c) => siNo(c.avisos_movil)],
  ];

  const tabla = document.createElement("table");
  const cabeza = tabla.createTHead().insertRow();
  columnas.forEach(([t]) => { const th = document.createElement("th"); th.textContent = t; cabeza.append(th); });
  const cuerpo = tabla.createTBody();
  lista.forEach((c) => {
    const fila = cuerpo.insertRow();
    columnas.forEach(([, valor]) => { fila.insertCell().textContent = valor(c); });
  });
  document.getElementById("cuentas").replaceChildren(lista.length ? tabla : "");
}

// ---------- CÓDIGOS PARA FABRICAR ----------
// Crea códigos sin dueño y descarga un CSV (se abre con Excel o Numbers) con la dirección de cada QR.
const RUTA_QR = { placa: "p", tarjeta: "t", cartel: "c" };
document.getElementById("form-codigos").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.currentTarget, boton = f.querySelector("button");
  const avisoCodigos = document.getElementById("aviso-codigos");
  const tipo = f.tipo.value, cantidad = Number(f.cantidad.value), lote = f.lote.value.trim();
  boton.disabled = true;
  const { data, error } = await bd.rpc("admin_generar_codigos", { p_tipo: tipo, p_cantidad: cantidad, p_lote: lote });
  boton.disabled = false;
  if (error) return mostrarAviso(avisoCodigos, traducirError(error), "error");
  const filas = [["codigo", "producto", "lote", "direccion_qr"]].concat(
    data.map((c) => [c, tipo, lote, AP_CONFIG.web + "/" + RUTA_QR[tipo] + "/" + c]));
  const csv = filas.map((fila) => fila.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(";")).join("\r\n");
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  enlace.download = "codigos-" + tipo + "-" + new Date().toISOString().slice(0, 10) + ".csv";
  enlace.click();
  mostrarAviso(avisoCodigos, data.length + " códigos creados y descargados.");
});
