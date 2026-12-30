// trabajador.ts: vacía la cola de avisos. No conoce Supabase ni los proveedores: se le pasan
// las operaciones, y así se puede probar sin red.
import { notificacionSolicitud, prepararConfirmacion, prepararCorreoCuenta, prepararMensaje, type Confirmacion, type Contexto, type CorreoCuenta, type Notificacion } from "./mensajes.ts";

export type Reserva = { id: string; lease_id: string; canal: "email" | "push" };
// proveedor: el número que da el servicio al correo. Con él se sabe después si ese envío ha sido rechazado (SQL 85).
export type Resultado = { estado: "aceptada" | "reintento" | "fallida" | "omitida"; motivo?: string; proveedor?: string };
export type Envio = { tema: string; segundos: number };   // lo que se reemplaza en el servicio de notificaciones, y cuánto espera a un móvil apagado
export type Correo = { para: string; asunto: string; html: string; texto: string; clave: string };
export type Operaciones = {
  tomarTurno: () => Promise<boolean>;
  soltarTurno: () => Promise<boolean>;              // true = ha entrado más trabajo
  planificar: () => Promise<number>;
  reservar: () => Promise<Reserva[]>;
  contexto: (r: Reserva) => Promise<Contexto | null>;
  finalizar: (r: Reserva, resultado: Resultado) => Promise<boolean>;
  confirmaciones: () => Promise<Confirmacion[]>;
  finalizarConfirmacion: (id: string, estado: "aceptada" | "fallida") => Promise<void>;
  correosCuenta: () => Promise<CorreoCuenta[]>;
  finalizarCorreoCuenta: (id: string, estado: "aceptada" | "fallida") => Promise<void>;
  enviarEmail: (c: Correo) => Promise<Resultado>;
  enviarPush: (movil: NonNullable<Contexto["movil"]>, n: Notificacion, envio: Envio) => Promise<Resultado>;
  esperar: (ms: number) => Promise<void>;
  ahora: () => number;
};

const TIEMPO_MAXIMO = 50_000;      // después sigue la siguiente llamada (hay una por minuto)
const ENTRE_EMAILS = 150;          // el proveedor admite 10 por segundo para toda la cuenta

export function resultadoEmail(status: number): Resultado {
  if (status >= 200 && status < 300) return { estado: "aceptada" };
  // 401 y 403 son de nuestra clave o dominio, no de la dirección: se reintenta más despacio (SQL 73).
  if (status === 401 || status === 403) return { estado: "reintento", motivo: "configuracion" };
  if ([408, 409, 425, 429].includes(status) || status >= 500) return { estado: "reintento", motivo: "temporal" };
  return { estado: "fallida", motivo: "rechazo" };
}
export function resultadoPush(status: number): Resultado {
  if (status >= 200 && status < 300) return { estado: "aceptada" };
  if (status === 404 || status === 410) return { estado: "fallida", motivo: "dispositivo_retirado" };
  // Nuestras claves de notificaciones no valen o la hora está mal: el móvil no tiene la culpa.
  if (status === 401 || status === 403) return { estado: "reintento", motivo: "configuracion" };
  if ([408, 425, 429].includes(status) || status >= 500) return { estado: "reintento", motivo: "temporal" };
  return { estado: "fallida", motivo: "rechazo" };
}

// Si el proveedor recibió el email pero se perdió su respuesta, la misma clave evita mandarlo dos veces.
// Si entre medias cambia el contenido o la dirección, cambia la clave y el aviso sale actualizado.
async function claveDeEnvio(entrega: string, partes: string[]): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(partes)));
  return "ap/" + entrega + "/" + Array.from(new Uint8Array(b).slice(0, 12), (n) => n.toString(16).padStart(2, "0")).join("");
}

