/*
  conexion.js conecta la web con la base de datos de Supabase.

  Estas dos claves son PÚBLICAS: es normal que estén aquí.
  La seguridad la ponen las "políticas" de la base de datos
  (ver supabase/01-fase1-cuentas-y-mascotas.sql).
  NUNCA pongas aquí la clave "service_role" o "secret".
*/
const SUPABASE_URL = AP_CONFIG.url;
const SUPABASE_CLAVE_PUBLICA = AP_CONFIG.clave;

// ---------- Enlaces de los emails (activar cuenta, cambiar contraseña…) ----------
// Al pulsar el botón de un email, Supabase nos devuelve a la web con información
// detrás de la «#» de la dirección. La leemos ANTES de que Supabase la borre:
//  · Si el enlace ha caducado o ya se usó, llega «#error_code=…». En vez de dejar
//    a la persona en una página que no entiende, la llevamos a entrar.html con
//    un mensaje claro y la opción de pedir otro email.
//  · Si todo ha ido bien, llega «type=signup» (cuenta activada) o «type=recovery»
//    (cambiar contraseña). Lo guardamos en TIPO_DE_ENLACE para dar la bienvenida.
const datosDelEnlace = new URLSearchParams(location.hash.slice(1));
if (datosDelEnlace.get("error_code") || datosDelEnlace.get("error")) {
  location.replace("/entrar.html?enlace=" + encodeURIComponent(datosDelEnlace.get("error_code") || "error"));
}
const TIPO_DE_ENLACE = datosDelEnlace.get("type") || "";

// "bd" es el objeto que usamos en las demás páginas para hablar con Supabase
const bd = window.supabase.createClient(SUPABASE_URL, SUPABASE_CLAVE_PUBLICA);

// ---------- Fotos ----------
// Las fotos son privadas: cada enlace vale 5 minutos y solo se crea si en ese momento hay permiso.
// Devuelve { ruta: enlace }; las que ya no se pueden ver, no salen.
const FOTO_VALE_SEGUNDOS = 300;
async function enlacesDeFotos(rutas) {
  if (!rutas.length) return {};
  const { data, error } = await bd.storage.from("fotos-mascotas").createSignedUrls(rutas, FOTO_VALE_SEGUNDOS);
  if (error || !data) return {};
  return Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
}
// Si una foto se pide cuando su enlace ya ha caducado (página abierta mucho rato), se renueva una vez.
// Va en «capture» para llegar antes que quien la cambiaría por el emoji de su especie.
document.addEventListener("error", async (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.src.includes("/object/sign/fotos-mascotas/")) return;
  const caducada = img.src;
  if (img.dataset.renovada === caducada) return;
  e.stopImmediatePropagation();
  const ruta = decodeURIComponent(new URL(caducada).pathname.split("/fotos-mascotas/")[1]);
  let nueva;
  try { nueva = (await enlacesDeFotos([ruta]))[ruta]; } catch { /* sin conexión */ }
  if (img.src !== caducada) return;   // mientras tanto han puesto otra
  img.dataset.renovada = nueva || caducada;
  if (nueva) img.src = nueva; else img.dispatchEvent(new Event("error"));
}, true);

// Nombre (y teléfono, si eres su contacto) de personas relacionadas contigo: Map id => {nombre, telefono} (SQL 75)
async function personasRelacionadas(ids) {
  const unicos = [...new Set(ids.filter(Boolean))];
  if (!unicos.length) return new Map();
  const { data, error } = await bd.rpc("personas_relacionadas_v2", { p_ids: unicos });
  if (error) throw error;
  return new Map((data || []).map((p) => [p.id, p]));
}

