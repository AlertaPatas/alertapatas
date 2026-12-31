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
  { titulo: "Simulacros", tipo: "prueba_plan" },
  { titulo: "Simulacros completos (todas las mascotas cubiertas)", tipo: "simulacro_completo" },
  { titulo: "Tarjetas comprobadas", tipo: "tarjeta_comprobada" },
  { titulo: "Productos activados", tipo: "producto_activado" },
  { titulo: "Apuntadas a la lista del kit", tipo: "lista_espera" },
  { titulo: "Contactos de confianza que aceptan", tipo: "invitacion_aceptada" },
];

// ---------- 1. ¿PUEDE ENTRAR? ----------
async function empezar() {
  const cargando = document.getElementById("cargando"), sinPermiso = document.getElementById("sin-permiso"), otraCuenta = document.getElementById("cuenta-sin-permiso"), fallo = document.getElementById("error-panel");
  cargando.hidden = false; sinPermiso.hidden = otraCuenta.hidden = true; fallo.hidden = true;
  try {
    const { data, error: errorSesion } = await bd.auth.getSession();
    if (errorSesion) throw errorSesion;
    if (!data.session) { sinPermiso.hidden = false; return; }
    const { data: resumen, error } = await bd.rpc("admin_resumen_v2");
    if (error && /^(NO_ADMIN|SOLO_ADMIN)$/.test(error.message || "")) {
      otraCuenta.hidden = false; return;
    }
    if (error || !resumen) throw error || new Error("Respuesta incompleta");
    pintarResumen(resumen);
    document.getElementById("panel").hidden = false;
    cargarEnvios();
    cargarHistorico();
    cargarAjustes();
    cargarCuentas();
    cargarCajas();
    cargarLotes();
    cargarSolicitudes();
    cargarDenuncias();
  } catch { fallo.hidden = false; }
  finally { cargando.hidden = true; }
}
document.getElementById("reintentar-panel").addEventListener("click",empezar);
// Al cerrar la sesión, también desde otra pestaña, no quedan datos del panel a la vista
bd.auth.onAuthStateChange((evento) => { if (evento === "SIGNED_OUT") location.replace("/"); });

// ---------- 2. AHORA MISMO ----------
const NOMBRES_ESPECIE = { perro: "perros", gato: "gatos", otro: "otras" };

// Los números ruedan hasta su valor («number odometer») la primera vez que se ven. Al terminar queda el texto normal.
let vigiaCifras = null;
function dejarDeRodar() { vigiaCifras?.disconnect(); }
function rodarAlVerse(valores) {
  if (!("IntersectionObserver" in window) || sinMovimiento()) return;   // js/conexion.js
  vigiaCifras = new IntersectionObserver((vistas, vigia) => vistas.forEach(({ target, isIntersecting }) => {
    if (!isIntersecting) return;
    vigia.unobserve(target);
    rodarNumero(target);
  }), { threshold: 0.6 });
  valores.forEach((v) => { if (/[1-9]/.test(v.textContent)) vigiaCifras.observe(v); });
}
function rodarNumero(el) {
  const texto = el.textContent, leer = document.createElement("span"), ruedas = document.createElement("span");
  leer.className = "solo-lectores"; leer.textContent = texto;
  ruedas.className = "odometro"; ruedas.setAttribute("aria-hidden", "true");
  let orden = 0, ultima = null;
  ruedas.append(...[...texto].map((letra) => {
    const hueco = document.createElement("span");
    if (!/\d/.test(letra)) { hueco.textContent = letra; return hueco; }
    hueco.className = "odometro__cifra";
    const tira = document.createElement("span");
    tira.textContent = "01234567890123456789".slice(0, 11 + Number(letra)).split("").join("\n");
    hueco.append(tira);
    ultima = tira.animate([{ transform: "translateY(0)" }, { transform: `translateY(${-(10 + Number(letra)) * 1.2}em)` }],
      { duration: 800 + 120 * orden++, easing: "cubic-bezier(.2,.7,.1,1)", fill: "forwards" });
    return hueco;
  }));
  el.replaceChildren(leer, ruedas);
  const terminar = () => { if (ruedas.isConnected) el.textContent = texto; };
  ultima.finished.then(terminar, terminar);
}

function pintarResumen(r) {
  const n = (x) => (x == null ? "–" : Number(x).toLocaleString("es-ES"));
  const especies = Object.entries(r.por_especie || {})
    .sort((a, b) => b[1] - a[1])
    .map(([e, c]) => n(c) + " " + (NOMBRES_ESPECIE[e] || e)).join(" · ");
  const terminadas = (r.volvieron || 0) + (r.terminadas_otro || 0);
  const espera = Object.entries(r.lista_espera || {}).map(([s, c]) => n(c) + " " + s).join(" · ");

  const cifras = [
    ["Cuentas registradas", n(r.cuentas), n(r.cuentas_activas_30) + " han entrado en los últimos 30 días"],
    ["Cuentas provisionales", n(r.cuentas_provisionales), "Búsquedas sin cuenta registrada"],
    ["Mascotas", n(r.mascotas), especies || "Todavía ninguna"],
    ["En búsqueda ahora", n(r.en_busqueda), "Mascotas que se están buscando"],
    ["Han vuelto a casa", n(r.volvieron),
      terminadas ? "De " + n(terminadas) + " búsquedas respondidas" +
        (r.horas_mediana != null ? " · mitad en menos de " + n(r.horas_mediana) + " h" : "")
      : "Se cuenta desde hoy, al finalizar la búsqueda"],
    ["Contactos de confianza", n(r.confianza_aceptadas), n(r.confianza_pendientes) + " invitaciones sin aceptar"],
    ["Tarjetas creadas", n(r.con_tarjeta), "Cuentas con tarjeta de emergencia"],
    ["Comunidad AlertaPatas", n(r.miembros), n(r.miembros_sin_mascota) + " miembros sin mascota"],
    ["Zonas de la Comunidad", n(r.zonas), r.radio_medio != null ? "Radio medio " + n(r.radio_medio) + " km" : "Todavía ninguna"],
    ["Cómo se enteran", n(r.miembros_movil) + " / " + n(r.miembros_email),
      "Miembros por móvil / por email" + (r.alertas_dia_media != null ? " · eligen " + n(r.alertas_dia_media) + " alertas al día de media" : "")],
    ["Avisos al móvil activados", n(r.movil_activado), "Cuentas con avisos al móvil"],
    ["Lista del kit", n(Object.values(r.lista_espera || {}).reduce((a, b) => a + b, 0)), espera || "Nadie apuntado todavía"],
  ];
  dejarDeRodar();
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
  rodarAlVerse(caja.querySelectorAll(".admin-cifra__valor"));

  document.getElementById("contando-desde").textContent = r.contando_desde
    ? "El contador funciona desde el " + new Date(r.contando_desde).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }) +
      ". Lo anterior se ha recuperado de lo que seguía guardado."
    : "El contador empieza a contar con lo próximo que pase en la web. Lo anterior se ha recuperado de lo que seguía guardado.";
}

