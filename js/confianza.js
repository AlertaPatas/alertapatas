/*
  confianza.js: contactos de confianza en mi-cuenta.html
  1. El propietario añade personas y les manda un enlace de invitación
     Para cada persona se elige qué mascotas cuida (SQL 11: tabla confianza_mascotas)
  2. "Mascotas que te confían": si a ti te han elegido, ves sus fichas completas
     y puedes dejar de cuidar una mascota o todas (su familia recibe una alerta)
  3. En la ficha de cada mascota: qué contactos de confianza la cuidan
  (usa "bd", "usuarioId" y "aviso", que están en conexion.js y mi-cuenta.js)
*/
const formPersona = document.getElementById("form-persona");
let personas = [];   // tus contactos de confianza
let cuidadas = [];   // mascotas de otros que cuidas
let misPapeles = [];  // personas_confianza en las que el contacto de confianza eres tú

// "Rayo, Luna y Toby"
function listaNombres(nombres) {
  if (nombres.length <= 1) return nombres.join("");
  return nombres.slice(0, -1).join(", ") + " y " + nombres[nombres.length - 1];
}
// Ids de las mascotas que cuida una persona
function mascotasDe(persona) {
  return (persona.confianza_mascotas || []).map((c) => c.mascota_id);
}

// Dirección del enlace de invitación de una persona
function enlaceInvitacion(persona) {
  return location.origin + "/invitacion.html?codigo=" + persona.codigo;
}
function textoInvitacion(persona) {
  const nombres = mascotas.filter((m) => mascotasDe(persona).includes(m.id)).map((m) => m.nombre);
  const deQuien = nombres.length ? "de " + listaNombres(nombres) : "de mis mascotas";
  return "¡Hola " + persona.nombre + "! Te he elegido como contacto de confianza en AlertaPatas " +
    "para que puedas cuidar " + deQuien + " si algún día me pasa algo. Acepta aquí: " + enlaceInvitacion(persona);
}

// Casillas con las mascotas del dueño (al añadir una persona y en su tarjeta)
function casillasMascotas(marcadas, alCambiar) {
  return mascotas.map((m) => {
    const etiqueta = crear("label", "opcion");
    const casilla = crear("input");
    casilla.type = "checkbox";
    casilla.value = m.id;
    casilla.checked = marcadas.includes(m.id);
    if (alCambiar) casilla.addEventListener("change", () => alCambiar(m, casilla));
    etiqueta.append(casilla, " " + emojiDeEspecie(m.especie) + " " + m.nombre);
    return etiqueta;
  });
}

// Pequeña ayuda para crear elementos con texto (sin riesgo de colar código)
function crear(etiqueta, clase, texto) {
  const el = document.createElement(etiqueta);
  if (clase) el.className = clase;
  if (texto !== undefined) el.textContent = texto;
  return el;
}

// ---------- 1. TUS PERSONAS DE CONFIANZA ----------
async function cargarPersonas() {
  const { data, error } = await bd.from("personas_confianza")
    .select("id, nombre, relacion, email, telefono, codigo, estado, orden, confianza_mascotas(mascota_id)")
    .eq("propietario_id", usuarioId)
    .order("orden").order("creado_en");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  planDatos.contactos = true;
  personas = data;
  pintarPersonas();
}