// ---------- Efecto al eliminar («delete collapse») ----------
// Lo eliminado se desvanece y su hueco se cierra; lo de debajo sube. Al terminar, se quita de la página.
// Se llama DESPUÉS de que la base de datos confirme, y antes de volver a pintar la lista.
const sinMovimiento = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
// Con { quitar: false } solo se esconde: para recuadros fijos de la página, que pueden volver a salir.
async function plegarAlBorrar(el, { quitar = true } = {}) {
  if (!el?.isConnected) return;
  el.dataset.borrando = "";   // ya no cuenta, aunque se vea un momento más
  const terminar = () => {
    if (quitar) return el.remove();
    el.hidden = true;
    el.inert = false;
    el.style.overflow = el.style.minHeight = "";
    delete el.dataset.borrando;
  };
  if (!el.animate || !el.getClientRects().length || sinMovimiento()) return terminar();
  el.inert = true;
  const suyo = getComputedStyle(el), lista = getComputedStyle(el.parentElement), animaciones = [];
  const enRejilla = lista.display.includes("grid"), columnas = enRejilla ? lista.gridTemplateColumns.split(" ").length : 1;
  const opciones = { duration: 320, easing: "cubic-bezier(.3, 0, .1, 1)", fill: "forwards" };
  animaciones.push(el.animate([{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.94)" }], { ...opciones, duration: 200 }));
  if (columnas === 1) {
    el.style.overflow = "clip";
    el.style.minHeight = "0";
    animaciones.push(el.animate([
      { height: el.offsetHeight + "px", marginTop: suyo.marginTop, marginBottom: suyo.marginBottom, paddingTop: suyo.paddingTop, paddingBottom: suyo.paddingBottom, borderTopWidth: suyo.borderTopWidth, borderBottomWidth: suyo.borderBottomWidth },
      { height: 0, marginTop: 0, marginBottom: 0, paddingTop: 0, paddingBottom: 0, borderTopWidth: 0, borderBottomWidth: 0 },
    ], opciones));
    // La separación entre elementos (gap) también se cierra: la recoge el vecino
    const hueco = enRejilla || lista.display.includes("flex") ? parseFloat(lista.rowGap) || 0 : 0;
    const vecino = el.nextElementSibling || el.previousElementSibling, lado = el.nextElementSibling ? "marginTop" : "marginBottom";
    if (hueco && vecino) {
      const margen = parseFloat(getComputedStyle(vecino)[lado]) || 0;
      animaciones.push(vecino.animate([{ [lado]: margen + "px" }, { [lado]: margen - hueco + "px" }], opciones));
    }
  }
  // Con la página en segundo plano las animaciones se paran: no se espera más de la cuenta
  await Promise.race([Promise.allSettled(animaciones.map((a) => a.finished)), new Promise((listo) => setTimeout(listo, 600))]);
  terminar();
  animaciones.forEach((a) => a.cancel());
}

// ---------- La marca ✓ que se dibuja sola («checkmark draw») ----------
// Solo para lo importante: un paso del plan, un producto activado, una invitación aceptada o una mascota en casa.
const TRAZO_MARCA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path pathLength="1" d="M5.5 12.8l4.3 4.2L18.5 7.8"/></svg>';
// Cambia el icono grande de una página por la marca
function celebrar(icono) {
  if (!icono) return;
  icono.className = "marca-grande marca-dibuja";
  icono.innerHTML = TRAZO_MARCA;
}

// Muestra un mensaje (verde si va bien, rojo si hay error) en una caja de la página
function mostrarAviso(caja, texto, tipo = "ok", { marca = false, accion = null } = {}) {
  const flotantes = caja.closest(".aviso-flotante");
  if (flotantes) return apilarAviso(flotantes, texto, tipo, marca, accion);   // accion: { texto, hacer }, p. ej. «Deshacer»
  caja.textContent = texto;
  caja.className = "aviso aviso--" + tipo;
  caja.hidden = false;
}

// ---------- Mensajes de Mi cuenta: flotan abajo, uno encima de otro («toast stack») ----------
// El nuevo entra por abajo y empuja a los demás; todos se leen enteros, tres como máximo.
// Los verdes se cierran a los 6 segundos o al seguir usando la página (así no tapan un botón).
// Los rojos se quedan hasta que se tocan, o hasta que la misma acción sale bien.
const MAX_AVISOS = 3;
let ultimoToque = "";
document.addEventListener("click", (e) => {
  const donde = e.target.closest?.("form, button, a, input, select, summary");
  if (donde) ultimoToque = donde.id || donde.textContent.trim();
}, true);
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest?.(".aviso-flotante .aviso")) cerrarAvisosBuenos();
});
const avisosFlotantes = (zona = document) => [...zona.querySelectorAll(".aviso-flotante .aviso:not([hidden]):not([data-cerrando])")];
function cerrarAvisosBuenos() { avisosFlotantes().filter((a) => !a.classList.contains("aviso--error")).forEach(cerrarAviso); }

