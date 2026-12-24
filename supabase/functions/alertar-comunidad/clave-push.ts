// clave-push.ts: comprueba las claves de un dispositivo antes de enviarle una notificación.
// Una clave pública que no es un punto de la curva P-256 puede parar el programa entero y, con él,
// los avisos de los demás. Este archivo está igual en procesar-avisos y en alertar-comunidad.

const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const B = 0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604bn;

function enBytes(base64url: string): Uint8Array | null {
  try {
    return Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

function enNumero(bytes: Uint8Array): bigint {
  return bytes.reduce((n, b) => (n << 8n) | BigInt(b), 0n);
}

export function clavesPushValidas(p256dh: string, auth: string): boolean {
  const punto = enBytes(p256dh), secreto = enBytes(auth);
  if (!punto || punto.length !== 65 || punto[0] !== 4 || !secreto || secreto.length < 16) return false;
  const x = enNumero(punto.subarray(1, 33)), y = enNumero(punto.subarray(33));
  if (x >= P || y >= P) return false;
  // y² = x³ - 3x + b (mod p)
  return (y * y - (x * x * x - 3n * x + B)) % P === 0n;
}

// Las direcciones de los móviles las da el navegador: solo se admiten los servicios conocidos.
export function destinoPushValido(endpoint: string): boolean {
  let u: URL;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== "https:" || u.username || u.password || u.port) return false;
  return ["fcm.googleapis.com", "updates.push.services.mozilla.com"].includes(u.hostname) ||
    u.hostname.endsWith(".push.apple.com") || u.hostname.endsWith(".notify.windows.com");
}
