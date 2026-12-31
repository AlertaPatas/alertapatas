// notificacion.ts: prepara la notificación del móvil de un aviso (título + texto corto). No envía nada.
// La enseña sw.js. Tocarla abre las Alertas de «Mi cuenta».

import { type Busca, piezaEscaneada } from "./correo.ts";

type Datos = {
  aviso: { id: string; tipo: string; mensaje: string | null; lugar: string | null; telefono?: string | null; casa?: string | null; pieza?: string | null; pieza_nombre?: string | null };
  mascota: string | null;        // nombre de la mascota
  propietario: string | null;    // nombre del propietario
  paraPropietario: boolean;      // true = para el dueño; false = contacto de confianza
  busca?: Busca | null;          // quién lleva la búsqueda, si la empezó un contacto (SQL 91)
};

const corto = (texto: string, max: number) => (texto.length > max ? texto.slice(0, max - 1) + "…" : texto);

export function prepararNotificacion({ aviso, mascota, propietario, paraPropietario, busca }: Datos) {
  const nombre = mascota || "tu mascota";
  const dueno = propietario || "Alguien";
  const quienBusca = busca ? busca.nombre || "Su contacto de confianza" : null;
  let titulo: string, cuerpo: string;

  if (aviso.tipo === "objeto_encontrado") {
    if (!paraPropietario) throw new Error("Un objeto encontrado es privado del propietario");
    titulo = "Han encontrado un objeto tuyo";
    cuerpo = "Consulta el aviso en AlertaPatas para contactar con quien lo encontró.";
  } else if (aviso.tipo === "accidente") {
    titulo = paraPropietario ? "🚑 Alguien ha usado " + piezaEscaneada(aviso) : "🚑 " + dueno + " necesita tu ayuda";
    cuerpo = paraPropietario
      ? "Estamos avisando a tus contactos de confianza. Si ha sido un error o estás bien, toca y pulsa «Estoy bien, yo me ocupo»."
      : "Sus mascotas pueden necesitar que alguien las cuide. Toca para ver la alerta.";
  } else if (aviso.tipo === "casa") {
    titulo = paraPropietario ? "🚨 Han escaneado el cartel de " + (aviso.casa ? "«" + aviso.casa + "»" : "tu casa")
      : "🚨 Emergencia en casa de " + dueno + (aviso.casa ? " («" + aviso.casa + "»)" : "");
    cuerpo = aviso.mensaje || "Toca para ver la alerta.";
  } else if (aviso.tipo === "escaneo") {   // solo mientras se busca (SQL 90)
    titulo = "👀 Han escaneado la placa de " + nombre;
    cuerpo = "Puede que alguien esté con " + nombre + " ahora mismo. Si te deja un mensaje, te avisaremos.";
  } else if (aviso.tipo === "perdida") {
    titulo = "🚨 " + nombre + " se ha perdido";
    cuerpo = quienBusca ? quienBusca + ", que cuida de " + nombre + ", lleva la búsqueda. Toca para ver la alerta."
      : paraPropietario ? "Sus contactos de confianza ya lo saben." : dueno + " está buscando a " + nombre + ". Toca para ver la alerta.";
  } else if (aviso.tipo === "en_casa") {
    titulo = "🏠 " + nombre + " ya está en casa";
    cuerpo = busca?.cerrada && paraPropietario ? quienBusca + " ha finalizado la búsqueda."
      : paraPropietario ? "Sus contactos de confianza ya lo saben." : "Ya no hace falta que sigas buscando. Gracias por estar ahí.";
  } else if (aviso.tipo === "busqueda_quitada") {
    titulo = "Ya no se busca a " + nombre;
    cuerpo = (busca?.cerrada ? quienBusca : dueno) + " ha finalizado la búsqueda. Ya no hace falta que sigas buscando.";
  } else if (aviso.tipo === "traspaso_mascota") {
    titulo = "Ha cambiado la titularidad de " + nombre;
    cuerpo = "La ficha se conserva. Revisa sus contactos de confianza y la configuración de su placa.";
  } else if (aviso.tipo === "confianza_baja") {
    titulo = "🤝 " + (aviso.mensaje || "Un contacto de confianza") + " no puede cuidar de " + nombre;
    cuerpo = "Toca para elegir a otra persona.";
  } else {
    titulo = paraPropietario || busca?.soy_yo
      ? "📍 ¡Alguien ha encontrado a " + nombre + "!"
      : "📍 Han encontrado a " + nombre + ", la mascota de " + dueno;
    cuerpo = aviso.mensaje || (aviso.lugar ? "Dónde: " + aviso.lugar : "Toca para ver la alerta.");
    // Su móvil, delante: al tocar, en Alertas están los botones de llamar y WhatsApp
    if (aviso.telefono && busca && paraPropietario) cuerpo = quienBusca + " lleva la búsqueda y también tiene este aviso. Móvil: " + aviso.telefono + ".";
    else if (aviso.telefono) cuerpo = "Te ha dejado su móvil: " + aviso.telefono + ". " + (aviso.mensaje || "Toca para llamar o escribir.");
  }

  return {
    titulo: corto(titulo, 90),
    cuerpo: corto(cuerpo, 160),
    url: aviso.tipo === "accidente" && paraPropietario ? "/mi-cuenta.html#alerta-activa" : "/mi-cuenta.html#bloque-avisos",
    etiqueta: "aviso-" + aviso.id,   // trabajador.ts pone la del grupo, la misma que usa js/avisos.js
  };
}