// Hasta dónde llega cada persona (SQL 98): sale del mismo listado de cuentas, sin las de prueba ni la tuya.
// Cada cuenta trae el último paso que cumple sin saltarse ninguno.
const PASOS_CAMINO = ["Sin confirmar el email", "Se ha registrado", "Ha añadido su mascota", "Ha invitado a un contacto",
  "Su contacto ha aceptado", "Tiene su tarjeta lista", "Ha hecho un simulacro", "Su simulacro salió bien"];
const enElCamino = () => {
  const dias = Number(document.getElementById("camino-dias").value), desde = Date.now() - dias * 86400000;
  return cuentas.filter((c) => c.paso != null && !c.de_prueba && (!dias || new Date(c.alta) >= desde));
};
function pintarCamino() {
  document.getElementById("camino").hidden = false;
  const todas = enElCamino(), dentro = todas.filter((c) => c.paso > 0), total = dentro.length;
  const personas = (n) => n + (n === 1 ? " persona" : " personas");
  const filas = PASOS_CAMINO.map((nombre, paso) => ({ nombre, paso, llegan: dentro.filter((c) => c.paso >= paso).length,
    paran: todas.filter((c) => c.paso === paso).length })).slice(1);
  const peor = filas.slice(0, -1).reduce((a, b) => (b.paran > a.paran ? b : a));
  document.getElementById("camino-nota").textContent = !total ? "Todavía no hay personas en este periodo."
    : (peor.paran ? "Donde más gente se queda: después de «" + peor.nombre + "». " : "Nadie se ha quedado a medias. ")
      + (total < 30 ? "Con menos de 30 personas, los porcentajes engañan: mira quiénes son y pregúntales." : "");
  document.getElementById("lista-camino").replaceChildren(...filas.map((f) => {
    const li = document.createElement("li"), fila = document.createElement("div"), nombre = document.createElement("strong"), cifra = document.createElement("span");
    const barra = document.createElement("div"), lleno = document.createElement("span");
    fila.className = "admin-camino__fila"; barra.className = "admin-camino__barra"; barra.setAttribute("aria-hidden", "true");
    nombre.textContent = f.nombre;
    cifra.textContent = personas(f.llegan) + (total ? " · " + Math.round(100 * f.llegan / total) + " %" : "");
    lleno.style.width = (total ? 100 * f.llegan / total : 0) + "%";
    fila.append(nombre, cifra); barra.append(lleno); li.append(fila, barra);
    if (f.paran && f.paso < 7) {
      const ver = document.createElement("button");
      ver.type = "button"; ver.className = "enlace";
      ver.textContent = (f.paran === 1 ? "1 persona se ha quedado aquí" : f.paran + " personas se han quedado aquí");
      if (f === peor) ver.classList.add("admin-camino__peor");
      ver.addEventListener("click", () => {
        document.getElementById("cuentas-buscar").value = "";
        document.getElementById("cuentas-filtro").value = "todas";
        document.getElementById("cuentas-paso").value = String(f.paso);
        pintarCuentas();
        document.getElementById("seccion-cuentas").scrollIntoView({ block: "start" });
      });
      li.append(ver);
    }
    return li;
  }));
  const sinConfirmar = todas.length - total, ayudan = cuentas.filter((c) => c.solo_ayuda && c.paso == null && !c.es_admin && !c.provisional && !c.de_prueba).length;
  const prueba = cuentas.filter((c) => c.de_prueba).length, aparte = [];
  if (sinConfirmar) aparte.push(personas(sinConfirmar) + " sin confirmar el email");
  if (ayudan) aparte.push(personas(ayudan) + " sin mascota que solo " + (ayudan === 1 ? "ayuda" : "ayudan") + " (contactos o Comunidad)");
  if (prueba) aparte.push(prueba + (prueba === 1 ? " cuenta de prueba" : " cuentas de prueba"));
  document.getElementById("camino-aparte").textContent = aparte.length ? "No cuentan aquí: " + aparte.join(" · ") + "." : "";
}
document.getElementById("camino-dias").addEventListener("change", pintarCamino);
document.getElementById("cuentas-paso").append(...PASOS_CAMINO.map((t, i) => new Option(t, i)));

// Cómo van los envíos de avisos (SQL 73): cuántos y por qué fallan, sin direcciones
const ESTADO_ENVIO = { aceptada: "Aceptados", pendiente: "En cola", en_proceso: "Enviándose", reintento: "Se reintentan", fallida: "No han salido", omitida: "Ya no hacían falta" };
const MOTIVO_ENVIO = { configuracion: "nuestra clave o dominio no funciona", temporal: "fallo temporal", timeout: "el servicio no contesta",
  sin_destino: "sin dirección", rechazo: "dirección rechazada", dispositivo_retirado: "ese móvil ya no las acepta", ya_no_vigente: "la alerta había cambiado" };