function pintarPersonas() {
  const lista = document.getElementById("lista-personas");
  lista.innerHTML = "";
  document.getElementById("sin-personas").hidden = !planDatos.contactos || personas.length > 0;

  personas.forEach((p) => {
    const tarjeta = crear("article", "persona");
    const cabecera = crear("div", "persona__cabecera");
    const texto = crear("div");
    const titulo = crear("h3", "");
    if (personas.length > 1) titulo.append(crear("span", "persona__orden", String(personas.indexOf(p) + 1)));
    titulo.append(p.nombre);
    texto.append(titulo);
    const detalle = [p.relacion, p.telefono, p.email].filter(Boolean).join(" · ");
    if (detalle) texto.append(crear("p", "", detalle));
    const estado = p.estado === "aceptada"
      ? crear("span", "estado estado--ok", "Invitación aceptada")
      : crear("span", "estado", "Invitación pendiente");
    cabecera.append(texto, estado);
    tarjeta.append(cabecera);

    // Qué mascotas cuida: se marca y desmarca al momento
    if (mascotas.length) {
      const cuida = crear("div", "persona__mascotas");
      cuida.append(crear("p", "", "Cuida de:"));
      const fila = crear("div", "opciones-fila");
      fila.append(...casillasMascotas(mascotasDe(p), (m, casilla) => cambiarMascotaDePersona(p, m, casilla)));
      cuida.append(fila);
      tarjeta.append(cuida);
    }

    const acciones = crear("div", "persona__acciones");
    if (p.estado === "pendiente") {
      acciones.append(...botonesInvitar(p));
    }

    // Orden del aviso en cadena: subir o bajar en la lista
    if (personas.length > 1) {
      const i = personas.indexOf(p);
      const mover = crear("div", "persona__mover");
      [["↑", "Avisar antes a " + p.nombre, -1], ["↓", "Avisar después a " + p.nombre, 1]].forEach(([icono, ayuda, paso]) => {
        const b = crear("button", "boton boton--pequeno boton--secundario", icono);
        b.type = "button";
        b.setAttribute("aria-label", ayuda);
        b.title = ayuda;
        b.disabled = (paso < 0 && i === 0) || (paso > 0 && i === personas.length - 1);
        b.addEventListener("click", () => moverPersona(i, i + paso));
        mover.append(b);
      });
      acciones.append(mover);
    }

    // Cambiar sus datos (nombre, relación, email, teléfono) sin tener que quitarla y volver a invitarla
    const editar = crear("button", "boton boton--pequeno boton--secundario", "Editar");
    editar.type = "button";
    editar.addEventListener("click", () => editarPersona(p, tarjeta));
    acciones.append(editar);

    const quitar = crear("button", "enlace enlace--peligro", "Eliminar contacto");
    quitar.type = "button";
    quitar.addEventListener("click", async () => {
      if (!confirm("¿Eliminar a " + p.nombre + " de tus contactos de confianza? Dejará de ver tus mascotas y eliminaremos sus datos.")) return;
      const { error } = await bd.from("personas_confianza").delete().eq("id", p.id);
      if (error) return mostrarAviso(aviso, traducirError(error), "error");
      mostrarAviso(aviso, p.nombre + " ya no es contacto de confianza.");
      cargarPersonas();
    });
    acciones.append(quitar);

    tarjeta.append(acciones);
    lista.append(tarjeta);
  });
  if (typeof actualizarPlan === "function") actualizarPlan();   // js/plan.js
}

// Marcar o desmarcar una mascota en la tarjeta de una persona
async function cambiarMascotaDePersona(p, m, casilla) {
  const suyas = mascotasDe(p);
  if (!casilla.checked && suyas.length === 1 && suyas[0] === m.id) {
    casilla.checked = true;
    return mostrarAviso(aviso, p.nombre + " tiene que cuidar al menos de una mascota. " +
      "Si ya no quieres que sea tu contacto de confianza, pulsa «Eliminar contacto».", "error");
  }
  casilla.disabled = true;
  const { error } = casilla.checked
    ? await bd.from("confianza_mascotas").insert({ persona_id: p.id, mascota_id: m.id })
    : await bd.from("confianza_mascotas").delete().eq("persona_id", p.id).eq("mascota_id", m.id);
  casilla.disabled = false;
  if (error) {
    casilla.checked = !casilla.checked;
    return mostrarAviso(aviso, traducirError(error), "error");
  }
  p.confianza_mascotas = casilla.checked
    ? [...(p.confianza_mascotas || []), { mascota_id: m.id }]
    : p.confianza_mascotas.filter((c) => c.mascota_id !== m.id);
  actualizarPlan();
  mostrarAviso(aviso, casilla.checked
    ? p.nombre + " ahora también cuida de " + m.nombre + ""
    : p.nombre + " ya no cuida de " + m.nombre + ".");
}

document.getElementById("boton-anadir-persona").addEventListener("click", () => {
  formPersona.reset();
  // Todas las mascotas marcadas: se desmarcan las que no toquen
  document.getElementById("persona-mascotas").hidden = mascotas.length === 0;
  const lista = document.getElementById("persona-mascotas-lista");
  lista.innerHTML = "";
  lista.append(...casillasMascotas(mascotas.map((m) => m.id)));
  formPersona.hidden = false;
  formPersona.nombre.focus();
});
document.getElementById("boton-cancelar-persona").addEventListener("click", () => (formPersona.hidden = true));

