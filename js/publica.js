/* Estados comunes de los QR públicos. No reintenta escrituras automáticamente. */
function mostrarErrorConsultaPublica() {
  document.getElementById("cargando").hidden = true;
  document.getElementById("contenido").hidden = true;
  document.getElementById("no-existe").hidden = true;
  document.getElementById("error-consulta").hidden = false;
}

async function consultarQR(rpc, codigo) {
  try {
    if (!codigo) { document.getElementById("no-existe").hidden = false; return null; }
    const { data, error } = await bd.rpc(rpc, { p_codigo: codigo });
    if (error) throw error;
    if (data) return data;
    const caja = document.getElementById("no-existe");
    if (!(await mostrarSinActivar(codigo, caja, { ver_placa: "placa", ver_tarjeta: "tarjeta", ver_cartel: "cartel" }[rpc]))) caja.hidden = false;
  } catch {
    mostrarErrorConsultaPublica();
  } finally {
    document.getElementById("cargando").hidden = true;
  }
  return null;
}

function estadoPublico(aviso, mensaje, tipo) {
  mostrarAviso(aviso, mensaje, tipo);
  aviso.tabIndex = -1;
  aviso.focus({ preventScroll: true });
  aviso.scrollIntoView({ block: "nearest", behavior: "auto" });
}

// Una identidad por envío, no por escaneo. Si el servidor rechaza explícitamente
// y el usuario corrige datos, se inicia otra solicitud. Si se pierde la respuesta,
// se conserva el UUID y el contenido congelado en prepararAvisoPublico.
function nuevoEnvioPublico(tipo) {
  let solicitud = null;
  return async datos => {
    solicitud ||= crypto.randomUUID();
    const resultado = await bd.rpc("registrar_aviso_v2", { ...datos, p_tipo: tipo, p_solicitud: solicitud });
    // P0001 no basta para resetear tras una respuesta perdida. Conservar UUID;
    // si no se registró, el servidor admite los datos corregidos con el mismo UUID.
    return resultado;
  };
}

function prepararAvisoPublico(form, aviso, enviar, alRegistrar, opciones = {}) {
  let ocupado = false;
  let registrado = false;
  let incierto = false;
  let ubicacionPendiente = null;
  let bloqueo = [];
  const boton = form.querySelector("button[type=submit]");
  const textoBoton = boton.textContent;
  const mensajeIncierto = opciones.reintentoSeguro
    ? "No podemos confirmar si se registró. Pulsa Reintentar para enviar exactamente los mismos datos, sin duplicar la solicitud."
    : "No podemos confirmar si se registró. Si vuelves a enviarlo, podría registrarse dos veces.";
  function mostrarIncertidumbre() {
    incierto = true;
    form.avisoPendiente = mensajeIncierto;
    estadoPublico(aviso, mensajeIncierto, "error");
  }
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (ocupado || registrado) return;
    if (!incierto && form.telefono?.value.trim() && !telefonoParaWhatsApp(form.telefono.value)) {
      estadoPublico(aviso, "Revisa el teléfono o déjalo vacío si es opcional.", "error");
      form.telefono.focus();
      return;
    }
    const errorValidacion = !incierto && opciones.validar?.();
    if (errorValidacion) { estadoPublico(aviso, errorValidacion, "error"); return; }
    ocupado = true;
    boton.disabled = true;
    form.setAttribute("aria-busy", "true");
    const deseaUbicacion = !!form.ubicacion?.checked;
    // Congelar los datos durante la escritura, también durante el permiso GPS.
    if (!incierto) {
      bloqueo = [...form.querySelectorAll("input, textarea, select, button:not([type=submit])")].filter(el => !el.disabled);
      bloqueo.forEach(el => el.disabled = true);
    }
    try {
      if (!incierto) {
        boton.textContent = deseaUbicacion ? "Buscando tu ubicación…" : "Registrando…";
        ubicacionPendiente = null;
        if (deseaUbicacion) {
          try { ubicacionPendiente = await pedirUbicacion(); } catch { /* el aviso puede registrarse sin ubicación */ }
        }
        const errorUbicacion = opciones.validarUbicacion?.(ubicacionPendiente);
        if (errorUbicacion) { estadoPublico(aviso, errorUbicacion, "error"); return; }
      }
      boton.textContent = "Registrando…";
      const { error } = await enviar(ubicacionPendiente);
      if (error) {
        if (!incierto && ["PGRST202","42883"].includes(error.code)) {
          estadoPublico(aviso, "Esta función no está disponible en este momento. Inténtalo de nuevo en unos minutos.", "error");
          return;
        }
        // Si hubo una respuesta perdida, un rechazo posterior no confirma el primer envío.
        if (error.code === "P0001" && !incierto) estadoPublico(aviso, traducirError(error), "error");
        else mostrarIncertidumbre();
        return;
      }
      registrado = true;
      incierto = false;
      delete form.avisoPendiente;
      cambiosGuardados(form);
      form.hidden = true;
      if (alRegistrar) alRegistrar();
      estadoPublico(aviso, (opciones.exito || "Aviso registrado. Ya estamos avisando a las personas que pueden ayudar. ¡Gracias!")
        + (deseaUbicacion && !ubicacionPendiente ? " No hemos podido incluir tu ubicación." : ""), "ok");
    } catch {
      mostrarIncertidumbre();
    } finally {
      ocupado = false;
      boton.disabled = registrado;
      boton.textContent = incierto ? (opciones.reintentoSeguro ? "Reintentar" : "Reintentar (puede duplicarse)") : textoBoton;
      if (!incierto) { bloqueo.forEach(el => el.disabled = false); bloqueo = []; }
      form.removeAttribute("aria-busy");
    }
  });
}

document.getElementById("reintentar-consulta")?.addEventListener("click", () => location.reload());