async function cargarEnvios() {
  let data;
  try { ({ data } = await bd.rpc("admin_estado_envios_v2")); } catch { return; }
  if (!Array.isArray(data)) return;
  document.getElementById("envios").hidden = false;
  const canal = (c) => c === "push" ? "Notificación" : "Email";
  const lista = document.getElementById("lista-envios");
  lista.replaceChildren(...(data.length ? data : [null]).map((f) => {
    const li = document.createElement("li");
    li.textContent = !f ? "No ha habido envíos." : canal(f.canal) + " · " + (ESTADO_ENVIO[f.estado] || f.estado) + (f.motivo && f.estado !== "aceptada" ? " (" + (MOTIVO_ENVIO[f.motivo] || f.motivo) + ")" : "") + ": " + Number(f.total).toLocaleString("es-ES");
    return li;
  }));
  try {   // lo que contestan los buzones (SQL 80)
    const { data: buzones } = await bd.rpc("admin_estado_correos_v2");
    const NOMBRE = { entregado: "Han llegado al buzón", rechazado: "El buzón los ha rechazado", no_deseado: "Alguien los ha marcado como no deseados" };
    if (Array.isArray(buzones)) lista.append(...buzones.filter((b) => NOMBRE[b.tipo]).map((b) => {
      const li = document.createElement("li"); li.textContent = NOMBRE[b.tipo] + ": " + Number(b.total).toLocaleString("es-ES"); return li;
    }));
  } catch { /* se queda sin ese dato */ }
  const rotos = [...new Set(data.filter((f) => f.motivo === "configuracion" && f.estado === "reintento").map((f) => f.canal))];
  const problema = document.getElementById("envios-problema");
  problema.hidden = !rotos.length;
  problema.textContent = rotos.length ? "Hay avisos sin salir por nuestra configuración: " + rotos.map((c) => c === "push" ? "notificaciones (claves VAPID)" : "emails (clave o dominio de Resend)").join(" y ") + ". Revísalo cuanto antes: se reintentan solos al arreglarlo." : "";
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
// «Prueba y kit» reúne los límites del plan básico; el resto vale para todo el mundo.
const formAjustes = document.getElementById("form-ajustes");
// Hay cambios sin guardar si algún botón «Guardar» está activo: entonces, antes de salir
// de la página, se pregunta. (vigilarCambios está en js/app.js, que se carga después de este archivo)
document.addEventListener("DOMContentLoaded", () => vigilarCambios(
  () => !!formAjustes.querySelector("[data-guardar]:not(:disabled)"),
  () => formAjustes.querySelectorAll("[data-guardar]:not(:disabled)").forEach((b) => b.click())));
// Orden de los grupos (de lo que más se toca a lo que menos) y una frase que explica cada uno
const ORDEN_GRUPOS = ["Prueba y kit", "Ficha completa", "Fichas de mascotas",
  "Placa y tarjeta", "Comunidad AlertaPatas"];
const INTRO_GRUPOS = {
  "Prueba y kit": "APAGADO: hoy todas las cuentas tienen todo. Son los límites del plan básico, para cuando termine la prueba y no haya kit. " +
    "Los marcados «Sin programar» se guardan, pero aún no harían nada aunque se encienda. " +
    "Nunca se limitan las emergencias, la búsqueda de mascotas perdidas, el aviso de que alguien ha encontrado a tu mascota ni el número de mascotas.",
  "Ficha completa": "Qué datos hacen falta para dar por completa la ficha de una mascota. Mientras falte alguno, «Plan» recomienda completarla, pero el plan cuenta como listo igualmente. " +
    "En la ficha sale arriba lo que falta. Nunca impide guardarla.",
  "Fichas de mascotas": "Límites de cada ficha.",
  "Placa y tarjeta": "Frenos contra abusos al escanear.",
  "Comunidad AlertaPatas": "Zonas y alertas de los miembros.",
};

async function cargarAjustes() {
  const [{ data, error }, derechos] = await Promise.all([bd.from("ajustes").select("*").order("orden"), bd.rpc("mis_derechos_v2")]);
  if (error) return mostrarAviso(aviso, "No se han podido cargar los ajustes: " + error.message, "error");
  if (derechos.data?.activo) INTRO_GRUPOS["Prueba y kit"] = INTRO_GRUPOS["Prueba y kit"].replace("APAGADO: hoy todas las cuentas tienen todo.", "EN MARCHA.");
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
    marca.textContent = "Sin programar";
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
  const general = casilla(a, "ajuste-" + a.clave, a.valor, doble ? "Completo" : siNo ? "Sí" : a.grupo === "Prueba y kit" ? (a.clave === "prueba_dias" ? "Días" : "Básico") : "Para todos");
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
      (doble ? decir(a.valor_gratis) + " gratis y " + decir(a.valor) + " completo." : decir(a.valor) + "."));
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
  const nota = document.getElementById("cuentas-nota"), recargar = document.getElementById("recargar-cuentas");
  recargar.hidden = true;
  nota.textContent = "Cargando cuentas…";
  try {
    const { data, error } = await bd.rpc("admin_cuentas_v3");
    if (error || !Array.isArray(data)) throw error || new Error("Respuesta incompleta");
    cuentas = data;
    document.getElementById("cuentas-buscar").hidden = !cuentas.length;
    document.getElementById("cuentas-filtro-label").hidden = document.getElementById("cuentas-paso-label").hidden = !cuentas.length;
    pintarCuentas();
    pintarCamino();
  } catch {
    nota.textContent = "No hemos podido cargar el listado de cuentas.";
    recargar.hidden = false;
  }
}
document.getElementById("recargar-cuentas").addEventListener("click",cargarCuentas);
document.getElementById("cuentas-buscar").addEventListener("input",pintarCuentas);
document.getElementById("cuentas-filtro").addEventListener("change",pintarCuentas);
document.getElementById("cuentas-paso").addEventListener("change",pintarCuentas);
// Marcar una cuenta como de prueba: no cambia nada en ella, solo deja de contar en «Hasta dónde llega cada persona»
async function marcarDePrueba(c, boton) {
  const estado = document.getElementById("estado-cuentas");
  boton.disabled = true;
  const { error } = await bd.rpc("admin_cuenta_de_prueba_v2", { p_usuario: c.id, p_prueba: !c.de_prueba }).then((r) => r, (error) => ({ error }));
  boton.disabled = false;
  if (error) { estado.textContent = "No hemos podido guardarlo. Vuelve a intentarlo."; return; }
  c.de_prueba = !c.de_prueba;
  estado.textContent = (c.nombre || c.email || "La cuenta") + (c.de_prueba ? " es una cuenta de prueba: ya no cuenta en los pasos." : " vuelve a contar en los pasos.");
  pintarCuentas();
  pintarCamino();
}

function pintarCuentas() {
  const texto = document.getElementById("cuentas-buscar").value.trim().toLowerCase();
  const filtro = document.getElementById("cuentas-filtro").value;
  const paso = document.getElementById("cuentas-paso").value;
  const lista = cuentas.filter(c => (filtro === "todas" || (filtro === "prueba" ? c.de_prueba : filtro === "provisionales" ? c.provisional : !c.provisional))
    && (paso === "" || (c.paso === Number(paso) && !c.de_prueba))
    && (!texto || (c.email || "").toLowerCase().includes(texto) || (c.nombre || "").toLowerCase().includes(texto)));
  const n = x => Number(x || 0).toLocaleString("es-ES");
  document.getElementById("cuentas-nota").textContent = cuentas.length
    ? n(lista.length) + " de " + n(cuentas.length) + " cuentas"
    : "Todavía no hay cuentas.";

  const fecha = (f) => f ? new Date(f).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "Nunca";
  const siNo = (b) => (b ? "Sí" : "–");
  const columnas = [
    ["Email", (c) => c.provisional ? "Cuenta provisional" : (c.email || "Sin email")],
    ["Nombre", (c) => c.nombre || "–"],
    ["Hasta dónde ha llegado", (c) => c.es_admin ? "Administración" : c.de_prueba ? "Cuenta de prueba" : c.paso != null ? PASOS_CAMINO[c.paso] : c.solo_ayuda ? "Solo ayuda" : "–"],
    ["¿Es de prueba?", (c) => {
      if (c.es_admin || c.provisional) return "–";
      const b = document.createElement("button");
      b.type = "button"; b.className = "enlace"; b.textContent = c.de_prueba ? "Quitar de prueba" : "Marcar de prueba";
      b.setAttribute("aria-label", b.textContent + ": " + (c.nombre || c.email || "cuenta"));
      b.addEventListener("click", () => marcarDePrueba(c, b));
      return b;
    }],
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
    columnas.forEach(([, valor]) => fila.insertCell().append(valor(c)));   // append escribe el texto tal cual, sin leerlo como HTML
  });
  document.getElementById("cuentas").replaceChildren(lista.length ? tabla : "");
}

