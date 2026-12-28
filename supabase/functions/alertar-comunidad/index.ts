// alertar-comunidad: avisa a los miembros de la Comunidad AlertaPatas cuando una mascota entra en modo búsqueda
// (y les da la buena noticia cuando vuelve a casa).
//
// La base de datos la llama sola (ver supabase/10-comunidad-alertapatas.sql) con:
//   { "mascota_id": "...", "tipo": "busqueda" }
//   { "mascota_id": "...", "tipo": "en_casa", "perdida_desde": "..." }
//   { "tipo": "reintentos" }   → lo que falló un momento (SQL 87)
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
import { enviarLote, huella, mejor, porLotes, resultadoPush, type Resultado } from "./envio.ts";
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

type Tipo = "busqueda" | "en_casa";
type Miembro = { id: string; usuario_id: string; por_email: boolean; distancia_km?: number | null; lote: number | null };

// null = no tiene; undefined = no se ha podido consultar
async function emailDeUsuario(id: string): Promise<string | null | undefined> {
  try {
    const { data, error } = await bd.auth.admin.getUserById(id);
    if (error) return error.status === 404 ? null : undefined;
    return data?.user?.email ?? null;
  } catch {
    return undefined;
  }
}

type Correo = { from: string; to: string[]; reply_to: string; subject: string; html: string; text: string; headers?: Record<string, string> };
// Resend acepta como mucho 100 emails por envío
async function mandarCorreos(correos: Correo[], clave: string) {
  const r = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: { Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Content-Type": "application/json", "Idempotency-Key": clave },
    body: JSON.stringify(correos),
    signal: AbortSignal.timeout(15000),
  });
  const texto = await r.text();
  if (!r.ok) console.error("El email de la Comunidad ha fallado:", r.status);
  return { status: r.status, texto };
}

async function anotar(resultados: Map<string, Resultado>, tipo: Tipo) {
  for (const que of ["enviada", "reintento", "fallida"] as Resultado[]) {
    const ids = [...resultados].filter(([, r]) => r === que).map(([id]) => id);
    if (!ids.length) continue;
    const { error } = await bd.rpc("resultado_alerta_comunidad_v2", { p_ids: ids, p_tipo: tipo, p_resultado: que });
    if (error) console.error("No se pudo anotar el resultado:", error.message);   // seguirá pendiente: la clave evita el duplicado
  }
}

async function enviarEmails(miembros: Miembro[], mascota: Mascota) {
  const resultados = new Map<string, Resultado>();
  for (const lote of porLotes(miembros)) {
    const correos: { id: string; correo: Correo }[] = [];
    for (const v of lote) {
      const email = await emailDeUsuario(v.usuario_id);
      if (!email) { resultados.set(v.id, email === null ? "fallida" : "reintento"); continue; }
      const c = prepararCorreo({ tipo: "busqueda", mascota, distanciaKm: v.distancia_km ?? null });
      correos.push({ id: v.id, correo: { from: REMITENTE, to: [email], reply_to: RESPONDER_A, subject: c.asunto, html: c.html, text: c.texto,
        // Enlace de baja estándar: Gmail y Outlook muestran «Cancelar suscripción» en vez de que la gente pulse «Es spam»
        headers: { "List-Unsubscribe": "<mailto:hola@alertapatas.es?subject=Baja%20Comunidad>, <https://alertapatas.es/mi-cuenta#bloque-comunidad>" } } });
    }
    await enviarLote(correos, mandarCorreos, resultados);
  }
  return resultados;
}

// Qué ha pasado con cada persona. «fallida» = no tiene ningún dispositivo que pueda recibirla.
async function mandarNotificaciones(usuarios: string[], preparar: (usuario: string) => { etiqueta: string }, segundos = 6 * 3600) {
  const resultados = new Map<string, Resultado>();
  if (usuarios.length === 0) return resultados;
  const todas = (r: Resultado) => { usuarios.forEach((u) => resultados.set(u, r)); return resultados; };
  if (!VAPID_PUBLICA || !VAPID_PRIVADA) {
    console.error("Faltan los secretos VAPID: no se envían notificaciones");
    return todas("fallida");
  }
  const { data: moviles, error } = await bd.from("suscripciones_push").select("id, usuario_id, endpoint, p256dh, auth").in("usuario_id", usuarios);
  if (error) return todas("reintento");
  const cada = new Map<string, Resultado[]>(usuarios.map((u) => [u, []]));
  const version = Date.now();   // sw.js: una notificación atrasada no tapa la más nueva
  await Promise.all((moviles ?? []).map(async (m) => {
    if (!destinoPushValido(m.endpoint) || !clavesPushValidas(m.p256dh, m.auth)) {   // no podría recibir nada
      await bd.from("suscripciones_push").delete().eq("id", m.id);
      return;
    }
    let estado: number | undefined;
    try {
      const n = preparar(m.usuario_id);
      const r = await webpush.sendNotification(
        { endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } },
        JSON.stringify({ ...n, version }),
        { TTL: segundos, urgency: "high", topic: (await huella(n.etiqueta)).slice(0, 32), timeout: 10000 },
      );
      estado = r.statusCode;
    } catch (e) {
      estado = (e as { statusCode?: number }).statusCode;
      // 404/410 = ese móvil ya no acepta notificaciones (desinstaló la app, etc.)
      if (estado === 404 || estado === 410) await bd.from("suscripciones_push").delete().eq("id", m.id);
      else console.error("Notificación fallida:", estado);
    }
    cada.get(m.usuario_id)!.push(resultadoPush(estado));
  }));
  cada.forEach((r, u) => resultados.set(u, mejor(r)));
  return resultados;
}

