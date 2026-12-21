/*
  estoy-bien.js: si alguien ha usado tu tarjeta de emergencia en las últimas 72 horas y la alerta
  sigue abierta, «Tu plan» enseña arriba del todo un recuadro rojo con:
    · a quién hemos avisado ya y qué ha respondido (aviso en cadena, SQL 19)
    · el botón «Estoy bien», que cierra la alerta y avisa a quien la recibió
  Se revisa al entrar y cada minuto mientras la página está abierta.
*/
let alertaActiva = null;

function haceCuanto(fecha) {
  const min = Math.round((Date.now() - new Date(fecha)) / 60000);
  if (min < 1) return "ahora mismo";
  if (min < 60) return "hace " + min + " min";
  const h = Math.round(min / 60);
  return "hace " + h + (h === 1 ? " hora" : " horas");
}

async function cargarAlertaActiva() {
  if (!usuarioId) return;   // js/mi-cuenta.js
  const desde = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
  const { data, error } = await bd.from("avisos")
    .select("id, creado_en, cadena_agotada_en, avisos_cadena(nombre, paso, respuesta)")
    .eq("propietario_id", usuarioId).eq("tipo", "accidente").is("resuelto_en", null).gt("creado_en", desde)
    .order("creado_en", { ascending: false }).limit(1);
  if (error) return;   // si falla, no molestamos: la alerta llega igual por email
  alertaActiva = (data && data[0]) || null;
  pintarAlertaActiva();
}

function pintarAlertaActiva() {
  const caja = document.getElementById("alerta-activa");
  caja.hidden = !alertaActiva;
  if (!alertaActiva) return;
  document.getElementById("alerta-activa-cuando").textContent = "Alguien ha avisado de que te ha pasado algo, " + haceCuanto(alertaActiva.creado_en) + ".";
  const lista = document.getElementById("alerta-activa-cadena");
  lista.innerHTML = "";
  const pasos = (alertaActiva.avisos_cadena || []).sort((a, b) => a.paso - b.paso);
  if (!pasos.length) {
    const li = document.createElement("li");
    li.textContent = "No tienes contactos de confianza que hayan aceptado: la alerta solo te ha llegado a ti.";
    lista.append(li);
  }
  pasos.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = p.respuesta === "no_puedo" ? p.nombre + ": no puede"
      : alertaActiva.cadena_agotada_en ? p.nombre + ": avisado otra vez, sin respuesta"
      : p.nombre + ": avisado, sin respuesta todavía";
    lista.append(li);
  });
}

async function vigilarAlertaActiva() {
  await cargarAlertaActiva();
  setInterval(() => { if (!document.hidden) cargarAlertaActiva(); }, 60000);
}

document.getElementById("boton-estoy-bien").addEventListener("click", async (e) => {
  if (!alertaActiva) return;
  const boton = e.currentTarget;
  boton.disabled = true;
  const { error } = await bd.rpc("estoy_bien", { p_aviso: alertaActiva.id });
  boton.disabled = false;
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  alertaActiva = null;
  pintarAlertaActiva();
  mostrarAviso(aviso, "Nos alegra que estés bien. Hemos avisado a quien recibió la alerta.");
});