formPersona.addEventListener("submit", async (e) => {
  e.preventDefault();
  const datos = {};
  ["nombre", "relacion", "email", "telefono"].forEach((campo) => {
    const valor = formPersona[campo].value.trim();
    datos[campo] = valor === "" ? null : valor;
  });
  const casillas = [...document.querySelectorAll("#persona-mascotas-lista input")];
  const sinMarcar = casillas.filter((c) => !c.checked).map((c) => c.value);
  if (casillas.length && sinMarcar.length === casillas.length) {
    return mostrarAviso(aviso, "Marca al menos una mascota que vaya a cuidar.", "error");
  }
  // Al guardarla, la base de datos le confía todas tus mascotas (SQL 11)…
  const { data: nueva, error } = await bd.from("personas_confianza").insert(datos).select("id").single();
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  // …y aquí quitamos las que has desmarcado
  if (sinMarcar.length) {
    const { error: error2 } = await bd.from("confianza_mascotas").delete()
      .eq("persona_id", nueva.id).in("mascota_id", sinMarcar);
    if (error2) mostrarAviso(aviso, traducirError(error2), "error");
  }
  formPersona.hidden = true;
  cambiosGuardados(formPersona);   // js/app.js
  mostrarAviso(aviso, datos.nombre + " ya está en tu lista. Ahora mándale la invitación con uno de los botones.");
  cargarPersonas();
});

// Botones para mandar la invitación (en «Quién cuida» y en la ventana de la ficha)
function botonesInvitar(p) {
  const botones = [];
  // Abre el chat con su número y el mensaje ya escrito: solo hay que pulsar enviar
  const whatsapp = crear("a", "boton boton--pequeno boton--whatsapp", "Enviar por WhatsApp");
  whatsapp.href = "https://wa.me/" + telefonoParaWhatsApp(p.telefono) +
    "?text=" + encodeURIComponent(textoInvitacion(p));
  whatsapp.target = "_blank";
  whatsapp.rel = "noopener";
  botones.push(whatsapp);
  if (p.email) {
    const email = crear("a", "boton boton--pequeno boton--secundario", "Enviar por email");
    email.href = "mailto:" + encodeURIComponent(p.email) +
      "?subject=" + encodeURIComponent("Te he elegido como contacto de confianza en AlertaPatas") +
      "&body=" + encodeURIComponent(textoInvitacion(p));
    botones.push(email);
  }
  const copiar = crear("button", "boton boton--pequeno boton--secundario", "Copiar enlace");
  copiar.type = "button";
  copiar.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(enlaceInvitacion(p));
      copiar.textContent = "¡Copiado!";
    } catch {
      prompt("Copia este enlace:", enlaceInvitacion(p));
    }
  });
  botones.push(copiar);
  return botones;
}

