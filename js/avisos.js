/*
  avisos.js: la lista de "🔔 Avisos" en mi-cuenta.html
    · 📍 Alguien ha encontrado a tu mascota (desde su placa)
    · 👀 Alguien ha escaneado su placa mientras estaba en modo perdida
    · 🚑 Le ha pasado algo a una persona de la que eres "de confianza" (desde su tarjeta)
  (usa "bd", "usuarioId", "aviso" y "crear", de conexion.js, mi-cuenta.js y confianza.js)
*/
let avisos = [];

const TEXTO_AVISO = {
  encontrada: (a) => "📍 Alguien ha encontrado a " + (a.mascotas ? a.mascotas.nombre : "tu mascota"),
  escaneo: (a) => "👀 Han escaneado la placa de " + (a.mascotas ? a.mascotas.nombre : "tu mascota"),
  accidente: (a) => a.propietario_id === usuarioId
    ? "🚑 Alguien ha usado tu tarjeta para avisar a tus personas de confianza"
    : "🚑 A " + (a.propietarios ? a.propietarios.nombre : "un propietario") + " le ha pasado algo. Sus mascotas te necesitan",
};

async function cargarAvisos() {
  const { data, error } = await bd.from("avisos")
    .select("*, mascotas(nombre), propietarios(nombre)")
    .order("creado_en", { ascending: false })
    .limit(30);
  if (error) return; // si aún no se ha ejecutado el SQL 04, simplemente no se ven avisos
  avisos = data || [];
  pintarAvisos();
}

function pintarAvisos() {
  const bloque = document.getElementById("bloque-avisos");
  const lista = document.getElementById("lista-avisos");
  bloque.hidden = avisos.length === 0;
  lista.innerHTML = "";

  avisos.forEach((a) => {
    const tarjeta = crear("article", "aviso-item" + (a.leido ? "" : " aviso-item--nuevo") +
      (a.tipo === "accidente" ? " aviso-item--urgente" : ""));
    tarjeta.append(crear("h3", "", TEXTO_AVISO[a.tipo](a)));
    tarjeta.append(crear("p", "aviso-item__fecha", new Date(a.creado_en).toLocaleString("es-ES",
      { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })));

    if (a.mensaje) tarjeta.append(crear("p", "aviso-item__mensaje", "«" + a.mensaje + "»"));
    if (a.lugar) tarjeta.append(crear("p", "", "📌 " + a.lugar));

    const acciones = crear("div", "persona__acciones");
    if (a.telefono) {
      const llamar = crear("a", "boton boton--pequeno", "📞 Llamar al " + a.telefono);
      llamar.href = "tel:" + a.telefono.replace(/[^\d+]/g, "");
      acciones.append(llamar);
    }
    if (a.latitud !== null && a.longitud !== null) {
      const mapa = crear("a", "boton boton--pequeno boton--secundario", "🗺️ Ver en el mapa");
      mapa.href = "https://www.google.com/maps?q=" + a.latitud + "," + a.longitud;
      mapa.target = "_blank";
      mapa.rel = "noopener";
      acciones.append(mapa);
    }
    // Solo el dueño del aviso puede marcarlo como leído o borrarlo
    if (a.propietario_id === usuarioId) {
      if (!a.leido) {
        const leido = crear("button", "enlace", "Marcar como leído");
        leido.type = "button";
        leido.addEventListener("click", async () => {
          await bd.from("avisos").update({ leido: true }).eq("id", a.id);
          cargarAvisos();
        });
        acciones.append(leido);
      }
      const borrar = crear("button", "enlace enlace--peligro", "Borrar");
      borrar.type = "button";
      borrar.addEventListener("click", async () => {
        await bd.from("avisos").delete().eq("id", a.id);
        cargarAvisos();
      });
      acciones.append(borrar);
    }
    tarjeta.append(acciones);
    lista.append(tarjeta);
  });
}
