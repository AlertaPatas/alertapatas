// alertar-comunidad: avisa a los miembros de la Comunidad AlertaPatas cuando una mascota entra en modo búsqueda
// (y les da la buena noticia cuando vuelve a casa).
//
// La base de datos la llama sola (ver supabase/10-comunidad-alertapatas.sql) con:
//   { "mascota_id": "...", "tipo": "busqueda" }
//   { "mascota_id": "...", "tipo": "en_casa", "perdida_desde": "..." }
// No hace falta iniciar sesión para llamarla, pero llamarla a mano no sirve para
// mandar alertas de más: la base de datos apunta a quién se ha avisado y nunca
// avisa dos veces de la misma búsqueda (ni más de 5 veces al día a nadie).
//
// Secretos (en Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY     → ya está (la usa también procesar-avisos)
//   VAPID_PUBLIC_KEY   → clave pública de las notificaciones (también está en js/comunidad.js)
//   VAPID_PRIVATE_KEY  → clave privada de las notificaciones (NUNCA en el código)

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { clavesPushValidas, destinoPushValido } from "./clave-push.ts";
import { prepararCorreo, prepararNotificacion, prepararRevision, type Mascota } from "./correo.ts";
import { direccionFoto, queEnsenar, type MascotaFoto } from "./foto.ts";
import { WEB } from "./plantilla.ts";

const REMITENTE = "AlertaPatas <alertas@alertapatas.es>";
const RESPONDER_A = "hola@alertapatas.es";

const bd = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const VAPID_PUBLICA = Deno.env.get("VAPID_PUBLIC_KEY");
const VAPID_PRIVADA = Deno.env.get("VAPID_PRIVATE_KEY");
if (VAPID_PUBLICA && VAPID_PRIVADA) {
  webpush.setVapidDetails("mailto:alertas@alertapatas.es", VAPID_PUBLICA, VAPID_PRIVADA);
}

type Miembro = { usuario_id: string; por_email: boolean; por_movil: boolean; distancia_km?: number | null };

async function emailDeUsuario(id: string): Promise<string | null> {
  try {
    const { data } = await bd.auth.admin.getUserById(id);
    return data?.user?.email ?? null;
  } catch {
    return null;
  }
}

type Correo = { from: string; to: string[]; reply_to: string; subject: string; html: string; text: string; headers?: Record<string, string> };
async function mandarCorreos(correos: Correo[]) {
  // Resend acepta como mucho 100 emails por envío
  for (let i = 0; i < correos.length; i += 100) {
    const r = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Content-Type": "application/json" },
      body: JSON.stringify(correos.slice(i, i + 100)),
    });
    if (!r.ok) console.error("Resend ha fallado:", r.status, await r.text());
  }
}

async function enviarEmails(miembros: Miembro[], mascota: Mascota, tipo: "busqueda" | "en_casa") {
  const correos: Correo[] = [];
  for (const v of miembros.filter((v) => v.por_email)) {
    const email = await emailDeUsuario(v.usuario_id);
    if (!email) continue;
    const c = prepararCorreo({ tipo, mascota, distanciaKm: v.distancia_km ?? null });
    correos.push({ from: REMITENTE, to: [email], reply_to: RESPONDER_A, subject: c.asunto, html: c.html, text: c.texto,
      // Enlace de baja estándar: Gmail y Outlook muestran «Cancelar suscripción» en vez de que la gente pulse «Es spam»
      headers: { "List-Unsubscribe": "<mailto:hola@alertapatas.es?subject=Baja%20Comunidad>, <https://alertapatas.es/mi-cuenta#bloque-comunidad>" } });
  }
  await mandarCorreos(correos);
  return correos.length;
}

async function enviarNotificaciones(miembros: Miembro[], mascota: Mascota, tipo: "busqueda" | "en_casa") {
  const quienes = miembros.filter((v) => v.por_movil);
  return await mandarNotificaciones(quienes.map((v) => v.usuario_id), (usuario) =>
    prepararNotificacion({ tipo, mascota, distanciaKm: quienes.find((q) => q.usuario_id === usuario)?.distancia_km ?? null }));
}