// ---------- 2. MASCOTAS QUE TE CONFÍAN ----------
async function cargarCuidadas() {
  // En qué familias eres contacto de confianza (para poder dejar de cuidar)
  const papeles = await bd.from("personas_confianza")
    .select("id, propietario_id").eq("usuario_id", usuarioId);
  misPapeles = papeles.data || [];
  const { data, error } = await bd.from("mascotas")
    .select("*, propietarios!mascotas_propietario_id_fkey(nombre, telefono)")   // la dueña o dueño titular (hay otra relación por mascota_propietarios, SQL 21)
    .neq("propietario_id", usuarioId)
    .order("nombre");
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  // Las que compartes como propietario no van aquí: están en «Tus mascotas» (SQL 21)
  const compartidas = typeof idsCompartidas === "function" ? await idsCompartidas() : [];
  planDatos.cuidadas = !papeles.error;
  cuidadas = data.filter((m) => !compartidas.includes(m.id));
  const bloque = document.getElementById("bloque-cuidadas");
  bloque.hidden = cuidadas.length === 0;
  const lista = document.getElementById("lista-cuidadas");
  // Su foto de perfil; si no tiene, el emoji de su especie. enlacesDeFotos: js/mi-cuenta.js · fotoDePerfil: js/especies.js
  const fotos = await enlacesDeFotos(cuidadas.map((m) => fotoDePerfil(m.fotos)).filter(Boolean).map((f) => f.ruta));
  lista.innerHTML = "";
  cuidadas.forEach((m) => {
    const tarjeta = crear("article", "mascota" + (m.modo_perdida ? " mascota--perdida" : ""));
    const icono = crear("div", "mascota__icono");
    const perfil = fotoDePerfil(m.fotos);
    const foto = perfil && fotos[perfil.ruta];
    if (foto) {
      const img = document.createElement("img");
      img.src = foto;
      img.alt = "Foto de " + m.nombre;
      icono.append(img);
    } else {
      icono.textContent = emojiDeEspecie(m.especie);
    }
    const texto = crear("div");
    texto.append(crear("h3", "", m.nombre));
    texto.append(crear("p", "", "De " + ((m.propietarios && m.propietarios.nombre) || "su familia")));
    if (m.modo_perdida) texto.append(crear("span", "etiqueta-perdida etiqueta-perdida--activa", "Modo búsqueda"));
    const ver = crear("button", "boton boton--pequeno boton--secundario", "Ver ficha");
    ver.type = "button";
    ver.addEventListener("click", () => verFicha(m));
    tarjeta.append(icono, texto, ver);
    if (m.modo_perdida) {
      const compartir = crear("button", "boton boton--pequeno i i-compartir", "Compartir");
      compartir.type = "button";
      compartir.addEventListener("click", () => compartirPerdida(m, true));
      tarjeta.append(compartir);
    }
    const dejar = crear("button", "enlace enlace--peligro", "Dejar de cuidar");
    dejar.type = "button";
    dejar.addEventListener("click", () => dejarDeCuidar(m.propietario_id, m));
    tarjeta.append(dejar);
    lista.append(tarjeta);
  });

  // Si cuidas varias mascotas de la misma familia: dejarlas todas de una vez
  const familias = [...new Set(cuidadas.map((m) => m.propietario_id))]
    .filter((id) => cuidadas.filter((m) => m.propietario_id === id).length > 1);
  familias.forEach((id) => {
    const dueno = cuidadas.find((m) => m.propietario_id === id).propietarios;
    const todas = crear("button", "enlace enlace--peligro",
      "Dejar de cuidar todas las mascotas de " + ((dueno && dueno.nombre) || "esta familia"));
    todas.type = "button";
    todas.addEventListener("click", () => dejarDeCuidar(id, null));
    lista.append(todas);
  });
  if (typeof actualizarPlan === "function") actualizarPlan();
}

// Dejar de cuidar una mascota (o todas las de una familia, si m es null).
// Su familia recibe una alerta para elegir a otra persona.
async function dejarDeCuidar(propietarioId, m) {
  const papel = misPapeles.find((x) => x.propietario_id === propietarioId);
  if (!papel) return;
  const nombres = m ? m.nombre : listaNombres(cuidadas.filter((x) => x.propietario_id === propietarioId).map((x) => x.nombre));
  if (!confirm("¿Dejar de cuidar de " + nombres + "? Avisaremos a su familia para que pueda elegir a otra persona. " +
    "¡Gracias por el tiempo que has estado ahí!")) return;
  const { error } = await bd.rpc("dejar_de_cuidar", { p_persona: papel.id, p_mascota: m ? m.id : null });
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarAviso(aviso, "Hecho. Ya hemos avisado a su familia. ¡Gracias por haber cuidado de " + nombres + "!");
  cargarCuidadas();
}

// ---------- 3. EN LA FICHA DE UNA MASCOTA: QUIÉN LA CUIDA ----------
// mascotaId null = mascota nueva: salen todas SIN marcar y eliges tú
function pintarConfianzaFicha(mascotaId) {
  const lista = document.getElementById("ficha-confianza-lista");
  lista.innerHTML = "";
  document.getElementById("ficha-confianza-vacia").hidden = personas.length > 0;
  personas.forEach((p) => lista.append(casillaConfianzaFicha(p, mascotaId ? mascotasDe(p).includes(mascotaId) : false)));
  ponerTituloConfianzaFicha();
}

function casillaConfianzaFicha(p, marcada) {
  const etiqueta = crear("label", "opcion");
  const casilla = crear("input");
  casilla.type = "checkbox";
  casilla.value = p.id;
  casilla.checked = marcada;
  etiqueta.append(casilla, " " + p.nombre + (p.estado === "pendiente" ? " (pendiente de aceptar)" : ""));
  return etiqueta;
}

