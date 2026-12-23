// V2: do not deploy against the production project or enable delivery by accident.
if (Deno.env.get("SUPABASE_URL") !== "https://cvuveafeczdcgclzkqoy.supabase.co") {
  throw new Error("Proyecto V2 incorrecto");
}
// enviar-aviso: manda por email (con Resend) y como notificación al móvil (web push)
// cada aviso nuevo de una placa o una tarjeta.
//
// La base de datos la llama sola al crearse un aviso (ver supabase/09-avisos-por-email.sql),
// enviando { "aviso_id": "..." }. No hace falta iniciar sesión para llamarla, pero:
//   - solo envía avisos de los últimos 10 minutos
//   - cada aviso se envía UNA sola vez (se marca "enviado_en" antes de enviar)
// así que llamarla a mano no sirve para mandar correos de más.
//
// AVISO EN CADENA (SQL 19): la alerta de la tarjeta («accidente») ya no va a todos los contactos
// a la vez. La base de datos llama además con:
//   { "cadena_id": "..." }                     → avisar a UN contacto (le toca en la cadena)
//   { "aviso_id": "...", "evento": "sin_respuesta" } → nadie respondió: avisar a todos otra vez
//   { "aviso_id": "...", "evento": "me_encargo" } → alguien se encarga (se deja de avisar a más)
//   { "aviso_id": "...", "evento": "estoy_bien" } → la emergencia ha terminado (SQL 29)
// Cada uno también se envía una sola vez (enviado_en, agotada_enviado_en, cierre_enviado_en).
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
import { alertaContacto, cierre } from "./correo-cadena.ts";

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
async function enviarNotificaciones(destinatarios: Destinatario[], crear: (d: Destinatario) => object, urgencia: "normal" | "high" = "high") {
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
        { TTL: 24 * 3600, urgency: urgencia },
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
    // Cuenta provisional («He perdido a mi mascota», SQL 26): aún sin confirmar, el email está en new_email
    return data?.user?.email || data?.user?.new_email || null;
  } catch {
    return null;
  }
}

// Manda varios emails de una vez con Resend. Devuelve true si ha ido bien.
async function enviarCorreos(correos: { to: string; asunto: string; html: string; texto: string }[]) {
  if (correos.length === 0) return true;
  const respuesta = await fetch("https://api.resend.com/emails/batch", {
    method: "POST",
    headers: { Authorization: "Bearer " + Deno.env.get("RESEND_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify(correos.map((c) => ({
      from: REMITENTE, to: [c.to], reply_to: RESPONDER_A, subject: c.asunto, html: c.html, text: c.texto,
    }))),
  });
  if (!respuesta.ok) console.error("Resend ha fallado:", respuesta.status, await respuesta.text());
  return respuesta.ok;
}

const esId = (x: unknown) => typeof x === "string" && /^[0-9a-f-]{36}$/i.test(x);
const hace10min = () => new Date(Date.now() - 10 * 60 * 1000).toISOString();

// ---------- Cadena: avisar a UN contacto ----------
async function avisarPasoDeCadena(cadenaId: string) {
  const { data: paso } = await bd.from("avisos_cadena")
    .update({ enviado_en: new Date().toISOString() })
    .eq("id", cadenaId).is("enviado_en", null).gt("avisado_en", hace10min())
    .select("id, token, persona_id, aviso_id, ronda").maybeSingle();
  if (!paso) return new Response("Nada que enviar", { status: 200 });
  const { data: aviso } = await bd.from("avisos").select("*").eq("id", paso.aviso_id).maybeSingle();
  if (!aviso || aviso.terminado_en || aviso.resuelto_en || (paso.ronda ?? 1) !== (aviso.ronda_cadena ?? 1)) return new Response("Paso sustituido o cerrado", { status: 200 });
  const [{ data: dueno }, { data: persona }] = await Promise.all([
    bd.from("propietarios").select("nombre, espera_cadena_min").eq("id", aviso.propietario_id).maybeSingle(),
    bd.from("personas_confianza").select("email, usuario_id").eq("id", paso.persona_id).maybeSingle(),
  ]);
  if (!persona) return new Response("Ya no existe", { status: 200 });
  const c = alertaContacto(aviso, dueno?.nombre || "Alguien", paso.token, dueno?.espera_cadena_min ?? 15, false);
  const email = (await emailDeUsuario(persona.usuario_id)) || persona.email;
  const [moviles, ok] = await Promise.all([
    enviarNotificaciones([{ email, usuarioId: persona.usuario_id, paraPropietario: false }], () => c.notificacion),
    email ? enviarCorreos([{ to: email, ...c }]) : Promise.resolve(true),
  ]);
  if (!ok) await bd.from("avisos_cadena").update({ enviado_en: null }).eq("id", paso.id);
  return new Response("Cadena · email: " + (email ? (ok ? 1 : "error") : 0) + " · móviles: " + moviles, { status: ok ? 200 : 502 });
}