async function mandarNotificaciones(usuarios: string[], preparar: (usuario: string) => unknown) {
  const recibidas = new Set<string>();   // usuarios a los que ha llegado al menos a un dispositivo
  if (usuarios.length === 0) return recibidas;
  if (!VAPID_PUBLICA || !VAPID_PRIVADA) {
    console.error("Faltan los secretos VAPID: no se envían notificaciones");
    return recibidas;
  }
  const { data: moviles } = await bd.from("suscripciones_push")
    .select("id, usuario_id, endpoint, p256dh, auth")
    .in("usuario_id", usuarios);
  await Promise.all((moviles ?? []).map(async (m) => {
    if (!destinoPushValido(m.endpoint) || !clavesPushValidas(m.p256dh, m.auth)) {   // no podría recibir nada
      await bd.from("suscripciones_push").delete().eq("id", m.id);
      return;
    }
    try {
      await webpush.sendNotification(
        { endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } },
        JSON.stringify(preparar(m.usuario_id)),
        { TTL: 6 * 3600, urgency: "high" },
      );
      recibidas.add(m.usuario_id);
    } catch (e) {
      const estado = (e as { statusCode?: number }).statusCode;
      // 404/410 = ese móvil ya no acepta notificaciones (desinstaló la app, etc.)
      if (estado === 404 || estado === 410) await bd.from("suscripciones_push").delete().eq("id", m.id);
      else console.error("Notificación fallida:", estado, (e as Error).message);
    }
  }));
  return recibidas;
}

// Si la cuenta ha llegado a su límite (SQL 70), la alerta espera: se avisa a la administración, una vez.
async function avisarRevision(mascotaId: string, nombre: string): Promise<boolean> {
  const { data, error } = await bd.rpc("preparar_revision_comunidad_v2", { p_mascota_id: mascotaId });
  if (error) console.error("No se pudo comprobar la revisión:", error.message);
  const usuarios = ((data ?? []) as { usuario_id: string }[]).map((a) => a.usuario_id);
  if (usuarios.length === 0) return false;
  const { notificacion, correo } = prepararRevision(nombre);
  const emails = (await Promise.all(usuarios.map(emailDeUsuario))).filter((e): e is string => !!e);
  await Promise.all([
    mandarCorreos(emails.map((email) => ({ from: REMITENTE, to: [email], reply_to: RESPONDER_A,
      subject: correo.asunto, html: correo.html, text: correo.texto }))),
    mandarNotificaciones(usuarios, () => notificacion),
  ]);
  return true;
}