// ---------- ALERTAS A LA COMUNIDAD POR APROBAR (SQL 70) ----------
const ACCIONES_SOLICITUD = [
  ["aprobar", "Aprobar y avisar", "La Comunidad de la zona recibirá la alerta."],
  ["rechazar", "No avisar", "La búsqueda sigue activa y en el mapa, pero la Comunidad no recibirá la alerta."],
  ["retirar", "Retirar difusión", "No se enviará la alerta y la búsqueda saldrá del mapa."],
];
let cargandoSolicitudes = false;
async function cargarSolicitudes() {
  if (cargandoSolicitudes) return;
  cargandoSolicitudes = true;
  const lista = document.getElementById("lista-solicitudes"), estado = document.getElementById("estado-solicitudes");
  estado.textContent = "Cargando alertas por aprobar…";
  try {
    const { data, error } = await bd.rpc("admin_solicitudes_comunidad_v2");
    if (error || !Array.isArray(data)) throw error || new Error("Respuesta incompleta");
    lista.replaceChildren(...data.map(filaSolicitud));
    document.getElementById("cuantas-solicitudes").textContent = data.length ? " (" + data.length + ")" : "";
    estado.textContent = data.length ? "" : "No hay alertas por aprobar.";
  } catch { estado.textContent = "No hemos podido cargar las alertas por aprobar. Pulsa Actualizar para reintentar."; }
  finally { cargandoSolicitudes = false; }
}
function filaSolicitud(s) {
  const fila = document.createElement("section"), titulo = document.createElement("h3"), nota = document.createElement("p"), ver = document.createElement("a");
  titulo.textContent = s.nombre;
  nota.textContent = [s.email, s.recientes + (s.recientes === 1 ? " búsqueda avisada" : " búsquedas avisadas") + " en 30 días", "Esperando " + desdeCuando(s.creada_en)].filter(Boolean).join(" · ");
  ver.href = "/p/" + encodeURIComponent(s.codigo) + "?desde=revision";
  ver.target = "_blank"; ver.rel = "noopener"; ver.textContent = "Revisar ficha";
  fila.append(titulo, nota, ver, ...ACCIONES_SOLICITUD.map(([accion, texto, efecto]) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = accion === "aprobar" ? "boton" : "boton boton--secundario"; b.textContent = texto;
    b.addEventListener("click", () => resolverSolicitud(s, accion, texto + ": " + s.nombre + "\n\n" + efecto, fila));
    return b;
  }));
  return fila;
}
async function resolverSolicitud(s, accion, pregunta, fila) {
  if (!confirm(pregunta)) return;
  const estado = document.getElementById("estado-solicitudes"), botones = [...fila.querySelectorAll("button")];
  botones.forEach((b) => (b.disabled = true));
  try {
    const { data, error } = await bd.rpc("admin_resolver_solicitud_comunidad_v2", { p_id: s.id, p_accion: accion });
    if (error) throw error;
    await plegarAlBorrar(fila);   // js/conexion.js
    await cargarSolicitudes();
    if (data !== true) estado.textContent = s.nombre + " ya no está pendiente: la búsqueda terminó o alguien la revisó antes.";
    if (accion === "retirar") cargarDenuncias();
  } catch (e) { estado.textContent = traducirError(e); botones.forEach((b) => (b.disabled = false)); }
}
document.getElementById("recargar-solicitudes").addEventListener("click", cargarSolicitudes);

// ---------- MODERACIÓN DE BÚSQUEDAS ----------
const MOTIVOS_DENUNCIA = {falsa:"Búsqueda falsa",contenido:"Contenido inapropiado",datos:"Datos personales expuestos",otra:"Otro motivo"};
let cargandoDenuncias = false;
async function cargarDenuncias() {
  if (cargandoDenuncias) return;
  cargandoDenuncias = true;
  const lista = document.getElementById("lista-denuncias"), estado = document.getElementById("estado-denuncias");
  estado.textContent = "Cargando denuncias…";
  try {
    const {data,error} = await bd.rpc("admin_denuncias_busqueda_v2");
    if (error || !Array.isArray(data)) throw error || new Error("Respuesta incompleta");
    lista.replaceChildren();
    for (const d of data) {
      const fila = document.createElement("section"), titulo = document.createElement("h3"), nota = document.createElement("p");
      titulo.textContent = d.nombre + (d.bloqueada ? " · Difusión retirada" : d.actual ? "" : " · Búsqueda anterior");
      nota.textContent = (d.perdida_desde ? "Búsqueda del " + fechaCorta(d.perdida_desde) + " · " : "") + d.pendientes + (d.pendientes === 1 ? " pendiente" : " pendientes") + (d.motivos.length ? " · " + [...new Set(d.motivos.map(m => MOTIVOS_DENUNCIA[m]))].join(", ") : "");
      fila.append(titulo,nota);
      if (!d.retirada) {   // retirada, por esta búsqueda o por otra: su enlace no abre
        const ver = document.createElement("a");
        ver.href = "/p/" + encodeURIComponent(d.codigo) + "?desde=revision";
        ver.target = "_blank"; ver.rel = "noopener"; ver.textContent = "Revisar ficha"; fila.append(ver);
      }
      // Cada acción es de su búsqueda (SQL 87): solo se retira la que está en marcha y solo se restaura la que se retiró
      const acciones = [...(d.bloqueada ? [["restaurar","Restaurar difusión"]] : d.actual && !d.retirada ? [["retirar","Retirar difusión"]] : []), ...(d.pendientes ? [["descartar","Descartar denuncias"]] : [])];
      for (const [accion,texto] of acciones) {
        const b = document.createElement("button");
        b.type="button"; b.className="boton boton--secundario"; b.textContent=texto;
        b.addEventListener("click", async () => {
          if (!confirm(texto + " de " + d.nombre + "?")) return;
          const botones = [...fila.querySelectorAll("button")];
          botones.forEach(c => c.disabled=true);
          try {
            const {data,error} = await bd.rpc("admin_moderar_busqueda_v2",{p_mascota:d.id,p_accion:accion,p_desde:d.perdida_desde});
            if (error) throw error;
            // Sale de la lista si no le quedan denuncias por ver ni sigue con la difusión retirada
            if (data === true && (accion === "restaurar" ? !d.pendientes : accion === "descartar" && !d.bloqueada)) await plegarAlBorrar(fila);   // js/conexion.js
            await cargarDenuncias();
            if (data !== true) estado.textContent = "No se ha cambiado nada: esa búsqueda ya no está como la veías. La lista está actualizada.";
          } catch(e) { estado.textContent = traducirError(e); }
          finally { botones.forEach(c => c.disabled=false); }
        });
        fila.append(b);
      }
      lista.append(fila);
    }
    estado.textContent = data.length ? "" : "No hay denuncias pendientes ni búsquedas retiradas.";
  } catch { estado.textContent = "No hemos podido cargar las denuncias. Pulsa Actualizar denuncias para reintentar."; }
  finally { cargandoDenuncias = false; }
}
document.getElementById("recargar-denuncias").addEventListener("click",cargarDenuncias);