// ---------- Cadena: nadie respondió, o la alerta se ha resuelto ----------
async function avisarEvento(avisoId: string, evento: string, ronda?: number) {
  // «Estoy bien» tiene su propia marca (SQL 29): puede llegar después de que alguien se encargue
  const marca = evento === "sin_respuesta" ? "agotada_enviado_en"
    : evento === "estoy_bien" ? "fin_enviado_en" : "cierre_enviado_en";
  let consulta = bd.from("avisos").update({ [marca]: new Date().toISOString() })
    .eq("id", avisoId).eq("tipo", "accidente").is(marca, null);
  consulta = evento === "sin_respuesta" ? consulta.gt("cadena_agotada_en", hace10min())
    : evento === "estoy_bien" ? consulta.gt("terminado_en", hace10min())
    : consulta.gt("resuelto_en", hace10min());
  if(evento!=="estoy_bien") consulta=consulta.eq("ronda_cadena",ronda??1).is("terminado_en",null);
  const { data: aviso } = await consulta.select("*").maybeSingle();
  if (!aviso) return new Response("Nada que enviar", { status: 200 });

  const [{ data: dueno }, { data: pasos }] = await Promise.all([
    bd.from("propietarios").select("nombre, espera_cadena_min").eq("id", aviso.propietario_id).maybeSingle(),
    bd.from("avisos_cadena").select("nombre, token, respuesta, persona_id, ronda, personas_confianza(email, usuario_id)")
      .eq("aviso_id", avisoId),
  ]);
  const nombreDueno = dueno?.nombre || "Alguien";
  type Envio = { email: string | null; usuarioId: string | null; asunto: string; html: string; texto: string; notificacion: object };
  const envios: Envio[] = [];

  for (const p of pasos ?? []) {
    const pc = (p as unknown as { personas_confianza: { email: string | null; usuario_id: string | null } | null }).personas_confianza;
    if (!pc) continue;
    if (evento === "me_encargo" && p.respuesta === "me_encargo") continue;      // quien se encarga ya lo sabe
    if (evento === "sin_respuesta" && (p.respuesta || p.ronda!==aviso.ronda_cadena)) continue;     // ya respondió, incluso si solo aceptó algunas mascotas
    const email = (await emailDeUsuario(pc.usuario_id)) || pc.email;
    if(envios.some(e=>(pc.usuario_id && e.usuarioId===pc.usuario_id)||(email && e.email?.toLowerCase()===email.toLowerCase()))) continue;
    const t = evento === "sin_respuesta"
      ? alertaContacto(aviso, nombreDueno, p.token, dueno?.espera_cadena_min ?? 15, true)
      : cierre(evento as "me_encargo" | "estoy_bien", aviso.id, nombreDueno, aviso.resuelto_por, false,
        p.respuesta === "me_encargo", aviso.es_prueba);
    envios.push({ email, usuarioId: pc.usuario_id, ...t });
  }
  // El dueño se entera de quién se encarga (si lo pulsó él, «Estoy bien», no hace falta)
  if (evento === "me_encargo" && !aviso.es_prueba) {   // en una prueba lo ve en directo en «Tu plan»
    const t = cierre("me_encargo", aviso.id, nombreDueno, aviso.resuelto_por, true);
    envios.push({ email: await emailDeUsuario(aviso.propietario_id), usuarioId: aviso.propietario_id, ...t });
  }

  const moviles = await Promise.all(envios.map((e) =>
    enviarNotificaciones([{ email: e.email, usuarioId: e.usuarioId, paraPropietario: false }], () => e.notificacion)));
  const ok = await enviarCorreos(envios.filter((e) => e.email).map((e) => ({ to: e.email!, asunto: e.asunto, html: e.html, texto: e.texto })));
  if (!ok) {
    let liberar=bd.from("avisos").update({ [marca]: null }).eq("id", avisoId);
    if(evento!=="estoy_bien") liberar=liberar.eq("ronda_cadena",aviso.ronda_cadena);
    await liberar;
  }
  return new Response(evento + " · emails: " + envios.filter((e) => e.email).length + " · móviles: " +
    moviles.reduce((a, b) => a + b, 0), { status: ok ? 200 : 502 });
}