export async function procesarReserva(r: Reserva, op: Operaciones): Promise<Resultado["estado"] | "sin_confirmar"> {
  let resultado: Resultado;
  try {
    const c = await op.contexto(r);
    if (!c || c.entrega !== r.id || c.canal !== r.canal) resultado = { estado: "omitida", motivo: "ya_no_vigente" };
    else {
      const m = prepararMensaje(c);
      if (c.canal === "push") resultado = await op.enviarPush(c.movil!, { ...m.notificacion, etiqueta: c.grupo, version: c.version }, { tema: c.grupo + "/" + c.version, segundos: c.segundos });
      else resultado = await op.enviarEmail({ para: c.email!, asunto: m.asunto, html: m.html, texto: m.texto, clave: await claveDeEnvio(c.entrega, [c.email!, m.asunto, m.html]) });
    }
  } catch (e) {
    console.error("Entrega", r.id, e instanceof Error ? e.message : "error");
    resultado = { estado: "reintento", motivo: "temporal" };
  }
  // Si no se puede anotar el resultado no se repite aquí: la reserva caduca y se recupera sola.
  try { return await op.finalizar(r, resultado) ? resultado.estado : "sin_confirmar"; }
  catch { return "sin_confirmar"; }
}

export async function vaciarCola(op: Operaciones) {
  const resumen = { turno: true, planificados: 0, aceptada: 0, reintento: 0, fallida: 0, omitida: 0, sin_confirmar: 0, confirmaciones: 0 };
  const fin = op.ahora() + TIEMPO_MAXIMO;
  let seguir = true;
  while (seguir) {
    if (!await op.tomarTurno()) return { ...resumen, turno: resumen.planificados + resumen.aceptada > 0 };
    try {
      while (op.ahora() < fin && await op.tomarTurno()) {
        resumen.planificados += await op.planificar();
        const reservas = await op.reservar();
        const confirmaciones = reservas.length ? [] : await op.confirmaciones();
        const correosCuenta = reservas.length || confirmaciones.length ? [] : await op.correosCuenta();
        if (!reservas.length && !confirmaciones.length && !correosCuenta.length) break;
        // Notificaciones a la vez; emails espaciados. Ninguno espera a que termine el anterior.
        const enCurso: Promise<void>[] = [];
        for (const r of reservas.filter((x) => x.canal === "push")) {
          enCurso.push(procesarReserva(r, op).then((e) => { resumen[e]++; }));
        }
        for (const r of reservas.filter((x) => x.canal === "email")) {
          enCurso.push(procesarReserva(r, op).then((e) => { resumen[e]++; }));
          await op.esperar(ENTRE_EMAILS);
        }
        // Una solicitud va también al móvil. Se intenta una vez: si falla, queda el email y la ve al entrar.
        for (const c of correosCuenta) for (const movil of c.moviles ?? []) {
          enCurso.push(op.enviarPush(movil, notificacionSolicitud(c), { tema: "solicitud/" + c.id, segundos: 86400 }).then(() => {}, () => {}));
        }
        // Sin una dirección que funcione, la notificación es todo lo que se puede enviar
        for (const c of correosCuenta.filter((x) => !x.email)) enCurso.push(op.finalizarCorreoCuenta(c.id, "aceptada").catch(() => {}));
        for (const [c, m, clave, finalizar] of [
          ...confirmaciones.map((c) => [c, prepararConfirmacion(c), "ap/confirmar/", op.finalizarConfirmacion] as const),
          ...correosCuenta.filter((c) => c.email).map((c) => [c, prepararCorreoCuenta(c), "ap/cuenta/", op.finalizarCorreoCuenta] as const),
        ]) {
          enCurso.push(op.enviarEmail({ para: c.email!, ...m, clave: clave + c.id })
            .then(async (x) => {
              if (x.estado === "aceptada" || x.estado === "fallida") await finalizar(c.id, x.estado);
              if (x.estado === "aceptada") resumen.confirmaciones++;
            }).catch(() => { /* se reintenta: sigue pendiente */ }));
          await op.esperar(ENTRE_EMAILS);
        }
        await Promise.all(enCurso);
      }
    } finally {
      const queda = await op.soltarTurno();
      seguir = queda && op.ahora() < fin;
    }
  }
  return resumen;
}