// ---------- KITS: QR PARA FABRICAR ----------
// Crea códigos sin dueño y descarga un CSV (se abre con Excel o Numbers) con la dirección de cada QR.
const RUTA_QR = { placa: "p", tarjeta: "t", cartel: "c" };
const NOMBRES_LOTE = { placa: "Placa para mascota", tarjeta: "Tarjeta o llavero de emergencia", cartel: "Cartel de emergencia para casa" };
const FORMAS_LOTE = { tarjeta: "Tarjeta de emergencia", llavero: "Llavero de emergencia" };   // SQL 95; los lotes antiguos no lo dicen
const formCodigos = document.getElementById("form-codigos");
const avisoCodigos = document.getElementById("aviso-codigos");
let solicitudLote = null, siguienteLote = null, cargandoLotes = false;
const LLAVE_LOTE = "ap-pedido-fabricacion-v2";
function leerSolicitudLote() {
  if (solicitudLote) return solicitudLote;
  try { return JSON.parse(localStorage.getItem(LLAVE_LOTE) || "null"); } catch { return null; }
}
function guardarSolicitudLote(solicitud) {
  solicitudLote = solicitud;
  try {
    if (solicitud) localStorage.setItem(LLAVE_LOTE, JSON.stringify(solicitud));
    else localStorage.removeItem(LLAVE_LOTE);
    return true;
  } catch { return false; }
}
function csvCelda(v) {
  // Evitar que una hoja de cálculo interprete nombres de lote como fórmulas.
  const valor = String(v);
  return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(valor) ? "'" + valor : valor).replace(/"/g, '""') + '"';
}
function descargarLote(lote) {
  descargarCsv("codigos-" + (lote.forma || lote.tipo) + "-" + lote.id, [["codigo", "producto", "lote", "direccion_qr"]].concat(
    lote.codigos.map(c => [c,lote.forma || lote.tipo,lote.nombre,AP_CONFIG.web + "/" + RUTA_QR[lote.tipo] + "/" + c])));
}
function descargarCsv(nombre, filas) {
  const csv = filas.map(f => f.map(csvCelda).join(";")).join("\r\n");
  const enlace = document.createElement("a");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], {type:"text/csv;charset=utf-8"}));
  enlace.href = url;
  enlace.download = nombre + ".csv";
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const esTanda = (s) => s.p_kits !== undefined;   // kits completos: cuatro lotes en una sola lista
function descargarTanda(lotes) {
  const id = lotes[0].id.slice(0, 8);
  descargarCsv("codigos-kits-" + id, [["codigo", "producto", "lote", "direccion_qr"]].concat(
    ...lotes.map(l => l.codigos.map(c => [c,l.forma || l.tipo,l.nombre,AP_CONFIG.web + "/" + RUTA_QR[l.tipo] + "/" + c]))));
}
function resumenFabricar() {
  const n = Number(formCodigos.cantidad.value) || 0, kits = formCodigos.tipo.value === "kit";
  formCodigos.cantidad.max = kits ? 200 : 1000;
  document.getElementById("resumen-fabricar").textContent = kits && n ? "Son " + n + (n === 1 ? " placa, " : " placas, ") + n + (n === 1 ? " cartel, " : " carteles, ") + n + (n === 1 ? " tarjeta y " : " tarjetas y ") + n + (n === 1 ? " llavero." : " llaveros.") : "";
}
function restaurarSolicitudLote() {
  const pendiente = leerSolicitudLote();
  if (!pendiente) return;
  formCodigos.tipo.value = esTanda(pendiente) ? "kit" : pendiente.p_tipo;
  formCodigos.cantidad.value = esTanda(pendiente) ? pendiente.p_kits : pendiente.p_cantidad;
  formCodigos.lote.value = pendiente.p_nombre;
  resumenFabricar();
  document.getElementById("seccion-codigos").open = true;
  mostrarAviso(avisoCodigos, "Hay un pedido pendiente de confirmar. Pulsa Crear y descargar para recuperar sus códigos sin crear otro lote.");
}
async function cargarLotes(anteriores = false) {
  if (cargandoLotes || (anteriores && !siguienteLote)) return;
  cargandoLotes = true;
  const lista = document.getElementById("lista-lotes"), estado = document.getElementById("estado-lotes"), mas = document.getElementById("mas-lotes");
  mas.disabled = true;
  estado.textContent = "Cargando lotes…";
  try {
    const {data,error} = await bd.rpc("admin_listar_lotes_v2", anteriores ?
      {p_antes:siguienteLote.creado_en,p_id_antes:siguienteLote.id} : {});
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Respuesta incompleta");
    if (!anteriores) lista.replaceChildren();
    for (const l of data) {
      const fila = document.createElement("div"), titulo = document.createElement("p"), boton = document.createElement("button");
      titulo.textContent = (l.nombre ? l.nombre + " · " : "") + (FORMAS_LOTE[l.forma] || NOMBRES_LOTE[l.tipo]) + " · " + l.cantidad + " códigos · " + new Date(l.creado_en).toLocaleDateString("es-ES");
      boton.type = "button"; boton.className = "boton boton--secundario"; boton.textContent = "Descargar CSV";
      boton.addEventListener("click", async () => {
        boton.disabled = true;
        try {
          const {data,error} = await bd.rpc("admin_lote_codigos_v2",{p_id:l.id});
          if (error) throw error;
          descargarLote(data);
        } catch(e) { mostrarAviso(avisoCodigos,traducirError(e),"error"); }
        finally { boton.disabled = false; }
      });
      fila.append(titulo,boton); lista.append(fila);
    }
    siguienteLote = data.length === 50 ? data.at(-1) : null;
    mas.hidden = !siguienteLote;
    estado.textContent = lista.children.length ? "" : "Todavía no hay lotes registrados.";
  } catch(e) { estado.textContent = "No hemos podido cargar los lotes. Pulsa Actualizar lotes para reintentar."; }
  finally { cargandoLotes = false; mas.disabled = false; }
}
document.getElementById("recargar-lotes").addEventListener("click", () => cargarLotes());
document.getElementById("mas-lotes").addEventListener("click", () => cargarLotes(true));
["input", "change"].forEach(ev => formCodigos.addEventListener(ev, resumenFabricar));
resumenFabricar();
restaurarSolicitudLote();
formCodigos.addEventListener("submit", async e => {
  e.preventDefault();
  const f = e.currentTarget, boton = f.querySelector("button");
  if (boton.disabled) return;
  const lote = f.lote.value.trim(), cantidad = Number(f.cantidad.value);
  const pedido = f.tipo.value === "kit" ? {p_kits:cantidad,p_nombre:lote} : {p_tipo:f.tipo.value,p_cantidad:cantidad,p_nombre:lote};
  let solicitud = leerSolicitudLote();
  if (solicitud && ["p_kits", "p_tipo", "p_cantidad", "p_nombre"].some(x => solicitud[x] !== pedido[x])) {
    restaurarSolicitudLote();
    mostrarAviso(avisoCodigos, "Primero recupera el pedido pendiente. Después podrás generar uno nuevo.", "error");
    return;
  }
  if (!solicitud) {
    solicitud = {p_id:crypto.randomUUID(),...pedido};
    if (!guardarSolicitudLote(solicitud)) {
      guardarSolicitudLote(null);
      mostrarAviso(avisoCodigos,"No podemos conservar el identificador de tu pedido. Habilita el almacenamiento local y vuelve a intentarlo.","error");
      return;
    }
  }
  boton.disabled = true;
  try {
    const {data,error} = await bd.rpc(esTanda(solicitud) ? "admin_generar_tanda_v2" : "admin_generar_lote_v2",solicitud);
    if (error) throw error;
    const lotes = esTanda(solicitud) ? data : [data], total = Array.isArray(lotes) ? lotes.reduce((n, l) => n + (l?.codigos?.length || 0), 0) : 0;
    if (total !== cantidad * (esTanda(solicitud) ? 4 : 1) || (!esTanda(solicitud) && data.id !== solicitud.p_id)) throw new Error("Respuesta incompleta");
    if (esTanda(solicitud)) descargarTanda(lotes); else descargarLote(data);
    guardarSolicitudLote(null);
    mostrarAviso(avisoCodigos, total + " códigos listos. Puedes volver a descargarlos en «Lotes fabricados».");
    cargarLotes(); cargarCajas();
  } catch(e) {
    mostrarAviso(avisoCodigos, traducirError(e) + " Reintenta el mismo pedido para recuperar sus códigos sin duplicarlos.", "error");
  } finally { boton.disabled = false; }
});