// «Quién cuidaría de Lua»: el título sigue al nombre que se va escribiendo
function ponerTituloConfianzaFicha() {
  const nombre = document.getElementById("form-mascota").nombre.value.trim();
  document.getElementById("ficha-confianza-titulo").textContent = "Quién cuidaría de " + (nombre || "tu mascota");
}
document.getElementById("form-mascota").nombre.addEventListener("input", ponerTituloConfianzaFicha);

// Añadir un contacto nuevo sin salir de la ficha ni perder lo ya escrito en ella.
// Se guarda al momento (para poder mandarle ya la invitación) y sale marcado en la ficha.
const ventanaContactoFicha = document.getElementById("ventana-contacto-ficha");
const formContactoFicha = document.getElementById("form-contacto-ficha");

document.getElementById("boton-contacto-ficha").addEventListener("click", () => {
  formContactoFicha.reset();
  document.getElementById("contacto-ficha-datos").hidden = false;
  document.getElementById("contacto-ficha-listo").hidden = true;
  document.getElementById("contacto-ficha-error").hidden = true;
  ventanaContactoFicha.showModal();
  formContactoFicha.nombre.focus();
});

formContactoFicha.addEventListener("submit", async (e) => {
  if (e.submitter?.value !== "guardar") return;   // Cancelar y «Volver a la ficha» cierran la ventana
  e.preventDefault();
  const error = document.getElementById("contacto-ficha-error");
  const datos = {};
  ["nombre", "relacion", "email", "telefono"].forEach((campo) => {
    const valor = formContactoFicha[campo].value.trim();
    datos[campo] = valor === "" ? null : valor;
  });
  if (!datos.nombre) {
    error.textContent = "Escribe su nombre.";
    error.hidden = false;
    return formContactoFicha.nombre.focus();
  }
  e.submitter.disabled = true;
  // Al guardarla, la base de datos le confía todas tus mascotas (SQL 11): dejamos solo esta
  const { data: nueva, error: fallo } = await bd.from("personas_confianza").insert(datos)
    .select("id, nombre, relacion, email, telefono, codigo, estado, orden").single();
  e.submitter.disabled = false;
  if (fallo) {
    error.textContent = traducirError(fallo);
    error.hidden = false;
    return;
  }
  Object.assign(nueva, { ...datos, estado: "pendiente", ...nueva });   // por si la respuesta no trae todos los datos
  const otras = mascotas.map((m) => m.id).filter((id) => id !== editandoId);
  if (otras.length) await bd.from("confianza_mascotas").delete().eq("persona_id", nueva.id).in("mascota_id", otras);
  // Mascota ya guardada: se le asigna ya. Mascota nueva: al guardar la ficha (guardarConfianzaFicha).
  nueva.confianza_mascotas = editandoId ? [{ mascota_id: editandoId }] : [];
  personas.push(nueva);
  document.getElementById("ficha-confianza-lista").append(casillaConfianzaFicha(nueva, true));
  document.getElementById("ficha-confianza-vacia").hidden = true;
  pintarPersonas();
  // Paso 2: mandarle la invitación desde aquí mismo
  const nombreMascota = formMascota.nombre.value.trim() || "tu mascota";
  document.getElementById("contacto-ficha-listo-titulo").textContent = nueva.nombre + " ya está en la ficha";
  document.getElementById("contacto-ficha-listo-nota").textContent = editandoId
    ? "Ahora mándale la invitación. Cuando la acepte, verá la ficha de " + nombreMascota + " y le avisaremos si te pasa algo."
    : "Quedará asignado al guardar la ficha. Ahora mándale la invitación: cuando la acepte, verá la ficha de " + nombreMascota + ".";
  const invitar = document.getElementById("contacto-ficha-invitar");
  invitar.innerHTML = "";
  invitar.append(...botonesInvitar(nueva));
  document.getElementById("contacto-ficha-datos").hidden = true;
  document.getElementById("contacto-ficha-listo").hidden = false;
});