// Hace un cambio en la pila y desliza cada mensaje de donde estaba a su sitio nuevo
function moverAvisos(zona, cambio) {
  const antes = [...zona.children].map((a) => [a, a.getBoundingClientRect().top]);
  cambio();
  if (sinMovimiento()) return;
  antes.forEach(([a, top]) => {
    const dy = a.isConnected && !a.hidden ? top - a.getBoundingClientRect().top : 0;
    if (dy) a.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(.2,.8,.2,1)" });
  });
}
function apilarAviso(zona, texto, tipo, marca, accion) {
  const abiertos = avisosFlotantes(), error = tipo === "error";
  // El mismo mensaje no se repite, y si lo que falló sale bien al reintentarlo, su error ya no pinta nada
  const sobran = abiertos.filter((a) => a.dataset.texto === texto || (!error && ultimoToque && a.classList.contains("aviso--error") && a.dataset.origen === ultimoToque));
  const quedan = abiertos.filter((a) => !sobran.includes(a));
  while (quedan.length >= MAX_AVISOS) {   // si no caben, sale antes el verde más antiguo
    const i = Math.max(0, quedan.findIndex((a) => !a.classList.contains("aviso--error")));
    sobran.push(...quedan.splice(i, 1));
  }
  const a = document.createElement("div"), mensaje = document.createElement("span");
  a.className = "aviso aviso--" + tipo;
  a.dataset.texto = texto;
  a.dataset.origen = ultimoToque;
  mensaje.textContent = texto;
  if (marca) {
    const dibujo = document.createElement("span");
    dibujo.className = "marca-aviso marca-dibuja";
    dibujo.innerHTML = TRAZO_MARCA;
    a.append(dibujo);
  }
  a.append(mensaje);
  if (accion) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "aviso__accion";
    boton.textContent = accion.texto;
    boton.addEventListener("click", accion.hacer);
    a.append(boton);
  }
  if (error) {
    const cerrar = document.createElement("button");
    cerrar.type = "button";
    cerrar.className = "aviso__cerrar";
    cerrar.textContent = "×";
    cerrar.setAttribute("aria-label", "Cerrar mensaje");
    a.append(cerrar);
  } else {
    a.title = "Toca para cerrar";
    setTimeout(() => cerrarAviso(a), 6000);
  }
  a.addEventListener("click", () => cerrarAviso(a));
  moverAvisos(zona, () => { sobran.forEach((x) => x.remove()); zona.append(a); });
}
async function cerrarAviso(a) {
  if (!a.isConnected || "cerrando" in a.dataset) return;
  a.dataset.cerrando = "";
  if (!sinMovimiento()) await Promise.race([
    a.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.94)" }], { duration: 160, fill: "forwards" }).finished.catch(() => {}),
    new Promise((listo) => setTimeout(listo, 300))]);
  if (a.isConnected) moverAvisos(a.parentElement, () => a.remove());
}

// Marcar un punto en un mapa: con toda España a la vista, un toque puede caer a muchos kilómetros.
// Si aún no se ven las calles, acerca el mapa a ese sitio y devuelve false: hay que volver a tocar.
const ZOOM_CALLES = 14;
const ACERCANDO_MAPA = "Hemos acercado el mapa. Toca otra vez el sitio, hasta ver las calles.";
function puntoPreciso(mapa, sitio) {
  const zoom = mapa.getZoom();
  if (zoom >= ZOOM_CALLES) return true;
  mapa.setView(sitio, Math.min(zoom + 5, 16));
  return false;
}

// Traduce al español los errores más habituales de Supabase
// Si la cuenta ha llegado a su límite, la alerta a la Comunidad espera revisión (SQL 70).
// Devuelve un Map id de mascota => "pendiente" | "aprobada" | "rechazada", solo de la búsqueda actual.
async function solicitudesComunidad(mascotas) {
  const enBusqueda = mascotas.filter((m) => m.modo_perdida && m.avisar_comunidad);
  if (!enBusqueda.length) return new Map();
  const { data } = await bd.from("solicitudes_comunidad_v2").select("mascota_id, perdida_desde, estado")
    .in("mascota_id", enBusqueda.map((m) => m.id));
  return new Map((data || []).filter((s) => enBusqueda.some((m) => m.id === s.mascota_id
    && Date.parse(m.perdida_desde) === Date.parse(s.perdida_desde))).map((s) => [s.mascota_id, s.estado]));
}
const COMUNIDAD_PENDIENTE = "La alerta a la Comunidad está pendiente de que la revisemos.";

