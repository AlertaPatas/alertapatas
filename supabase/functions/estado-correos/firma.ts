// firma.ts: comprueba que el aviso viene del servicio de envío y saca lo justo. No conoce Supabase.
const MARGEN = 5 * 60;   // segundos: un aviso más viejo no vale, para que nadie pueda repetirlo

export async function firmaValida(cuerpo: string, cabeceras: Headers, secreto: string, ahora = Date.now()): Promise<boolean> {
  const id = cabeceras.get("svix-id"), momento = cabeceras.get("svix-timestamp"), firmas = cabeceras.get("svix-signature");
  if (!id || !momento || !firmas || !/^\d+$/.test(momento) || Math.abs(ahora / 1000 - Number(momento)) > MARGEN) return false;
  try {
    const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const clave = await crypto.subtle.importKey("raw", bytes(secreto.replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const datos = new TextEncoder().encode(`${id}.${momento}.${cuerpo}`);
    for (const f of firmas.split(" ")) {
      const [version, valor] = f.split(",");
      if (version === "v1" && valor && await crypto.subtle.verify("HMAC", clave, bytes(valor), datos)) return true;
    }
  } catch { /* secreto o firma con mal formato */ }
  return false;
}

export type Estado = { tipo: "entregado" | "rechazado" | "no_deseado"; emails: string[]; cuando: string; proveedor: string | null };
type Aviso = { type?: string; created_at?: string; data?: { email_id?: unknown; to?: unknown; bounce?: { type?: string } } };

// null = un aviso que no nos interesa (abierto, retrasado, rechazo temporal…)
export function leerAviso(a: Aviso): Estado | null {
  const temporal = a.type === "email.bounced" && a.data?.bounce?.type === "Transient";
  const tipo = temporal ? null : ({ "email.delivered": "entregado", "email.bounced": "rechazado", "email.suppressed": "rechazado",
    "email.complained": "no_deseado" } as Record<string, Estado["tipo"]>)[a.type ?? ""];
  const para = a.data?.to;
  const emails = (Array.isArray(para) ? para : [para]).filter((e): e is string => typeof e === "string" && e.includes("@"));
  if (!tipo || !emails.length || !a.created_at || Number.isNaN(Date.parse(a.created_at))) return null;
  // El número del correo: así un rechazo solo afecta a ese envío, no a otros para la misma dirección (SQL 85)
  const id = a.data?.email_id;
  return { tipo, emails, cuando: a.created_at, proveedor: typeof id === "string" && /^[\w-]{1,100}$/.test(id) ? id : null };
}