// Guarda lo marcado en la ficha. Nadie se queda sin mascotas: devuelve a quién no se le pudo quitar.
async function guardarConfianzaFicha(mascotaId) {
  const sinMascotas = [];
  for (const casilla of document.querySelectorAll("#ficha-confianza-lista input")) {
    const p = personas.find((x) => x.id === casilla.value);
    if (!p) continue;
    const actuales = mascotasDe(p);
    const tiene = actuales.includes(mascotaId);
    if (casilla.checked && !tiene) {
      await bd.from("confianza_mascotas").insert({ persona_id: p.id, mascota_id: mascotaId });
    } else if (!casilla.checked && tiene) {
      if (actuales.length === 1) { sinMascotas.push(p.nombre); continue; }   // al menos una mascota
      await bd.from("confianza_mascotas").delete().eq("persona_id", p.id).eq("mascota_id", mascotaId);
    }
  }
  return sinMascotas;
}

// Nombres bonitos de cada dato, para la ficha de solo lectura
const NOMBRES_CAMPOS = {
  especie: "Especie", sexo: "Sexo", raza: "Raza o variedad", fecha_nacimiento: "Fecha de nacimiento",
  senas: "Color y señas", alergias: "Alergias", veterinario_nombre: "Veterinario",
  veterinario_telefono: "Teléfono del veterinario", dieta: "Dieta", cuidados: "Cuidados", medicacion: "Medicación", microchip: "Microchip",
};
const NOMBRES_SEXO = { macho: "Macho", hembra: "Hembra", desconocido: "No se sabe" };

async function verFicha(m) {
  document.getElementById("ver-ficha-titulo").textContent = emojiDeEspecie(m.especie) + " " + m.nombre;
  const dueno = m.propietarios || {};
  document.getElementById("ver-ficha-dueno").textContent =
    "Mascota de " + (dueno.nombre || "su familia") + (dueno.telefono ? " · Tel. " + dueno.telefono : "");

  // Si está perdida: desde cuándo, el mensaje del dueño, llamarle y compartir
  const bloquePerdida = document.getElementById("ver-ficha-perdida");
  bloquePerdida.hidden = !m.modo_perdida;
  if (m.modo_perdida) {
    document.getElementById("ver-ficha-nombre-busqueda").textContent = m.nombre;
    document.getElementById("ver-ficha-desde").textContent = m.perdida_desde ? desdeCuando(m.perdida_desde) : "";
    const mensaje = document.getElementById("ver-ficha-mensaje");
    mensaje.hidden = !m.mensaje_perdida;
    mensaje.textContent = m.mensaje_perdida ? "«" + m.mensaje_perdida + "»" : "";
    const llamar = document.getElementById("boton-llamar-dueno");
    llamar.hidden = !dueno.telefono;
    if (dueno.telefono) {
      llamar.textContent = "Llamar a " + (dueno.nombre || "su familia");
      llamar.href = "tel:" + dueno.telefono.replace(/[^\d+]/g, "");
    }
    document.getElementById("boton-compartir-ver").onclick = () => compartirPerdida(m, true);
  }

  // Avisos de esta mascota (alguien la ha encontrado o ha escaneado su placa), con el mapa
  const suyos = avisos.filter((a) => a.mascota_id === m.id);   // "avisos" está en js/avisos.js
  const listaAvisos = document.getElementById("ver-ficha-lista-avisos");
  listaAvisos.innerHTML = "";
  suyos.forEach((a) => listaAvisos.append(tarjetaDeAviso(a)));
  document.getElementById("ver-ficha-avisos").hidden = suyos.length === 0;

  // Datos
  const lista = document.getElementById("ver-ficha-datos");
  lista.innerHTML = "";
  const anadir = (nombre, valor) => {
    if (!valor) return;
    lista.append(crear("dt", "", nombre), crear("dd", "", valor));
  };
  for (const [campo, nombre] of Object.entries(NOMBRES_CAMPOS)) {
    let valor = m[campo];
    if (campo === "especie") valor = nombreDeEspecie(valor);
    if (campo === "sexo") valor = NOMBRES_SEXO[valor];
    anadir(nombre, valor);
  }
  (m.campos_extra || []).forEach((d) => anadir(d.nombre, d.valor));

  // Fotos
  const fotos = document.getElementById("ver-ficha-fotos");
  fotos.innerHTML = "";
  const enlaces = await enlacesDeFotos((m.fotos || []).map((f) => f.ruta));
  // Primero la foto de perfil; las imágenes adicionales dicen qué muestran («Medicina · Apoquel 16 mg»)
  const perfil = fotoDePerfil(m.fotos);
  const ordenadas = (m.fotos || []).filter((f) => f !== perfil);
  if (perfil) ordenadas.unshift(perfil);
  ordenadas.forEach((f) => {
    if (!enlaces[f.ruta]) return;
    const esPerfil = f === perfil;
    const caja = crear("figure", "foto" + (esPerfil ? " foto--principal" : ""));
    const img = crear("img");
    img.src = enlaces[f.ruta];
    img.alt = esPerfil ? "Foto de " + m.nombre : f.descripcion || "Foto de " + m.nombre;
    caja.append(img, crear("figcaption", "", esPerfil ? "Foto de perfil" : pieDeFoto(f)));
    fotos.append(caja);
  });

  aviso.hidden = true;
  mostrarSolo(document.getElementById("ver-ficha"));
  document.getElementById("ver-ficha").scrollIntoView({ behavior: "smooth" });
}
document.getElementById("boton-cerrar-ver").addEventListener("click", () => mostrarTodo());