// ---------- KITS: CAJAS, CLAVES Y PIEZAS (SQL 77) ----------
// La clave de una caja solo se ve al crearla. Todas las comprobaciones se hacen en la base de datos.
const avisoKits = document.getElementById("aviso-kits");
const ESTADOS_CAJA = { todas: "Todas", vendida: "Por enviar", entregada: "Enviadas", empezada: "A medias", completa: "Completas", preparada: "Sin vender", anulada: "Anuladas" };
const ESTADO_CAJA = { preparada: "Preparada, sin vender: su clave aún no vale", vendida: "Vendida, por enviar", entregada: "Enviada, sin estrenar", empezada: "Activada en parte", completa: "Activada del todo", anulada: "Anulada: su clave no vale" };
const ESTADO_PIEZA = { nueva: "Sin estrenar", activa: "Activa", sin_mascota: "De una cuenta, sin mascota ahora", desactivada: "Desactivada: su QR no abre nada" };
const TIPO_PIEZA = { placa: "Placa", tarjeta: "Tarjeta o llavero", cartel: "Cartel" };
let estadoCajas = "todas", ultimaCaja = null, clavesNuevas = [];
const HECHO_CAJA = { vender: "Vendida", entregar: "Enviada", no_enviada: "Marcada sin enviar", no_entregada: "Venta deshecha", anular: "Anulada", recuperar: "Recuperada", clave: "Clave nueva", pedido: "Pedido cambiado",
  retirar: "Devuelta", cuenta: "Kit pasado a otra cuenta", nota: "Nota", desactivar: "Pieza desactivada", reactivar: "Pieza reactivada", como_nueva: "Pieza dejada como nueva" };
const contenidoCaja = (c) => [[c.placas, "placa", "placas"], [c.carteles, "cartel", "carteles"], [c.tarjetas, "tarjeta o llavero", "tarjetas y llaveros"],
  [c.solo_tarjetas, "tarjeta", "tarjetas"], [c.solo_llaveros, "llavero", "llaveros"]]
  .filter(x => x[0]).map(x => x[0] + " " + (x[0] === 1 ? x[1] : x[2])).join(", ");
// Piezas con QR que no están activadas ni reservadas para una caja
function pintarStock(s) {
  const zona = document.getElementById("stock-kits");
  if (!s) return zona.textContent = "No hemos podido contar las piezas.";
  const kits = Math.max(0, Math.min(s.placa, s.cartel, Math.floor(s.tarjeta / 2), s.de_tarjeta ?? Infinity, s.de_llavero ?? Infinity));
  const faltan = contenidoCaja({ placas: Math.max(0, -s.placa), carteles: Math.max(0, -s.cartel), tarjetas: Math.max(0, -s.tarjeta) });
  zona.replaceChildren(nodo("strong", kits === 1 ? "Puedes montar 1 kit completo." : "Puedes montar " + kits + " kits completos."),
    " Piezas libres: " + (contenidoCaja({ placas: Math.max(0, s.placa), carteles: Math.max(0, s.cartel), tarjetas: Math.max(0, s.tarjeta) }) || "ninguna") + "."
    + (s.de_tarjeta || s.de_llavero ? " Sin estrenar: " + contenidoCaja({ solo_tarjetas: s.de_tarjeta, solo_llaveros: s.de_llavero }) + "." : "")
    + (faltan ? " Faltan por fabricar para las cajas que ya tienes: " + faltan + "." : ""));
}
const fechaCorta = (f) => new Date(f).toLocaleDateString("es-ES");
function nodo(etiqueta, texto, clase) { const e = document.createElement(etiqueta); if (texto) e.textContent = texto; if (clase) e.className = clase; return e; }
function botonKit(texto, accion, clase = "boton boton--pequeno boton--secundario") {
  const b = nodo("button", texto, clase); b.type = "button";
  b.addEventListener("click", async () => {
    if (b.disabled) return; b.disabled = true;
    try { await accion(); } catch (e) { mostrarAviso(avisoKits, traducirError(e), "error"); } finally { b.disabled = false; }
  });
  return b;
}
async function pedirKit(funcion, datos) { const { data, error } = await bd.rpc(funcion, datos); if (error) throw error; return data; }

