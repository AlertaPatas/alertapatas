/* Estados comunes de los QR públicos. No reintenta escrituras automáticamente. */
function mostrarErrorConsultaPublica() {
  document.getElementById("cargando").hidden = true;
  document.getElementById("contenido").hidden = true;
  document.getElementById("no-existe").hidden = true;
  document.getElementById("error-consulta").hidden = false;
}

async function consultarQR(rpc, codigo) {
  try {
    const { data, error } = await bd.rpc(rpc, { p_codigo: codigo });
    if (error) throw error;
    if (data) return data;
    const caja = document.getElementById("no-existe");
    if (!(await mostrarSinActivar(codigo, caja))) caja.hidden = false;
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

function prepararAvisoPublico(form, aviso, enviar, alRegistrar, opciones = {}) {
  let ocupado = false;
  let registrado = false;
  const boton = form.querySelector("button[type=submit]");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (ocupado || registrado) return;
    if (form.telefono?.value.trim() && !telefonoParaWhatsApp(form.telefono.value)) {
      estadoPublico(aviso, "Revisa el teléfono o déjalo vacío si es opcional.", "error");
      form.telefono.focus();
      return;
    }
    const errorValidacion = opciones.validar?.();
    if (errorValidacion) { estadoPublico(aviso, errorValidacion, "error"); return; }
    ocupado = true;
    boton.disabled = true;
    form.setAttribute("aria-busy", "true");
    const textoBoton = boton.textContent;
    const deseaUbicacion = !!form.ubicacion?.checked;
    try {
      boton.textContent = deseaUbicacion ? "Buscando tu ubicación…" : "Registrando…";
      let ubicacion = null;
      if (deseaUbicacion) {
        try { ubicacion = await pedirUbicacion(); } catch { /* el aviso puede registrarse sin ubicación */ }
      }
      boton.textContent = "Registrando…";
      const { error } = await enviar(ubicacion);
      if (error) {
        // Un error explícito del servidor es distinto de una respuesta perdida.
        const mensaje = error.code === "P0001"
          ? traducirError(error)
          : "No podemos confirmar si el aviso se registró. Comprueba el estado antes de intentar enviarlo otra vez.";
        estadoPublico(aviso, mensaje, "error");
        return;
      }
      registrado = true;
      cambiosGuardados(form);
      form.hidden = true;
      if (alRegistrar) alRegistrar();
      estadoPublico(aviso, (opciones.exito || "Aviso de prueba registrado. No se han enviado notificaciones externas.")
        + (deseaUbicacion && !ubicacion ? " No hemos podido incluir tu ubicación." : ""), "ok");
    } catch {
      estadoPublico(aviso, "No podemos confirmar si el aviso se registró. Comprueba el estado antes de intentar enviarlo otra vez.", "error");
    } finally {
      ocupado = false;
      boton.disabled = registrado;
      boton.textContent = textoBoton;
      form.removeAttribute("aria-busy");
    }
  });
}

document.getElementById("reintentar-consulta")?.addEventListener("click", () => location.reload());