// La foto de un email ya enviado: la de verdad mientras dura la búsqueda y, después, un dibujo.
async function servirFoto(url: URL): Promise<Response> {
  const codigo = url.searchParams.get("foto") ?? "", busqueda = Number(url.searchParams.get("b"));
  const sinGuardar = { "Cache-Control": "no-store, max-age=0", "X-Robots-Tag": "noindex" };
  if (!/^[A-Za-z0-9]{1,16}$/.test(codigo) || !Number.isSafeInteger(busqueda) || busqueda <= 0) return new Response("No encontrada", { status: 404 });
  const { data, error } = await bd.from("mascotas").select("id, modo_perdida, perdida_desde, difusion_bloqueada_en, fotos").eq("codigo_compartir", codigo).maybeSingle();
  if (error) return new Response("Inténtalo de nuevo", { status: 503, headers: sinGuardar });
  let volvio = false;
  if (data && !data.modo_perdida) {
    const { data: avisadas } = await bd.from("alertas_comunidad").select("perdida_desde").eq("mascota_id", data.id).not("en_casa_en", "is", null)
      .order("en_casa_en", { ascending: false }).limit(1000);
    volvio = (avisadas ?? []).some((a) => Date.parse(a.perdida_desde) === busqueda);
  }
  const que = queEnsenar(data as MascotaFoto | null, busqueda, volvio);
  if ("ruta" in que) {
    const { data: foto } = await bd.storage.from("fotos-mascotas").download(que.ruta);
    if (foto) return new Response(foto, { headers: { ...sinGuardar, "Content-Type": foto.type || "image/jpeg", "X-Content-Type-Options": "nosniff" } });
    return new Response("Inténtalo de nuevo", { status: 503, headers: sinGuardar });
  }
  return new Response(null, { status: 302, headers: { ...sinGuardar, Location: WEB + que.dibujo } });
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (req.method === "GET" && url.searchParams.has("foto")) return await servirFoto(url);
  if (req.method !== "POST") return new Response("Solo POST", { status: 405 });
  let cuerpo: { mascota_id?: string; tipo?: string; perdida_desde?: string } = {};
  try { cuerpo = await req.json(); } catch { /* cuerpo vacío */ }
  const { mascota_id, tipo, perdida_desde } = cuerpo;
  if (!/^[0-9a-f-]{36}$/i.test(mascota_id || "")) return new Response("Falta mascota_id", { status: 400 });
  if (tipo !== "busqueda" && tipo !== "en_casa") return new Response("Tipo no válido", { status: 400 });

  const { data: mascota } = await bd.from("mascotas")
    .select("nombre, especie, codigo_placa, codigo_compartir, perdida_desde, fotos").eq("id", mascota_id).maybeSingle();
  if (!mascota) return new Response("Mascota no encontrada", { status: 200 });

  if (tipo === "busqueda" && await avisarRevision(mascota_id!, mascota.nombre))
    return new Response("Pendiente de revisión", { status: 200 });

  // A quién avisar (la base de datos decide y lo apunta)
  const { data: miembros, error } = tipo === "busqueda"
    ? await bd.rpc("preparar_alerta_comunidad", { p_mascota_id: mascota_id })
    : await bd.rpc("preparar_alerta_en_casa", { p_mascota_id: mascota_id, p_perdida_desde: perdida_desde });
  if (error) {
    console.error("No se pudo preparar la alerta:", error.message);
    return new Response("Error", { status: 500 });
  }
  if (!miembros || miembros.length === 0) return new Response("Nadie a quien avisar", { status: 200 });

  const datosMascota: Mascota = { nombre: mascota.nombre, especie: mascota.especie, codigo_placa: mascota.codigo_compartir || mascota.codigo_placa,
    foto: tipo === "busqueda" && mascota.codigo_compartir ? direccionFoto(Deno.env.get("SUPABASE_URL")!, mascota.codigo_compartir, mascota) : null };   // enlace sin teléfono (SQL 28)
  // La base de datos decide para cada miembro notificación o email, nunca las dos cosas (SQL 70)
  const [emails, recibidas] = await Promise.all([
    enviarEmails(miembros, datosMascota, tipo),
    enviarNotificaciones(miembros, datosMascota, tipo),
  ]);
  // Si la notificación no ha llegado a ninguno de sus dispositivos, el email es la reserva
  let reserva = 0;
  const sinRecibir = (miembros as Miembro[]).filter((v) => v.por_movil && !recibidas.has(v.usuario_id)).map((v) => v.usuario_id);
  if (tipo === "busqueda" && sinRecibir.length) {
    const { data, error: fallo } = await bd.rpc("emails_reserva_comunidad_v2", { p_mascota_id: mascota_id, p_usuarios: sinRecibir });
    if (fallo) console.error("No se pudieron preparar los emails de reserva:", fallo.message);
    const pendientes = ((data ?? []) as Miembro[]).map((v) => ({ ...v, por_email: true, por_movil: false }));
    reserva = await enviarEmails(pendientes, datosMascota, tipo);
  }
  return new Response(`Miembros: ${miembros.length} · emails: ${emails + reserva} · con notificación: ${recibidas.size}`, { status: 200 });
});