async function cargarCajas(anteriores = false) {
  const lista = document.getElementById("lista-cajas"), estado = document.getElementById("estado-cajas"), mas = document.getElementById("mas-cajas");
  estado.textContent = "Cargando cajas…";
  try {
    const data = await pedirKit("admin_cajas_v2", { p_buscar: document.getElementById("form-buscar-cajas").buscar.value.trim(), p_estado: estadoCajas, p_antes: anteriores ? ultimaCaja : null });
    if (!Array.isArray(data?.cajas)) throw new Error("Respuesta incompleta");
    pintarStock(data.stock);
    const total = Object.values(data.cifras).reduce((a, b) => a + b, 0);
    document.getElementById("filtro-cajas").replaceChildren(...Object.entries(ESTADOS_CAJA).filter(([e]) => e === "todas" || e === "vendida" || e === estadoCajas || data.cifras[e]).map(([e, t]) => {
      const b = botonKit(t + " " + (e === "todas" ? total : data.cifras[e] || 0), () => { estadoCajas = e; return cargarCajas(); }, "boton boton--pequeno" + (e === estadoCajas ? "" : " boton--secundario"));
      b.setAttribute("aria-pressed", String(e === estadoCajas)); return b;
    }));
    if (!anteriores) lista.replaceChildren();
    lista.append(...data.cajas.map(pintarCaja));
    ultimaCaja = data.cajas.at(-1)?.numero ?? ultimaCaja;
    mas.hidden = data.cajas.length < 30;
    estado.textContent = lista.children.length ? "" : total ? "Ninguna caja coincide." : "Todavía no hay cajas.";
  } catch { estado.textContent = "No hemos podido cargar las cajas. Vuelve a buscar para reintentar."; }
}
function pintarCaja(c) {
  const caja = nodo("article", "", "admin-kit__caja"), botones = nodo("div", "", "botones"), mas = nodo("details"), otros = nodo("div", "", "botones");
  const accion = (nombre, hecho, pregunta) => async () => {
    if (pregunta && !confirm(pregunta)) return;
    await pedirKit("admin_caja_v2", { p_id: c.id, p_accion: nombre }); mostrarAviso(avisoKits, "Caja " + c.numero + ": " + hecho); await cargarCajas();
  };
  caja.append(nodo("h4", "Caja " + c.numero + (c.referencia ? " · " + c.referencia : "")), nodo("p", (c.es_kit ? "Kit completo: " : "Sin kit: ") + contenidoCaja(c)),
    nodo("p", ESTADO_CAJA[c.estado] + " · creada el " + fechaCorta(c.creada_en) + (c.entregada_en ? " · vendida el " + fechaCorta(c.entregada_en) : "") + (c.enviada_en ? " · enviada el " + fechaCorta(c.enviada_en) : ""), "grupo__nota"));
  if (c.es_kit && c.piezas.length) caja.append(nodo("p", "Kit en la cuenta: " + (c.cuenta || "ninguna, porque se eliminó")));
  if (c.piezas.length) {
    const ul = nodo("ul", "", "admin-kit__piezas");
    ul.append(...c.piezas.map(p => { const li = nodo("li"); li.append(botonKit(p.codigo, () => consultarPieza(p.codigo), "enlace"), " · " + TIPO_PIEZA[p.tipo] + " · " + (p.cuenta || "cuenta eliminada") + (p.activa ? "" : " · desactivada")); return li; }));
    caja.append(ul);
  }
  if (c.estado === "preparada") botones.append(botonKit("Vender", async () => {
    const texto = prompt("Número de pedido para la caja " + c.numero + " (sin datos personales)", c.referencia); if (texto === null) return;
    if (!texto.trim()) return mostrarAviso(avisoKits, "Escribe el número de pedido.", "error");
    await pedirKit("admin_caja_v2", { p_id: c.id, p_accion: "vender", p_texto: texto });
    mostrarAviso(avisoKits, "Caja " + c.numero + " vendida. Su clave ya vale."); await cargarCajas();
  }));
  if (c.estado !== "preparada" && c.estado !== "anulada" && !c.enviada_en) botones.append(botonKit("Marcar enviada", accion("entregar", "enviada.")));
  if (c.estado === "anulada") botones.append(botonKit("Recuperar", accion("recuperar", "recuperada.")));
  if (c.estado === "entregada") otros.append(botonKit("Marcar sin enviar", accion("no_enviada", "por enviar.")));
  if (c.estado === "vendida") otros.append(botonKit("Deshacer la venta", accion("no_entregada", "sin vender. Su clave deja de valer.", "La caja " + c.numero + " vuelve a «Sin vender» y su clave deja de valer. ¿Continuar?")));
  if (c.estado !== "preparada") otros.append(botonKit("Cambiar pedido", async () => {
    const texto = prompt("Pedido de la caja " + c.numero + " (sin datos personales)", c.referencia); if (texto === null) return;
    await pedirKit("admin_caja_v2", { p_id: c.id, p_accion: "pedido", p_texto: texto }); await cargarCajas();
  }));
  if (c.estado !== "anulada") otros.append(botonKit("Crear otra clave", async () => {
    if (!confirm("La clave actual de la caja " + c.numero + " dejará de valer. ¿Crear otra?")) return;
    ensenarClaves([{ ...c, clave: await pedirKit("admin_caja_v2", { p_id: c.id, p_accion: "clave" }) }]);
  }), botonKit("Anular", accion("anular", "anulada. Lo ya activado sigue funcionando.", "La clave de la caja " + c.numero + " dejará de valer. Las piezas ya activadas seguirán funcionando. ¿Anularla?")));
  if (c.piezas.some(p => p.activa)) otros.append(botonKit("Devuelta: desactivar todo", accion("retirar", "anulada y con todas sus piezas desactivadas.",
    "Se anula la caja " + c.numero + " y dejan de funcionar todas sus piezas, también las que lleve puestas una mascota. ¿Continuar?")));
  if (c.es_kit && c.piezas.length && c.estado !== "anulada") otros.append(botonKit("Pasar a otra cuenta", async () => {
    const email = prompt("Email de la cuenta que se queda el kit de la caja " + c.numero + ". Ya tiene que existir."); if (!email?.trim()) return;
    if (!confirm("El kit pasa " + (c.cuenta ? "de " + c.cuenta + " " : "") + "a " + email.trim() + ". Las piezas ya activadas se quedan en la cuenta donde están. ¿Continuar?")) return;
    await pedirKit("admin_caja_v2", { p_id: c.id, p_accion: "cuenta", p_texto: email.trim() });
    mostrarAviso(avisoKits, "El kit de la caja " + c.numero + " ya está en " + email.trim() + "."); await cargarCajas();
  }));
  otros.append(botonKit("Apuntar una nota", async () => {
    const texto = prompt("Nota para la caja " + c.numero + " (sin datos personales)"); if (!texto?.trim()) return;
    await pedirKit("admin_caja_v2", { p_id: c.id, p_accion: "nota", p_texto: texto.trim().slice(0, 300) });
    mostrarAviso(avisoKits, "Nota guardada en la caja " + c.numero + "."); await cargarCajas();
  }));
  mas.append(nodo("summary", "Más opciones"), otros);
  if (c.historial?.length) {
    const lista = nodo("ul", "", "admin-kit__piezas");
    lista.append(...c.historial.map(h => nodo("li", fechaCorta(h.cuando) + " · " + (HECHO_CAJA[h.hecho] || h.hecho) + (h.nota ? ": " + h.nota : ""))));
    mas.append(nodo("h5", "Historial"), lista);
  }
  caja.append(botones, mas);
  return caja;
}
function ensenarClaves(cajas) {
  clavesNuevas = cajas;
  document.getElementById("lista-claves").replaceChildren(...cajas.map(c => { const li = nodo("li", "Caja " + c.numero + ": "); li.append(nodo("strong", c.clave)); return li; }));
  const zona = document.getElementById("claves-nuevas"); zona.hidden = false; zona.scrollIntoView({ block: "center" });
}
const formCajas = document.getElementById("form-cajas");
// Solo se enseña lo que hace falta: cantidades si no es el kit normal; pedido si es una venta; cuántas si son para guardar.
function ajustarFormCajas(e) {
  const f = formCajas, producto = f.producto.value, preparar = f.preparar.checked, kit = producto !== "suelta";
  if (!e || e.target === f.producto) [["placas", 1], ["carteles", 1], ["tarjetas", 2]].forEach(([x, normal]) => {
    f[x].min = kit ? normal : 0; f[x].value = kit ? normal : x === "placas" ? 1 : 0;
  });
  document.getElementById("cantidades-caja").hidden = producto === "kit"; document.getElementById("resumen-caja").hidden = producto !== "kit";
  document.getElementById("campo-pedido").hidden = preparar; f.referencia.disabled = preparar;
  document.getElementById("campo-cuantas").hidden = !preparar; f.cuantas.disabled = !preparar;
  f.querySelector("button").textContent = preparar ? "Crear cajas y claves" : "Crear venta y clave";
}
formCajas.addEventListener("change", ajustarFormCajas);
ajustarFormCajas();
formCajas.addEventListener("submit", async e => {
  e.preventDefault();
  const f = formCajas, boton = f.querySelector("button"), n = (x) => Number(f[x].value), preparar = f.preparar.checked, pedido = f.referencia.value.trim();
  if (boton.disabled) return;
  if (!(n("placas") + n("carteles") + n("tarjetas"))) return mostrarAviso(avisoKits, "Pon al menos una pieza.", "error");
  if (!preparar && !pedido) return mostrarAviso(avisoKits, "Escribe el número de pedido.", "error");
  boton.disabled = true;
  try {
    const data = await pedirKit("admin_vender_v2", { p_kit: f.producto.value !== "suelta", p_placas: n("placas"), p_tarjetas: n("tarjetas"), p_carteles: n("carteles"), p_pedido: preparar ? "" : pedido, p_cuantas: preparar ? n("cuantas") : 1 });
    mostrarAviso(avisoKits, preparar ? (data.length === 1 ? "Caja preparada." : data.length + " cajas preparadas.") + " Cuando vendas una, pulsa «Vender» en ella."
      : "Venta creada: caja " + data[0].numero + ". Su clave ya vale. Cuando salga, pulsa «Marcar enviada».");
    f.reset(); ajustarFormCajas(); ensenarClaves(data); await cargarCajas();
  } catch (error) { mostrarAviso(avisoKits, traducirError(error) + " Mira en la lista si se ha creado antes de repetir.", "error"); }
  finally { boton.disabled = false; }
});
document.getElementById("form-buscar-cajas").addEventListener("submit", e => { e.preventDefault(); cargarCajas(); });
document.getElementById("mas-cajas").addEventListener("click", () => cargarCajas(true));
document.getElementById("claves-csv").addEventListener("click", () => descargarCsv("claves-cajas",
  [["caja", "contenido", "clave"], ...clavesNuevas.map(c => [c.numero, contenidoCaja(c), c.clave])]));
