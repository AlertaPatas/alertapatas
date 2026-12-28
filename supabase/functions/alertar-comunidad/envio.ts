// envio.ts: qué hacer con cada respuesta del proveedor de emails y de notificaciones. No conoce la base de datos.
// Está aparte de index.ts para poder probarlo sin conexión.
export type Resultado = "enviada" | "reintento" | "fallida";
export type Pieza<C> = { id: string; correo: C };
export type Mandar<C> = (correos: C[], clave: string) => Promise<{ status: number; texto?: string }>;

export async function huella(texto: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function resultadoEmail(status: number, texto = ""): Resultado {
  if (status >= 200 && status < 300) return "enviada";
  // La misma clave con otro contenido (cambió el nombre entre intentos): el primero ya se aceptó.
  if (status === 409 && texto.includes("invalid_idempotent_request")) return "enviada";
  // 401 y 403 son de nuestra clave o dominio, no de quien recibe.
  if ([401, 403, 408, 409, 425, 429].includes(status) || status >= 500 || status === 0) return "reintento";
  return "fallida";
}
export function resultadoPush(status: number | undefined): Resultado {
  if (status && status >= 200 && status < 300) return "enviada";
  if (!status || [401, 403, 408, 425, 429].includes(status) || status >= 500) return "reintento";
  return "fallida";
}
// De varios dispositivos: basta con que llegue a uno; si alguno puede recuperarse, se espera.
export const mejor = (r: Resultado[]): Resultado => r.includes("enviada") ? "enviada" : r.includes("reintento") ? "reintento" : "fallida";

// Un lote de 100 como mucho. La clave sale de quién lo recibe: repetirlo no lo envía dos veces.
// Si el proveedor lo rechaza entero por una dirección mala, se parte en dos hasta dejarla sola.
export async function enviarLote<C>(piezas: Pieza<C>[], mandar: Mandar<C>, resultados = new Map<string, Resultado>()): Promise<Map<string, Resultado>> {
  if (!piezas.length) return resultados;
  const orden = [...piezas].sort((a, b) => a.id < b.id ? -1 : 1);
  let r: { status: number; texto?: string };
  try { r = await mandar(orden.map((p) => p.correo), "comunidad-" + await huella(orden.map((p) => p.id).join())); } catch { r = { status: 0 }; }
  const que = resultadoEmail(r.status, r.texto);
  if (que === "fallida" && orden.length > 1) {
    const mitad = Math.ceil(orden.length / 2);
    await enviarLote(orden.slice(0, mitad), mandar, resultados);
    await enviarLote(orden.slice(mitad), mandar, resultados);
  } else orden.forEach((p) => resultados.set(p.id, que));
  return resultados;
}

export function porLotes<T extends { id: string; lote: number | null }>(filas: T[]): T[][] {
  const lotes = new Map<number | null, T[]>();
  filas.forEach((f) => lotes.set(f.lote, [...(lotes.get(f.lote) ?? []), f]));
  return [...lotes.values()].flatMap((l) => Array.from({ length: Math.ceil(l.length / 100) }, (_, i) => l.slice(i * 100, i * 100 + 100)));
}
