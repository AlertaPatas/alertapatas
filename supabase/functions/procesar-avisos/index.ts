// procesar-avisos: envía por email (Resend) y como notificación al móvil (web push) lo que hay en la cola.
//
// La llama la base de datos (SQL 67): en cuanto se apunta un aviso y, por si acaso, cada minuto.
// Se despliega con verify_jwt = false: solo responde a quien trae el secreto que guarda la base de datos.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY                         → la clave de Resend
//   VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY   → las de las notificaciones
//   SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya vienen puestos por Supabase.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { clavesPushValidas, destinoPushValido } from "./clave-push.ts";
import { resultadoEmail, resultadoPush, vaciarCola, type Correo, type Envio, type Reserva, type Resultado } from "./trabajador.ts";
import type { Confirmacion, Contexto, CorreoCuenta, Notificacion } from "./mensajes.ts";

const REMITENTE = "AlertaPatas <alertas@alertapatas.es>";
const RESPONDER_A = "hola@alertapatas.es";
const RESEND = "https://api.resend.com/emails";

const bd = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
async function rpc<T>(nombre: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await bd.rpc(nombre, args);
  if (error) throw Error(nombre + ": " + error.code);
  return data as T;
}

// En los registros nunca se escriben direcciones, enlaces personales ni contenidos.
async function enviarEmail(c: Correo): Promise<Resultado> {
  const clave = Deno.env.get("RESEND_API_KEY");
  if (!clave) { console.error("Falta RESEND_API_KEY"); return { estado: "reintento", motivo: "configuracion" }; }
  try {
    const r = await fetch(RESEND, {
      method: "POST", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: "Bearer " + clave, "Content-Type": "application/json", "Idempotency-Key": c.clave },
      body: JSON.stringify({ from: REMITENTE, to: [c.para], reply_to: RESPONDER_A, subject: c.asunto, html: c.html, text: c.texto }),
    });
    if (!r.ok) { await r.body?.cancel(); console.error("Resend:", r.status); return resultadoEmail(r.status); }
    // El correo ya ha salido: si no se puede leer su número, no se repite
    const id = await r.json().then((x) => x?.id, () => null);
    return { ...resultadoEmail(r.status), proveedor: typeof id === "string" ? id : undefined };
  } catch { return { estado: "reintento", motivo: "timeout" }; }
}

async function enviarPush(movil: NonNullable<Contexto["movil"]>, n: Notificacion, envio: Envio): Promise<Resultado> {
  if (!destinoPushValido(movil.endpoint)) return { estado: "fallida", motivo: "rechazo" };
  if (!clavesPushValidas(movil.p256dh, movil.auth)) return { estado: "fallida", motivo: "dispositivo_retirado" };
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY"), privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) { console.error("Faltan las claves VAPID"); return { estado: "reintento", motivo: "configuracion" }; }
  try {
    // Un tema por paso: si la apertura entra después del cierre, a un móvil apagado no se lo quita. El orden lo pone sw.js con la versión
    const tema = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(envio.tema)));
    const r = await webpush.sendNotification(
      { endpoint: movil.endpoint, keys: { p256dh: movil.p256dh, auth: movil.auth } }, JSON.stringify(n), {
        // Hasta un día: si el móvil está apagado o sin cobertura, la recibe al volver.
        TTL: envio.segundos, urgency: "high", timeout: 10_000, topic: Array.from(tema.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join(""),
        vapidDetails: { subject: "mailto:alertas@alertapatas.es", publicKey, privateKey },
      });
    return resultadoPush(r.statusCode);
  } catch (e) {
    const estado = (e as { statusCode?: number }).statusCode;
    if (typeof estado !== "number") return { estado: "reintento", motivo: "timeout" };
    console.error("Notificación:", estado);
    return resultadoPush(estado);
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Solo POST", { status: 405 });
  const secreto = req.headers.get("x-ap-trabajador");
  try {
    if (!secreto || !await rpc<boolean>("comprobar_trabajador_v2", { p_secreto: secreto })) return new Response("Sin autorización", { status: 401 });
    const yo = { p_trabajador: crypto.randomUUID() };
    const resumen = await vaciarCola({
      tomarTurno: () => rpc<boolean>("tomar_turno_avisos_v2", yo),
      soltarTurno: () => rpc<boolean>("soltar_turno_avisos_v2", yo),
      planificar: () => rpc<number>("planificar_pendientes_v2", { p_limite: 50 }),
      reservar: () => rpc<Reserva[]>("reservar_entregas_v2", { p_limite: 20 }),
      contexto: (r) => rpc<Contexto | null>("contexto_envio_v2", { p_entrega: r.id, p_lease: r.lease_id }),
      finalizar: (r, x) => rpc<boolean>("terminar_envio_v2", { p_id: r.id, p_lease: r.lease_id, p_resultado: x.estado, p_motivo: x.motivo ?? null, p_proveedor: x.proveedor ?? null }),
      confirmaciones: () => rpc<Confirmacion[]>("reservar_confirmaciones_v2", { p_limite: 10 }),
      finalizarConfirmacion: (id, estado) => rpc<void>("finalizar_confirmacion_v2", { p_id: id, p_resultado: estado }),
      correosCuenta: () => rpc<CorreoCuenta[]>("reservar_correos_cuenta_v2", { p_limite: 10, p_solicitudes: true }),
      finalizarCorreoCuenta: (id, estado) => rpc<void>("finalizar_correo_cuenta_v2", { p_id: id, p_resultado: estado }),
      enviarEmail, enviarPush,
      esperar: (ms) => new Promise((ok) => setTimeout(ok, ms)),
      ahora: () => Date.now(),
    });
    return Response.json(resumen);
  } catch (e) {
    console.error("procesar-avisos:", e instanceof Error ? e.message : "error");
    return new Response("No se pudo completar", { status: 503 });
  }
});