// ---------- AVISO EN CADENA (SQL 19): orden de los contactos y tiempo de espera ----------
// Cambia de sitio dos contactos y guarda el orden nuevo de todos (1, 2, 3…)
async function moverPersona(desde, hasta) {
  const [movida] = personas.splice(desde, 1);
  personas.splice(hasta, 0, movida);
  pintarPersonas();
  const cambios = personas.map((p, i) => ({ p, orden: i + 1 })).filter(({ p, orden }) => p.orden !== orden);
  const resultados = await Promise.all(cambios.map(({ p, orden }) =>
    bd.from("personas_confianza").update({ orden }).eq("id", p.id)));
  const fallo = resultados.find((r) => r.error);
  if (fallo) return mostrarAviso(aviso, traducirError(fallo.error), "error");
  cambios.forEach(({ p, orden }) => (p.orden = orden));
}

function mostrarEspera(minutos) {
  const m = minutos || 15;
  document.getElementById("espera-cadena").value = String(m);
  document.querySelectorAll(".espera-minutos").forEach((el) => (el.textContent = m));
}

document.getElementById("espera-cadena").addEventListener("change", async (e) => {
  const minutos = Number(e.target.value);
  const { error } = await bd.from("propietarios").update({ espera_cadena_min: minutos }).eq("id", usuarioId);
  if (error) return mostrarAviso(aviso, traducirError(error), "error");
  mostrarEspera(minutos);
  mostrarAviso(aviso, "Guardado. Si un contacto no responde en " + (minutos === 60 ? "1 hora" : minutos + " minutos") + ", avisaremos al siguiente.");
});

// Formulario dentro de la tarjeta del contacto para cambiar sus datos
function editarPersona(p, tarjeta) {
  if (tarjeta.querySelector(".persona__editar")) return;
  const form = crear("form", "formulario formulario--compacto persona__editar");
  const campo = (texto, nombre, tipo, max) => {
    const label = crear("label", "", texto + " ");
    const input = document.createElement("input");
    input.type = tipo; input.name = nombre; input.maxLength = max; input.value = p[nombre] || "";
    if (nombre === "nombre") input.required = true;
    label.append(input);
    return label;
  };
  form.append(campo("Nombre", "nombre", "text", 80), campo("Relación", "relacion", "text", 60),
    campo("Email", "email", "email", 120), campo("Teléfono", "telefono", "tel", 30));
  const botones = crear("div", "botones");
  const guardar = crear("button", "boton boton--pequeno", "Guardar cambios");
  guardar.type = "submit";
  const cancelar = crear("button", "boton boton--pequeno boton--secundario", "Cancelar");
  cancelar.type = "button";
  cancelar.dataset.descarta = "";
  cancelar.addEventListener("click", () => { cambiosGuardados(form); form.remove(); });
  botones.append(guardar, cancelar);
  form.append(botones);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    guardar.disabled = true;
    const datos = {
      nombre: form.nombre.value.trim(), relacion: form.relacion.value.trim() || null,
      email: form.email.value.trim() || null, telefono: form.telefono.value.trim() || null,
    };
    const { error } = await bd.from("personas_confianza").update(datos).eq("id", p.id);
    guardar.disabled = false;
    if (error) return mostrarAviso(aviso, traducirError(error), "error");
    cambiosGuardados(form);   // js/app.js
    mostrarAviso(aviso, "Datos de " + datos.nombre + " guardados.");
    cargarPersonas();
  });
  tarjeta.querySelector(".persona__acciones").before(form);
  form.nombre.focus();
}