// Envía a estos miembros y anota qué ha pasado con cada uno. Devuelve cuántos lo han recibido.
async function repartir(tipo: Tipo, mascotaId: string, mascota: Mascota, miembros: Miembro[]): Promise<string> {
  const porMovil = miembros.filter((v) => !v.por_email), resultados = new Map<string, Resultado>();
  const [emails, recibidas] = await Promise.all([
    enviarEmails(miembros.filter((v) => v.por_email), mascota),
    mandarNotificaciones(porMovil.map((v) => v.usuario_id), (usuario) =>
      prepararNotificacion({ tipo, mascota, distanciaKm: porMovil.find((q) => q.usuario_id === usuario)?.distancia_km ?? null })),
  ]);
  emails.forEach((r, id) => resultados.set(id, r));
  porMovil.forEach((v) => resultados.set(v.id, recibidas.get(v.usuario_id) ?? "fallida"));
  // Si la notificación no ha llegado a ninguno de sus dispositivos, el email es la reserva
  const sinRecibir = tipo === "busqueda" ? porMovil.filter((v) => resultados.get(v.id) !== "enviada") : [];
  if (sinRecibir.length) {
    const { data, error } = await bd.rpc("emails_reserva_comunidad_v2", { p_mascota_id: mascotaId, p_usuarios: sinRecibir.map((v) => v.usuario_id) });
    if (error) console.error("No se pudieron preparar los emails de reserva:", error.message);
    const reserva = ((data ?? []) as { usuario_id: string; lote: number }[]).map((x) => ({ ...sinRecibir.find((v) => v.usuario_id === x.usuario_id)!, por_email: true, lote: x.lote }));
    (await enviarEmails(reserva, mascota)).forEach((r, id) => resultados.set(id, r));
  }
  await anotar(resultados, tipo);
  const cuantos = (que: Resultado) => [...resultados.values()].filter((r) => r === que).length;
  return `Enviadas: ${cuantos("enviada")} · se repetirán: ${cuantos("reintento")} · fallidas: ${cuantos("fallida")}`;
}

const CAMPOS = "id, nombre, especie, codigo_placa, codigo_compartir, perdida_desde, fotos";
type Fila = MascotaFoto & { id: string; nombre: string; especie: string | null; codigo_placa: string; codigo_compartir: string | null };
const datosDe = (m: Fila, tipo: Tipo): Mascota => ({ nombre: m.nombre, especie: m.especie, codigo_placa: m.codigo_compartir || m.codigo_placa,   // enlace sin teléfono (SQL 28)
  foto: tipo === "busqueda" && m.codigo_compartir ? direccionFoto(Deno.env.get("SUPABASE_URL")!, m.codigo_compartir, m) : null });

async function reintentar(): Promise<Response> {
  const { data, error } = await bd.rpc("reintentar_alerta_comunidad_v2");
  if (error) return new Response("Error", { status: 500 });
  const grupos = new Map<string, (Miembro & { tipo: Tipo; mascota_id: string })[]>();
  for (const x of (data ?? []) as (Miembro & { tipo: Tipo; mascota_id: string })[]) grupos.set(x.tipo + x.mascota_id, [...(grupos.get(x.tipo + x.mascota_id) ?? []), x]);
  const partes: string[] = [];
  for (const g of grupos.values()) {
    const { data: m } = await bd.from("mascotas").select(CAMPOS).eq("id", g[0].mascota_id).maybeSingle();
    if (m) partes.push(await repartir(g[0].tipo, g[0].mascota_id, datosDe(m as Fila, g[0].tipo), g));
  }
  return new Response(partes.join("\n") || "Nada que repetir", { status: 200 });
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
    emails.length ? enviarLote(emails.map((email) => ({ id: mascotaId + email, correo: { from: REMITENTE, to: [email], reply_to: RESPONDER_A,
      subject: correo.asunto, html: correo.html, text: correo.texto } })), mandarCorreos) : null,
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
  if (tipo === "reintentos") return await reintentar();
  if (!/^[0-9a-f-]{36}$/i.test(mascota_id || "")) return new Response("Falta mascota_id", { status: 400 });
  if (tipo !== "busqueda" && tipo !== "en_casa") return new Response("Tipo no válido", { status: 400 });

  const { data: mascota } = await bd.from("mascotas")
    .select(CAMPOS).eq("id", mascota_id).maybeSingle();
  if (!mascota) return new Response("Mascota no encontrada", { status: 200 });

  if (tipo === "busqueda" && await avisarRevision(mascota_id!, mascota.nombre))
    return new Response("Pendiente de revisión", { status: 200 });

  // A quién avisar (la base de datos decide y lo apunta)
  const { data: miembros, error } = tipo === "busqueda"
    ? await bd.rpc("preparar_alerta_comunidad_v2", { p_mascota: mascota_id })
    : await bd.rpc("preparar_alerta_en_casa_v2", { p_mascota: mascota_id, p_perdida_desde: perdida_desde });
  if (error) {
    console.error("No se pudo preparar la alerta:", error.message);
    return new Response("Error", { status: 500 });
  }
  if (!miembros || miembros.length === 0) return new Response("Nadie a quien avisar", { status: 200 });

  const lista = (miembros as Partial<Miembro>[]).map((v) => ({ por_email: false, lote: null, ...v }) as Miembro);
  return new Response(await repartir(tipo, mascota_id!, datosDe(mascota as Fila, tipo), lista), { status: 200 });
});
