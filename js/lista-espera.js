/*
  lista-espera.js: el formulario "Avisadme" de la página de inicio.
  Guarda el email de la persona en Supabase,
  en la tabla "lista_espera" (ver supabase/08-lista-de-espera.sql).
  La web solo puede AÑADIR personas a la lista: no puede leerla.
  Para ver quién se ha apuntado: Supabase → Table Editor → lista_espera.

  No cargamos la librería de Supabase en la portada para que abra rápido:
  hablamos directamente con la base de datos con un "fetch".
*/
(function () {
  const form = document.getElementById("form-lista-espera");
  if (!form) return;
  const caja = document.getElementById("aviso-lista-espera");
  const SUPABASE_URL = AP_CONFIG.url;
  const CLAVE_PUBLICA = AP_CONFIG.clave;

  function error(texto) {
    caja.textContent = texto;
    caja.className = "aviso aviso--error";
    caja.hidden = false;
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    // Trampa para robots: una persona nunca rellena este campo invisible
    if (form["bot-field"].value) { cambiosGuardados(form); location.href = "/gracias.html"; return; }

    const boton = form.querySelector("button[type=submit]");
    boton.disabled = true;
    caja.hidden = true;
    try {
      const respuesta = await fetch(SUPABASE_URL + "/rest/v1/lista_espera", {
        method: "POST",
        headers: {
          "apikey": CLAVE_PUBLICA,
          "Content-Type": "application/json",
          "Prefer": "return=minimal",
        },
        body: JSON.stringify({
          nombre: "(sin nombre)",   // la tabla lo exige, pero ya no lo pedimos
          email: form.email.value.trim(),
          servicio: form.servicio.value,
          acepta_privacidad: form["acepta-privacidad"].checked,
        }),
      });
      // 409 = ese email ya estaba apuntado: para la persona es lo mismo, ya está en la lista
      if (respuesta.ok || respuesta.status === 409) {
        cambiosGuardados(form);   // js/app.js
        location.href = "/gracias.html";
        return;
      }
      const detalle = await respuesta.text().catch(() => "");
      if (detalle.includes("LISTA_DEMASIADAS")) error("Ha habido muchos intentos seguidos. Prueba dentro de una hora.");   // SQL 87
      else error("No hemos podido apuntarte. Revisa los datos y vuelve a probar.");
    } catch {
      error("No hay conexión. Comprueba tu internet y vuelve a probar.");
    }
    boton.disabled = false;
  });
})();
