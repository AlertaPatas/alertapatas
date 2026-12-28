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

// Un lote de 100 como mucho. La clave sale del número del lote, guardado en la base de datos (SQL 87), y no de quién va dentro:
// si se perdió la respuesta y al repetir falta alguien, el proveedor lo reconoce y no lo envía dos veces.
// Si lo rechaza entero por una dirección mala, se parte en dos hasta dejarla sola. Cada parte estrena número, guardado antes
// de enviarla; si no se puede guardar, no se envía y se repite más tarde.
export type Proveedor<C> = {
  mandar: Mandar<C>;
  clave: (lote: number) => string;
  separar: (ids: string[], lote: number) => Promise<number | null>;   // null = no se ha podido, o lo lleva otro proceso
};
// Devuelve true si el lote ya se había aceptado antes con otro contenido.
export async function enviarLote<C>(piezas: Pieza<C>[], lote: number, p: Proveedor<C>, resultados: Map<string, Resultado>): Promise<boolean> {
  if (!piezas.length) return false;
  const orden = [...piezas].sort((a, b) => a.id < b.id ? -1 : 1);
  let r: { status: number; texto?: string };
  try { r = await p.mandar(orden.map((x) => x.correo), p.clave(lote)); } catch { r = { status: 0 }; }
  const que = resultadoEmail(r.status, r.texto);
  if (que === "fallida" && orden.length > 1) {
    const mitad = Math.ceil(orden.length / 2);
    for (const parte of [orden.slice(0, mitad), orden.slice(mitad)]) {
      const nuevo = await p.separar(parte.map((x) => x.id), lote);
      if (nuevo === null) parte.forEach((x) => resultados.set(x.id, "reintento"));
      else await enviarLote(parte, nuevo, p, resultados);
    }
  } else orden.forEach((x) => resultados.set(x.id, que));
  return r.status === 409 && que === "enviada";
}

export function porLotes<T extends { lote: number | null }>(filas: T[]): Map<number, T[]> {
  const lotes = new Map<number, T[]>();
  filas.forEach((f) => { if (f.lote !== null) lotes.set(f.lote, [...(lotes.get(f.lote) ?? []), f]); });
  return lotes;
}