function traducirError(error) {
  const m = (error && error.message) || "";
  if (m.includes("Invalid login credentials")) return "El email y la contraseña no coinciden. Revísalos y vuelve a probar.";
  if (m.includes("Email not confirmed")) return "Aún no has activado tu cuenta. Busca el email de AlertaPatas (mira también en spam) o pide otro abajo.";
  if (m.includes("already registered")) return "Ya existe una cuenta con ese email. Prueba a entrar.";
  if (m.includes("Password should be")) return "La contraseña debe tener al menos 8 caracteres.";
  if (m.includes("rate limit")) return "Has hecho varios intentos seguidos. Espera unos minutos y vuelve a probar.";
  if (m.includes("BAJA_FOTOS_PENDIENTE")) return "No hemos podido completar la baja sin poner en riesgo tus fotos. Tu cuenta y sus fotos se conservan. Escríbenos a hola@alertapatas.es para completar la eliminación.";
  if (m.includes("FOTO_NO_DISPONIBLE")) return "Una de las imágenes ya no está disponible. Quita esa imagen de la ficha o vuelve a subirla.";
  if (m.includes("DEMASIADAS_FOTOS")) return "Ya tiene el máximo de fotos. Quita alguna para añadir otra.";
  if (m.includes("DIFUSION_RETIRADA")) return "La difusión pública de esta búsqueda está retirada. Puedes continuar la búsqueda privada y escribirnos a hola@alertapatas.es.";
  if (m.includes("MAPA_NO_DISPONIBLE")) return "Esta búsqueda no está publicada en el mapa.";
  if (m.includes("DENUNCIA_CONFIRMA_EMAIL")) return "Confirma tu email para registrar una denuncia.";
  if (m.includes("DENUNCIA_MOTIVO")) return "Selecciona un motivo.";
  if (m.includes("DENUNCIA_NO_DISPONIBLE")) return "Esta búsqueda ya no está disponible.";
  if (m.includes("DENUNCIA_PROPIA")) return "Puedes gestionar tu propia búsqueda desde tu cuenta.";
  if (m.includes("DENUNCIA_LIMITE")) return "Has registrado varias denuncias hoy. Escríbenos a hola@alertapatas.es si necesitas ayuda.";
  if (m.includes("DIFUSION_CONFIRMA_EMAIL")) return "Confirma tu email para volver a avisar a la Comunidad. Puedes continuar la búsqueda sin avisar a la Comunidad.";
  if (m.includes("DIFUSION_LIMITE_DIARIO")) return "Ya se han solicitado tres difusiones en las últimas 24 horas. Puedes continuar la búsqueda sin avisar a la Comunidad o volver a intentarlo más tarde.";
  if (m.includes("LOTE_DATOS_DISTINTOS")) return "Este pedido ya se registró con otros datos. Revisa los lotes antes de generar otro.";
  if (m.includes("MAXIMO_ZONAS")) return "Ya tienes el máximo de zonas.";
  if (m.includes("CONTACTO_DEBE_ACEPTAR")) return "Este contacto todavía no ha aceptado cuidar de esa mascota. Pídeselo desde su tarjeta, en «Plan».";
  if (m.includes("CONTACTO_NO_ADMITE_SOLICITUDES")) return "Este contacto no quiere más solicitudes para esa mascota. Elige a otra persona.";
  if (m.includes("DEMASIADAS_SOLICITUDES")) return "Ya se lo has pedido hace poco. Espera unos días o elige a otra persona.";
  if (m.includes("SOLICITUD_YA_NO_VALE")) return "Esta solicitud ya no está vigente.";
  if (m.includes("INVITACION_EMAIL_DISTINTO")) return "Esta invitación corresponde a otro correo. Entra con ese correo o pide una nueva invitación.";
  if (m.includes("EMAIL_NO_CONFIRMADO")) return "Confirma primero tu correo para unir la invitación a tu cuenta.";
  if (m.includes("INVITACION_NO_VALIDA")) return "Esta invitación no existe, ha caducado o ya se ha usado.";
  if (m.includes("CONTACTO_CON_CUENTA")) return "Ahora tienes cuenta: puedes dejar de ser su contacto desde ella, en «Mascotas».";
  if (m.includes("INVITACION_PROPIA")) return "Esa invitación es para otra persona, no para ti.";
  if (m.includes("YA_ERES_DE_CONFIANZA")) return "Ya eres contacto de confianza de quien te ha invitado.";
  if (m.includes("DEMASIADOS_OBJETOS")) return "Ya se han registrado varios objetos en la última hora. Inténtalo más tarde.";
  if (m.includes("CONTACTO_SOLICITUD_CONFLICTO")) return "Este contacto puede haberse guardado con otros datos. Revisa tu lista antes de añadirlo de nuevo.";
  if (m.includes("CONTACTO_MASCOTA_NO_AUTORIZADA")) return "Ha cambiado el acceso a una mascota. Recarga y revisa tu selección.";
  if (m.includes("CONTACTO_EMAIL_VINCULADO")) return "El correo pertenece a la cuenta de este contacto. No puedes cambiarlo desde aquí.";
  if (m.includes("CONTACTO_EMAIL_REQUIERE_INVITACION")) return "Vuelve a invitar al contacto antes de cambiar su email.";
  if (m.includes("FECHA_NACIMIENTO_NO_VALIDA")) return "La fecha de nacimiento no puede ser futura.";
  if (m.includes("NOMBRE_MASCOTA_NO_VALIDO")) return "Escribe el nombre de tu mascota.";
  if (m.includes("NO_ES_TU_MASCOTA")) return "Ya no tienes permiso para realizar este cambio.";
  if (m.includes("CONTACTO_DATOS_NO_VALIDOS")) return "Revisa los datos del contacto.";
  if (m.includes("CONTACTO_NO_CONFIRMADO")) return "No hemos podido confirmar el contacto. Reintenta sin cambiar los datos o revisa tu lista.";
  if (m.includes("CONTACTO_OBJETO_NECESARIO")) return "Indica tu teléfono o tu correo para que puedan contactar contigo.";
  if (m.includes("CASA_SIN_NOMBRE")) return "Escribe un nombre para cada casa.";
  if (m.includes("CASA_REPETIDA")) return "Ya tienes una casa con ese nombre. Elige otro.";
  if (m.includes("CASA_SIN_MASCOTAS")) return "Elige al menos una mascota.";
  if (m.includes("DEMASIADAS_CASAS")) return "Ya tienes el máximo de 5 casas.";
  if (m.includes("CASA_CON_CARTEL")) return "Esta casa tiene un cartel físico vinculado. En Kit, en su cartel, pásalo a otra casa o elimínalo antes.";
  if (m.includes("ELIGE_CASA")) return "Elige en qué casa vas a poner este cartel.";
  if (m.includes("CASA_NO_VALIDA")) return "Esa casa ya no existe. Recarga la página.";
  if (m.includes("RECOGIDA_CAMBIADA")) return "Otra persona acaba de cambiarlo. Copia tu texto, cierra la ficha y vuelve a abrirla.";
  if (m.includes("RECOGIDA_LARGA")) return "Es demasiado largo. Puede tener hasta 500 letras.";
  if (m.includes("CARTA_CAMBIADA")) return "Esta carta ha cambiado desde que la abriste. Copia tu texto, cierra y vuelve a abrirla.";
  if (m.includes("CARTA_LARGA")) return "La carta es demasiado larga. Puede tener hasta 6.000 letras.";
  if (m.includes("CARTA_NO_DISPONIBLE")) return "Ya no tienes permiso para cambiar esta carta.";
  if (m.includes("FALTA_CLAVE")) return "Escribe la clave de activación que viene en la caja.";
  if (m.includes("CUENTA_NO_ENCONTRADA")) return "No hay ninguna cuenta confirmada con ese email.";
  if (m.includes("YA_ES_SU_KIT")) return "El kit ya está en esa cuenta.";
  if (m.includes("CAJA_ANULADA")) return "Esa caja está anulada. Recupérala antes.";
  if (m.includes("CAJA_EN_USO")) return "Esa caja ya tiene piezas activadas.";
  if (m.includes("NO_REACTIVABLE")) return "Esa pieza no se puede reactivar: ya no tiene cuenta o mascota, o su hueco en la caja lo ocupa otra.";
  if (m.includes("PRODUCTO_REVOCADO")) return "Este producto se ha retirado y no puede volver a vincularse.";
  if (m.includes("SOLICITUD_YA_REGISTRADA")) return "Esta solicitud ya fue registrada con otros datos. No se ha creado otro aviso.";
  if (m.includes("AVISO_SIN_DATOS")) return "Añade un mensaje, tu teléfono o comparte tu ubicación.";
  if (m.includes("UBICACION_NO_VALIDA")) return "No hemos podido comprobar la ubicación. Revisa los datos.";
  if (m.includes("TELEFONO_SOLO_TITULAR")) return "Solo la persona titular puede elegir si muestra su teléfono en la placa.";
  if (m.includes("TELEFONO_NO_VALIDO")) return "Revisa el teléfono antes de continuar.";
  if (m.includes("OBJETO_YA_REGISTRADO")) return "El aviso original ya está registrado. Los cambios posteriores no se han guardado y no se ha creado otro aviso.";
  if (m.includes("OBJETO_NO_VALIDO")) return "Selecciona el tipo de objeto encontrado.";
  if (m.includes("LIMITE_APORTACIONES")) return "Ya se han registrado muchos datos para esta emergencia. No hemos podido añadir los tuyos. Si es urgente, llama al 112.";
  if (m.includes("DEMASIADOS_AVISOS")) return "Ya se han enviado muchas alertas en la última hora. Si es urgente, llama al 112.";
  if (m.includes("YA_ES_TU_MASCOTA")) return "Esta mascota ya está en tu cuenta.";
  if (m.includes("ERES_EL_UNICO_PROPIETARIO")) return "Solo está en tu cuenta. Si quieres eliminarla, usa «Eliminar ficha».";
  if (m.includes("HAY_QUE_ENTRAR")) return "Entra en tu cuenta para aceptar.";
  if (m.includes("DEMASIADOS_EMAILS")) return "Ya te hemos enviado varios emails. Mira en tu bandeja y en spam, o inténtalo dentro de una hora.";
  if (m.includes("EMAIL_NO_VALIDO")) return "Revisa el email: parece que le falta algo.";
  if (m.includes("COBERTURA_CAMBIADA")) return "La ayuda disponible ha cambiado. Revisa las mascotas y vuelve a confirmar.";
  if (m.includes("ACTUALIZA_PAGINA")) return "Recarga la página para usar la nueva versión.";
  if (m.includes("ALERTA_NO_VALIDA")) return "Esta alerta no existe o el enlace está incompleto.";
  if (m.includes("ALERTA_CADUCADA")) return "Esta alerta tiene más de 3 días y ya no se puede responder.";
  if (m.includes("ALERTA_RESUELTA")) return "Esta alerta ya está resuelta. ¡Gracias!";
  if (m.includes("YA_HAS_RESPONDIDO")) return "Ya habías respondido a esta alerta.";
  if (m.includes("PLACA_NO_VALIDA") || m.includes("TARJETA_NO_VALIDA") || m.includes("CARTEL_NO_VALIDO") || m.includes("CODIGO_NO_VALIDO")) return "Este código no existe o ya no está activo.";
  if (m.includes("YA_ACTIVADO")) return "Este producto ya está activado. Si es tuyo, lo verás en tu cuenta.";
  if (m.includes("PRUEBA_YA_ABIERTA")) return "Ya tienes una alerta o un simulacro en marcha. Finalízalo antes de empezar otra.";
  if (m.includes("PRUEBA_RECIENTE")) return "Ya has hecho un simulacro esta semana. Podrás repetirlo dentro de unos días, para no saturar a tus contactos.";
  if (m.includes("PRUEBA_SIN_REPETICIONES")) return "Ya has repetido el simulacro dos veces esta semana. Podrás hacer otro dentro de unos días, para no saturar a tus contactos.";
  if (m.includes("PRUEBA_SIN_CONTACTOS")) return "Para hacer un simulacro necesitas un contacto de confianza que haya aceptado y tenga alguna mascota asignada.";
  if (/CUENTA_PROVISIONAL(?!_)/.test(m)) return "Confirma tu email (te lo hemos enviado) para poder hacerlo.";
  if (m.includes("CUENTA_PROVISIONAL_UNA_MASCOTA")) return "Confirma tu email (te lo hemos enviado) para poder añadir más mascotas.";
  if (m.includes("Anonymous sign-ins are disabled")) return "Ahora mismo no se puede empezar sin cuenta. Crea tu cuenta gratis y empieza la búsqueda desde allí.";
  if (m.includes("ELIGE_MASCOTA")) return "Elige qué mascota va a llevar esta placa.";
  if (m.includes("JWT expired"))
    return "Tu sesión se ha cerrado. Vuelve a entrar y prueba otra vez (lo que ya tenías guardado sigue ahí).";
  if (/failed to fetch|load failed|networkerror|network request failed|network error|fetch failed/i.test(m)) return "No hay conexión. Revisa tu internet y vuelve a probar.";
  if (/permission denied|row-level security/i.test(m)) return "No tienes permiso para realizar este cambio. Recarga la página y comprueba tu acceso.";
  return "No hemos podido completar la acción. Inténtalo de nuevo.";
}

