// V2: do not deploy against the production project or enable delivery by accident.
if (Deno.env.get("SUPABASE_URL") !== "https://cvuveafeczdcgclzkqoy.supabase.co") {
  throw new Error("Proyecto V2 incorrecto");
}
// tarjeta-wallet: devuelve el enlace «Añadir a Google Wallet» de la tarjeta de emergencia
// de quien la pide (con su sesión iniciada).
//
// No guarda nada ni llama a la API de Google: firma un «JWT» con la llave de la cuenta de
// servicio y Google crea la tarjeta al guardarla. La tarjeta solo lleva el QR de
// alertapatas.es/t/CODIGO y textos fijos: ni el nombre ni ningún dato de la persona.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   GOOGLE_WALLET_CREDENCIALES → el archivo .json de la cuenta de servicio, entero (lo pone Jon)
//   SUPABASE_URL y SUPABASE_ANON_KEY ya vienen puestos por Supabase.
// Se despliega con la comprobación de sesión activada (verify_jwt = true, la de siempre).

import { createClient } from "npm:@supabase/supabase-js@2";

const EMISOR = "3388000000023272531";             // ID de emisor de Google Wallet (no es secreto)
const CLASE = EMISOR + ".alertapatas_tarjeta_emergencia_v1";
const WEB = "https://v2.alertapatas.es";
const ORIGENES = [WEB, "https://redesign-v2.alertapatas.pages.dev"];

const cabeceras = (origen: string | null) => ({
  "Access-Control-Allow-Origin": origen && (ORIGENES.includes(origen) || origen.endsWith(".alertapatas.pages.dev")) ? origen : WEB,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
});

const texto = (es: string, en: string) => ({
  defaultValue: { language: "es", value: es },
  translatedValues: [{ language: "en", value: en }],
});

function base64url(datos: Uint8Array | string): string {
  const bytes = typeof datos === "string" ? new TextEncoder().encode(datos) : datos;
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function firmar(contenido: Record<string, unknown>, clavePem: string): Promise<string> {
  const der = Uint8Array.from(atob(clavePem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "")), (c) => c.charCodeAt(0));
  const llave = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sinFirmar = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + base64url(JSON.stringify(contenido));
  const firma = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", llave, new TextEncoder().encode(sinFirmar)));
  return sinFirmar + "." + base64url(firma);
}

Deno.serve(async (req) => {
  return new Response("V2: Wallet sin configurar", { status: 503 });

  const h = cabeceras(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const fallo = (mensaje: string, estado = 400) => new Response(JSON.stringify({ error: mensaje }), { status: estado, headers: h });

  const credenciales = Deno.env.get("GOOGLE_WALLET_CREDENCIALES");
  if (!credenciales) return fallo("WALLET_SIN_CONFIGURAR", 503);
  const cuenta = JSON.parse(credenciales);

  // Quién lo pide: con su propia sesión, solo puede leer su fila
  const bd = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: usuario } = await bd.auth.getUser();
  if (!usuario?.user) return fallo("HAY_QUE_ENTRAR", 401);
  const { data: yo } = await bd.from("propietarios").select("codigo_tarjeta").eq("id", usuario.user.id).single();
  if (!yo?.codigo_tarjeta) return fallo("SIN_TARJETA", 404);

  const enlace = WEB + "/t/" + yo.codigo_tarjeta;
  const tarjeta = {
    id: EMISOR + ".tarjeta_" + yo.codigo_tarjeta,
    classId: CLASE,
    state: "ACTIVE",
    hexBackgroundColor: "#e30613",   // rojo de emergencia, el mismo de la placa para puerta
    logo: { sourceUri: { uri: WEB + "/iconos/icono-maskable-512.png?v=5" }, contentDescription: texto("AlertaPatas", "AlertaPatas") },
    cardTitle: texto("AlertaPatas", "AlertaPatas"),
    header: texto("Tarjeta de emergencia", "Emergency card"),
    subheader: texto("Si me pasa algo", "If something happens to me"),
    textModulesData: [
      { id: "mascotas", header: "Mis mascotas me esperan en casa", body: "Escanea el código para avisar a mis contactos de confianza. Si es una emergencia médica, llama primero al 112.",
        localizedHeader: texto("Mis mascotas me esperan en casa", "My pets are waiting for me at home"),
        localizedBody: texto("Escanea el código para avisar a mis contactos de confianza. Si es una emergencia médica, llama primero al 112.",
          "Scan the code to alert my trusted contacts. If it is a medical emergency, call 112 first.") },
    ],
    barcode: { type: "QR_CODE", value: enlace, alternateText: "alertapatas.es/t/" + yo.codigo_tarjeta },
    linksModuleData: { uris: [{ id: "web", uri: enlace, description: "Avisar a sus contactos de confianza",
      localizedDescription: texto("Avisar a sus contactos de confianza", "Alert their trusted contacts") }] },
  };

  const jwt = await firmar({
    iss: cuenta.client_email,
    aud: "google",
    typ: "savetowallet",
    iat: Math.floor(Date.now() / 1000),
    origins: ORIGENES,
    payload: {
      genericClasses: [{ id: CLASE }],
      genericObjects: [tarjeta],
    },
  }, cuenta.private_key);

  return new Response(JSON.stringify({ url: "https://pay.google.com/gp/v/save/" + jwt }), { headers: h });
});
