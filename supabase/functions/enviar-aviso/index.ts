// enviar-aviso: manda por email (con Resend) y como notificación al móvil (web push)
// cada aviso nuevo de una placa o una tarjeta.
//
// La base de datos la llama sola al crearse un aviso (ver supabase/09-avisos-por-email.sql),
// enviando { "aviso_id": "..." }. No hace falta iniciar sesión para llamarla, pero:
//   - solo envía avisos de los últimos 10 minutos
//   - cada aviso se envía UNA sola vez (se marca "enviado_en" antes de enviar)
// así que llamarla a mano no sirve para mandar correos de más.
//
// Secretos (en Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY  → la clave de Resend (la pone Jon, nunca en el código)
//   VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY → las de las notificaciones (ya están, las usa
//                                           también alertar-comunidad)
//   SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya vienen puestos por Supabase.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { prepararCorreo } from "./correo.ts";
import { prepararCorreoConfianza } from "./correo-confianza.ts";
import { prepararNotificacion } from "./notificacion.ts";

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

type Destinatario = { email: string | null; usuarioId: string | null; paraPropietario: boolean };

// Manda la notificación a todos los móviles donde cada persona activó las notificaciones.
// Si falla, no pasa nada grave: el email sale igual.
async function enviarNotificaciones(destinatarios: Destinatario[], crear: (d: Destinatario) => object) {
  const conCuenta = destinatarios.filter((d) => d.usuarioId);
  if (conCuenta.length === 0) return 0;
  if (!VAPID_PUBLICA || !VAPID_PRIVADA) {
    console.error("Faltan los secretos VAPID: no se envían notificaciones");
    return 0;
  }
  const { data: moviles } = await bd.from("suscripciones_push")
    .select("id, usuario_id, endpoint, p256dh, auth")
    .in("usuario_id", conCuenta.map((d) => d.usuarioId));
  let enviadas = 0;
  await Promise.all((moviles ?? []).map(async (m) => {
    const d = conCuenta.find((x) => x.usuarioId === m.usuario_id)!;
    try {
      await webpush.sendNotification(
        { endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } },
        JSON.stringify(crear(d)),
        { TTL: 24 * 3600, urgency: "high" },
      );
      enviadas++;
    } catch (e) {
      const estado = (e as { statusCode?: number }).statusCode;
      // 404/410 = ese móvil ya no acepta notificaciones (desinstaló la app, etc.)
      if (estado === 404 || estado === 410) await bd.from("suscripciones_push").delete().eq("id", m.id);
      else console.error("Notificación fallida:", estado, (e as Error).message);
    }
  }));
  return enviadas;
}

async function emailDeUsuario(id: string | null): Promise<string | null> {
  if (!id) return null;
  try {
    const { data } = await bd.auth.admin.getUserById(id);
    return data?.user?.email ?? null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Solo POST", { status: 405 });
  let avisoId = "";
  try { avisoId = (await req.json()).aviso_id; } catch { /* cuerpo vacío o mal formado */ }
  if (!/^[0-9a-f-]{36}$/i.test(avisoId || "")) return new Response("Falta aviso_id", { status: 400 });

  // 1. "Reservamos" el aviso: si ya se envió o es antiguo, no hacemos nada
  const hace10min = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: aviso, error } = await bd.from("avisos")
    .update({ enviado_en: new Date().toISOString() })
    .eq("id", avisoId).is("enviado_en", null).gt("creado_en", hace10min)
    .in("tipo", ["encontrada", "accidente", "confianza_baja"])
    .select("*").maybeSingle();
  if (error) {
    console.error("No se pudo leer el aviso:", error.message);
    return new Response("Error al leer el aviso", { status: 500 });
  }
  if (!aviso) return new Response("Nada que enviar", { status: 200 });

  // 2. Datos para el email
  const [{ data: propietario }, { data: mascota }] = await Promise.all([
    bd.from("propietarios").select("nombre").eq("id", aviso.propietario_id).maybeSingle(),
    aviso.mascota_id
      ? bd.from("mascotas").select("nombre, modo_perdida").eq("id", aviso.mascota_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  // 3. A quién: siempre al propietario. A sus contactos de confianza (que ya aceptaron):
  //    si es un accidente (las que cuidan alguna de sus mascotas), o si han encontrado a una
  //    mascota que está en modo búsqueda (solo las que cuidan de ESA mascota, SQL 11).
  //    "Ya no puedo cuidar de…" (confianza_baja) es solo para el propietario.
  const destinatarios: Destinatario[] = [
    { email: await emailDeUsuario(aviso.propietario_id), usuarioId: aviso.propietario_id, paraPropietario: true },
  ];

  if (aviso.tipo === "accidente" || (aviso.tipo === "encontrada" && mascota?.modo_perdida)) {
    let consulta = bd.from("personas_confianza")
      .select("email, usuario_id, confianza_mascotas!inner(mascota_id)")
      .eq("propietario_id", aviso.propietario_id).eq("estado", "aceptada");
    if (aviso.tipo === "encontrada") consulta = consulta.eq("confianza_mascotas.mascota_id", aviso.mascota_id);
    const { data: personas } = await consulta;
    for (const p of personas ?? []) {
      const email = (await emailDeUsuario(p.usuario_id)) || p.email;
      const repetida = destinatarios.some((d) =>
        (p.usuario_id && d.usuarioId === p.usuario_id) ||
        (email && d.email && d.email.toLowerCase() === email.toLowerCase()));
      if (!repetida) destinatarios.push({ email, usuarioId: p.usuario_id ?? null, paraPropietario: false });
    }
  }

  // 4. Notificación en el móvil (a la vez que los emails; si fallan los emails no se repite,
  //    y aunque se repitiera, la etiqueta "aviso-…" hace que el móvil enseñe solo una)
  const notificaciones = enviarNotificaciones(destinatarios, (d) => prepararNotificacion({
    aviso, mascota: mascota?.nombre ?? null, propietario: propietario?.nombre ?? null, paraPropietario: d.paraPropietario,
  }));

  // 5. Un email para cada persona (así nadie ve el email de los demás)
  const conEmail = destinatarios.filter((d): d is Destinatario & { email: string } => !!d.email);
  if (conEmail.length === 0) return new Response("Móviles: " + (await notificaciones), { status: 200 });
  const correos = conEmail.map((d) => {
    const c = aviso.tipo === "confianza_baja"
      ? prepararCorreoConfianza(aviso.mensaje, mascota?.nombre ?? null)
      : prepararCorreo({
        aviso, mascota: mascota?.nombre ?? null, propietario: propietario?.nombre ?? null,
        paraPropietario: d.paraPropietario,
      });
    return { from: REMITENTE, to: [d.email], reply_to: RESPONDER_A, subject: c.asunto, html: c.html, text: c.texto };
  });
  const respuesta = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: { Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify(correos),
  });

  if (!respuesta.ok) {
    // Si Resend falla, dejamos el aviso como "no enviado" para poder reintentarlo
    await bd.from("avisos").update({ enviado_en: null }).eq("id", avisoId);
    console.error("Resend ha fallado:", respuesta.status, await respuesta.text());
    await notificaciones;
    return new Response("Error al enviar", { status: 502 });
  }
  return new Response("Emails: " + correos.length + " · móviles: " + (await notificaciones), { status: 200 });
});