// ¿Sigue abierta la sesión? El móvil a veces la pierde tras pasar un rato en segundo
// plano (la "llave" de entrada caduca cada hora). Si ha caducado, intentamos renovarla.
// Devuelve la sesión, o null si de verdad hay que volver a entrar.
async function sesionActiva(usuarioEsperado = null) {
  const valida = s => s && (!usuarioEsperado || s.user?.id === usuarioEsperado);
  try {
    const { data, error } = await bd.auth.getSession();
    if (error) return null;
    const sesion = data?.session;
    if (sesion && !valida(sesion)) return null;
    if (valida(sesion) && sesion.expires_at * 1000 > Date.now() + 60000) return sesion;
    const { data: renovada, error: fallo } = await bd.auth.refreshSession();
    return !fallo && valida(renovada?.session) ? renovada.session : null;
  } catch { return null; }
}

// Página a la que volver después de entrar (por ejemplo, una invitación).
// Solo se aceptan páginas de esta misma web, por seguridad.
function paginaDeVuelta() {
  const volver = new URLSearchParams(location.search).get("volver") || "";
  return /^[a-z0-9-]+\.html(\?[a-zA-Z0-9=&_-]*)?$/.test(volver) ? volver : "mi-cuenta.html";
}

// Convierte un teléfono al formato que entiende WhatsApp: solo números y con prefijo de país.
// "600 11 22 33" → "34600112233" · "+44 7700 900123" → "447700900123"
// Si no parece un teléfono válido, devuelve "" (y WhatsApp dejará elegir el contacto).
function telefonoParaWhatsApp(telefono) {
  if (typeof telefono !== "string") return "";
  const limpio = telefono.trim();
  if (!/^\+?[0-9 ()-]+$/.test(limpio) || limpio.length > 30) return "";
  let numero = limpio.replace(/^00/, "+");
  const internacional = numero.startsWith("+");
  numero = numero.replace(/\D/g, "");
  if (!internacional) {
    if (!/^[6789]\d{8}$/.test(numero)) return "";
    numero = "34" + numero;
  }
  return /^[1-9]\d{8,14}$/.test(numero) ? numero : "";
}