document.getElementById("claves-pdf").addEventListener("click", async () => {
  try {
    if (!window.jspdf) await new Promise((bien, mal) => { const s = document.createElement("script"); s.src = "/js/jspdf.umd.min.js"; s.onload = bien; s.onerror = mal; document.head.append(s); });
    pintarHojaClaves(new window.jspdf.jsPDF({ unit: "mm", format: "a4" })).save("claves-para-las-cajas.pdf");
  } catch { mostrarAviso(avisoKits, "No hemos podido crear el PDF. Descarga la lista en CSV.", "error"); }
});
// Diez tarjetitas por hoja, para recortar y meter una en cada caja.
function pintarHojaClaves(doc) {
  clavesNuevas.forEach((c, i) => {
    if (i && i % 10 === 0) doc.addPage();
    const x = 12 + (i % 2) * 93, y = 13.5 + Math.floor((i % 10) / 2) * 54;
    doc.setDrawColor(170); doc.setLineDashPattern([1.5, 1.5], 0); doc.rect(x, y, 93, 54); doc.setTextColor(20, 33, 61);
    doc.setFont("helvetica", "bold").setFontSize(10).text("AlertaPatas · Tu clave de activación", x + 6, y + 9);
    doc.setFont("courier", "bold").setFontSize(19).text(c.clave, x + 6, y + 20);
    doc.setFont("helvetica", "normal").setFontSize(9).text(["1. Escanea el QR de una pieza con tu móvil.", "2. Entra en tu cuenta o créala gratis.", "3. Escribe esta clave. Solo te la pediremos una vez.", "4. Escanea las demás piezas."], x + 6, y + 27, { lineHeightFactor: 1.35 });
    doc.setFontSize(7.5).setTextColor(91, 99, 117).text("Caja " + c.numero + ": " + contenidoCaja(c), x + 6, y + 49);
  });
  return doc;
}
async function consultarPieza(entrada) {
  const codigo = entrada.trim().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop().toUpperCase(), zona = document.getElementById("pieza");
  const p = await pedirKit("admin_pieza_v2", { p_codigo: codigo });
  zona.hidden = !p;
  if (!p) return mostrarAviso(avisoKits, "No hay ninguna pieza con ese código.", "error");
  const botones = nodo("div", "", "botones"), cambiar = (accion, pregunta) => async () => {
    if (!confirm(pregunta)) return;
    await pedirKit("admin_cambiar_pieza_v2", { p_codigo: p.codigo, p_accion: accion }); await Promise.all([consultarPieza(p.codigo), cargarCajas()]);
  };
  if (p.estado !== "desactivada") botones.append(botonKit("Desactivar", cambiar("desactivar", "El QR de " + p.codigo + " dejará de abrir nada. ¿Desactivarla?")));
  if (p.reactivable) botones.append(botonKit("Reactivar", cambiar("reactivar", "Volverá a funcionar con la misma cuenta. ¿Reactivarla?")));
  if (p.estado !== "nueva") botones.append(botonKit("Dejar como nueva", cambiar("como_nueva", "Se quita de la cuenta que la tenía y pedirá una clave otra vez. Úsalo solo si tienes la pieza en la mano. ¿Continuar?")));
  zona.replaceChildren(nodo("h4", ({ tarjeta: "Tarjeta", llavero: "Llavero" }[p.forma] || TIPO_PIEZA[p.tipo]) + " " + p.codigo), nodo("p", ESTADO_PIEZA[p.estado]),
    nodo("p", [p.cuenta, p.caja && "caja " + p.caja, p.lote && "lote " + p.lote, p.falta_casa && p.estado === "activa" && "falta que su cuenta elija casa", p.activado_en && p.cuenta && "activada el " + fechaCorta(p.activado_en)].filter(Boolean).join(" · "), "grupo__nota"), botones);
  zona.scrollIntoView({ block: "center" });
}
document.getElementById("form-pieza").addEventListener("submit", e => {
  e.preventDefault(); consultarPieza(document.getElementById("form-pieza").codigo.value).catch(error => mostrarAviso(avisoKits, traducirError(error), "error"));
});