Deno.serve(async (req) => {
  return new Response("V2: transporte de avisos deshabilitado hasta configurar destinatarios de prueba", { status: 503 });
  // El flujo real se activará tras verificar los canales independientes.

  if (req.method !== "POST") return new Response("Solo POST", { status: 405 });
  let cuerpo: { aviso_id?: string; cadena_id?: string; evento?: string; ronda?: number } = {};
  try { cuerpo = await req.json(); } catch { /* cuerpo vacío o mal formado */ }
  if (esId(cuerpo.cadena_id)) return await avisarPasoDeCadena(cuerpo.cadena_id!);
  const avisoId = cuerpo.aviso_id || "";
  if (!esId(avisoId)) return new Response("Falta aviso_id", { status: 400 });
  if (cuerpo.evento) {
    if (!["sin_respuesta", "me_encargo", "estoy_bien"].includes(cuerpo.evento)) return new Response("Evento no válido", { status: 400 });
    return await avisarEvento(avisoId, cuerpo.evento, cuerpo.ronda);
  }

  // 1. "Reservamos" el aviso: si ya se envió o es antiguo, no hacemos nada
  const { data: aviso, error } = await bd.from("avisos")
    .update({ enviado_en: new Date().toISOString() })
    .eq("id", avisoId).is("enviado_en", null).gt("creado_en", hace10min())
    .in("tipo", ["encontrada", "accidente", "confianza_baja", "casa", "perdida", "en_casa", "busqueda_quitada", "objeto_encontrado", "traspaso_mascota"])
    .select("*").maybeSingle();
  if (error) {
    console.error("No se pudo leer el aviso:", error.message);
    return new Response("Error al leer el aviso", { status: 500 });
  }
  if (!aviso) return new Response("Nada que enviar", { status: 200 });
  // «Probar tu plan» (SQL 30): la prueba la empieza la dueña, así que a ella no se le avisa.
  // A sus contactos les llega por el aviso en cadena, marcada como prueba.
  if (aviso.es_prueba) return new Response("Prueba: sin aviso a la dueña", { status: 200 });

  // Solo para una futura habilitación autorizada del transporte. No incluir datos de contacto
  // en correo/push; están disponibles en la cuenta privada del titular.
  if (aviso.tipo === "objeto_encontrado") {
    const email = await emailDeUsuario(aviso.propietario_id);
    const destinatario = { email, usuarioId: aviso.propietario_id, paraPropietario: true };
    const datos = { aviso, mascota: null, propietario: null, paraPropietario: true };
    const c = prepararCorreo(datos);
    const [moviles, ok] = await Promise.all([
      enviarNotificaciones([destinatario], () => prepararNotificacion(datos), "normal"),
      email ? enviarCorreos([{ to: email, ...c }]) : Promise.resolve(true),
    ]);
    if (!ok) await bd.from("avisos").update({ enviado_en: null }).eq("id", avisoId);
    return new Response("Objeto · móviles: " + moviles, { status: ok ? 200 : 502 });
  }

  // 2. Datos para el email
  const [{ data: propietario }, { data: mascota }] = await Promise.all([
    bd.from("propietarios").select("nombre").eq("id", aviso.propietario_id).maybeSingle(),
    aviso.mascota_id
      ? bd.from("mascotas").select("nombre, modo_perdida, codigo_placa").eq("id", aviso.mascota_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  // 3. A quién: siempre al propietario. A sus contactos de confianza (que ya aceptaron)
  //    solo si han encontrado a una mascota que está en modo búsqueda (solo los que cuidan de
  //    ESA mascota, SQL 11). Las alertas de la tarjeta («accidente») les llegan una a una con
  //    el aviso en cadena (SQL 19, avisarPasoDeCadena).
  //    "Ya no puedo cuidar de…" (confianza_baja) es solo para el propietario.
  //    «Se ha perdido» (perdida, SQL 25): a los contactos de esa mascota y a los demás
  //    propietarios, nunca a quien acaba de activarlo (creado_por).
  //    «Ya está en casa» / «Ya no se busca» (en_casa, busqueda_quitada, SQL 33): a las mismas
  //    personas que recibieron «perdida», nunca a quien lo ha desactivado.
  const destinatarios: Destinatario[] = [
    { email: await emailDeUsuario(aviso.propietario_id), usuarioId: aviso.propietario_id, paraPropietario: true },
  ];
  // Los demás propietarios de la mascota (SQL 21) reciben lo mismo que el titular
  if (aviso.mascota_id && aviso.tipo !== "confianza_baja") {
    const { data: otros } = await bd.from("mascota_propietarios").select("usuario_id").eq("mascota_id", aviso.mascota_id);
    for (const o of otros ?? []) {
      destinatarios.push({ email: await emailDeUsuario(o.usuario_id), usuarioId: o.usuario_id, paraPropietario: true });
    }
  }

  // Alerta de la placa para puerta (SQL 22): urgente, a todos los contactos a la vez
  if (aviso.tipo === "casa") {
    const { data: personas } = await bd.from("personas_confianza")
      .select("email, usuario_id, confianza_mascotas!inner(mascota_id)")
      .eq("propietario_id", aviso.propietario_id).eq("estado", "aceptada");
    for (const p of personas ?? []) {
      const email = (await emailDeUsuario(p.usuario_id)) || p.email;
      const repetida = destinatarios.some((d) =>
        (p.usuario_id && d.usuarioId === p.usuario_id) ||
        (email && d.email && d.email.toLowerCase() === email.toLowerCase()));
      if (!repetida) destinatarios.push({ email, usuarioId: p.usuario_id ?? null, paraPropietario: false });
    }
  }

  const finBusqueda = aviso.tipo === "en_casa" || aviso.tipo === "busqueda_quitada";
  if ((aviso.tipo === "encontrada" && mascota?.modo_perdida) || aviso.tipo === "perdida" || finBusqueda) {
    let consulta = bd.from("personas_confianza")
      .select("email, usuario_id, confianza_mascotas!inner(mascota_id)")
      .eq("propietario_id", aviso.propietario_id).eq("estado", "aceptada");
    consulta = consulta.eq("confianza_mascotas.mascota_id", aviso.mascota_id);
    const { data: personas } = await consulta;
    for (const p of personas ?? []) {
      const email = (await emailDeUsuario(p.usuario_id)) || p.email;
      const repetida = destinatarios.some((d) =>
        (p.usuario_id && d.usuarioId === p.usuario_id) ||
        (email && d.email && d.email.toLowerCase() === email.toLowerCase()));
      if (!repetida) destinatarios.push({ email, usuarioId: p.usuario_id ?? null, paraPropietario: false });
    }
  }

  if ((aviso.tipo === "perdida" || finBusqueda) && aviso.creado_por) {
    const quien = destinatarios.findIndex((d) => d.usuarioId === aviso.creado_por);
    if (quien >= 0) destinatarios.splice(quien, 1);
  }
  if (destinatarios.length === 0) return new Response("Nadie más a quien avisar", { status: 200 });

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
        paraPropietario: d.paraPropietario, codigoPlaca: mascota?.codigo_placa ?? null,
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
