// estado-correos: recibe de Resend si cada correo ha llegado al buzón, ha sido rechazado o se ha marcado como no deseado.
//
// Se despliega con verify_jwt = false: solo hace caso a los avisos firmados por Resend.
// Secretos (Supabase → Edge Functions → Secrets):
//   RESEND_WEBHOOK_SECRET → la clave «Signing secret» del aviso creado en Resend (empieza por whsec_)
//   SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY ya vienen puestos por Supabase.
// No escribe direcciones ni contenidos en los registros. La base de datos solo guarda huellas, números de envío y cantidades (SQL 80 y 85).
import { createClient } from "npm:@supabase/supabase-js@2";
import { firmaValida, leerAviso } from "./firma.ts";

const bd = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Solo POST", { status: 405 });
  const secreto = Deno.env.get("RESEND_WEBHOOK_SECRET");
  if (!secreto) { console.error("Falta RESEND_WEBHOOK_SECRET"); return new Response("Sin configurar", { status: 503 }); }
  const cuerpo = await req.text();
  if (cuerpo.length > 100_000 || !await firmaValida(cuerpo, req.headers, secreto)) return new Response("Sin autorización", { status: 401 });
  let estado;
  try { estado = leerAviso(JSON.parse(cuerpo)); } catch { return new Response("No válido", { status: 400 }); }
  if (!estado) return new Response("No hace falta", { status: 200 });
  const { error } = await bd.rpc("registrar_estado_correo_v2",
    { p_evento: req.headers.get("svix-id"), p_tipo: estado.tipo, p_emails: estado.emails, p_cuando: estado.cuando, p_proveedor: estado.proveedor });
  if (error) { console.error("estado-correos:", error.code); return new Response("No se pudo guardar", { status: 500 }); }   // Resend lo repite
  return new Response("Anotado", { status: 200 });
});