// Teléfono de un contacto: vacío vale; si hay algo, tiene que poder llamarse (misma regla que la base de datos)
const AVISO_TELEFONO = "Revisa el teléfono. Por ejemplo: 600 123 456 o +34 600 123 456.";
const telefonoOpcionalValido = (telefono) => !telefono || !!telefonoParaWhatsApp(telefono);

// Pide la ubicación al navegador (el móvil pregunta antes a la persona).
// Devuelve {latitud, longitud} o null si no se puede o no quiere.
function pedirUbicacion() {
  return new Promise((resolver) => {
    if (!navigator.geolocation) return resolver(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolver({ latitud: pos.coords.latitude, longitud: pos.coords.longitude }),
      () => resolver(null),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
  });
}

// Lee el código de direcciones como alertapatas.es/p/K7X2QMPA (o ?codigo=K7X2QMPA)
function codigoDeLaDireccion() {
  const partes = location.pathname.split("/").filter(Boolean);
  const codigo = partes.length >= 2 ? partes[1] : new URLSearchParams(location.search).get("codigo");
  // No transformar un QR dañado en el código de otra persona o mascota.
  return partes.length <= 2 && /^[A-Za-z0-9]{1,16}$/.test(codigo || "") ? codigo.toUpperCase() : "";
}

// "desde hace 25 minutos", "desde hace 2 h y 5 min" o "desde el 3 de diciembre"
function desdeCuando(fecha) {
  const desde = new Date(fecha);
  const ahora = new Date();
  if (desde.toDateString() !== ahora.toDateString()) {
    return "desde el " + desde.toLocaleDateString("es-ES", { day: "numeric", month: "long" });
  }
  const minutos = Math.max(0, Math.floor((ahora - desde) / 60000));
  if (minutos < 1) return "desde hace un momento";
  if (minutos < 60) return "desde hace " + minutos + (minutos === 1 ? " minuto" : " minutos");
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return "desde hace " + horas + " h" + (resto ? " y " + resto + " min" : "");
}

// "Hace 18 minutos · 21:56" el primer día; después, el día y la hora
function cuandoFue(fecha) {
  const desde = new Date(fecha), minutos = Math.max(0, Math.floor((Date.now() - desde) / 60000));
  if (minutos >= 1440) return desde.toLocaleString("es-ES", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const horas = Math.floor(minutos / 60);
  return (minutos < 1 ? "Ahora mismo" : horas ? "Hace " + horas + (horas === 1 ? " hora" : " horas") : "Hace " + minutos + (minutos === 1 ? " minuto" : " minutos"))
    + " · " + desde.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

// Estado compartido: solo se muestra tras confirmar la retirada en el servidor.
function mostrarProductoRetirado(caja, tipo, codigoLiberado = null) {
  const textos = {
    placa: "Esta placa ha sido retirada. Ya no permite consultar la ficha de la mascota ni avisar a su familia.",
    tarjeta: "Esta tarjeta o llavero ha sido retirado. Ya no permite contactar con su titular ni enviar avisos.",
    cartel: "Este cartel ha sido retirado. Ya no permite consultar información del hogar ni enviar avisos.",
  };
  const emergencia = caja.parentElement?.querySelector(".emergencia--prioritaria");
  const nodo = (tag, clase, texto) => {
    const el = document.createElement(tag);
    el.className = clase;
    if (texto) el.textContent = texto;
    return el;
  };
  const icono = nodo("span", "retirado__icono i i-solo i-candado");
  icono.setAttribute("aria-hidden", "true");
  const titulo = nodo("h1", "retirado__titulo", codigoLiberado ? "Esta placa no está vinculada" : "Este QR está desactivado");
  titulo.tabIndex = -1;
  const texto = nodo("p", "retirado__texto", codigoLiberado ? "No permite consultar ninguna ficha ni enviar avisos. Solo la persona que conserva la placa puede volver a vincularla." : textos[tipo] || "Este producto ha sido retirado y ya no permite enviar avisos.");
  const ayuda = nodo("section", "retirado__ayuda");
  const pregunta = nodo("h2", "retirado__pregunta", "¿Hay una emergencia real?");
  const indicacion = nodo("p", "retirado__indicacion", "Si hay peligro inmediato para personas o animales, llama al 112.");
  const llamar = nodo("a", "boton boton--alerta i i-telefono", "Llamar al 112");
  llamar.href = "tel:112";
  ayuda.append(pregunta, indicacion, llamar);
  caja.replaceChildren(icono, titulo, texto, ayuda);
  if (codigoLiberado) {
    const vincular = nodo("a", "boton boton--secundario", "Vincular mi placa");
    vincular.href = "/activar.html?c=" + encodeURIComponent(codigoLiberado);
    caja.append(vincular);
  }
  caja.classList.add("producto-retirado");
  caja.hidden = false;
  // El acceso al 112 ya está en la tarjeta; no duplicarlo. Hasta confirmar
  // el estado, el acceso prioritario de tarjeta/cartel permanece visible.
  if (emergencia) emergencia.hidden = true;
  titulo.focus({preventScroll:true});
}

// Productos físicos (placa, tarjeta o placa para puerta) que salen de fábrica sin dueño:
// si el código existe pero aún no está activado, cambia el recuadro «no existe» por
// «aún no está activada» con el botón para activarla. Devuelve true si era el caso.
async function mostrarSinActivar(codigo, cajaNoExiste, tipoEsperado) {
  const { data, error } = await bd.rpc("estado_codigo", { p_codigo: codigo });
  if (error) throw error;
  if (!data || (tipoEsperado && data.tipo !== tipoEsperado)) return false;
  if (data.revocado) {
    mostrarProductoRetirado(cajaNoExiste, data.tipo);
    return true;
  }
  if (data.liberado && data.tipo === "placa") {
    mostrarProductoRetirado(cajaNoExiste, data.tipo, codigo);
    return true;
  }
  if (data.activado) return false;
  const nombres = { placa: "Esta placa", tarjeta: "Esta tarjeta de emergencia", cartel: "Este cartel de emergencia para casa" };
  const emergencia = cajaNoExiste.querySelector(".emergencia");   // el «Llamar al 112» se queda
  cajaNoExiste.innerHTML = "";
  const icono = document.createElement("p");
  icono.className = "icono-grande i i-solo i-llave";
  icono.setAttribute("aria-hidden", "true");
  const h1 = document.createElement("h1");
  const esCartel = data.tipo === "cartel";   // el cartel; la placa y la tarjeta
  h1.textContent = nombres[data.tipo] + (esCartel ? " aún no está activado" : " aún no está activada");
  const p = document.createElement("p");
  p.className = "texto-suave";
  p.textContent = esCartel ? "Si es tuyo, entra en tu cuenta y actívalo." : "Si es tuya, entra en tu cuenta y actívala.";
  const botones = document.createElement("div");
  botones.className = "botones botones--centro";
  const a = document.createElement("a");
  a.className = "boton boton--grande";
  a.href = "/activar.html?c=" + encodeURIComponent(codigo);
  a.textContent = esCartel ? "Activarlo" : "Activarla";
  botones.append(a);
  cajaNoExiste.append(icono, h1, p, botones);
  if (emergencia) cajaNoExiste.append(emergencia);
  cajaNoExiste.hidden = false;
  return true;
}
