// El proceso no recibe rutas, cuentas ni permisos del navegador.
// Todos los identificadores de objetos salen de la planificación del servidor.
export type FotoBaja = {
  origen: string; destino: string; confirmada: boolean;
  referenciada: boolean; origen_existe: boolean;
};
export type OperacionesBaja = {
  iniciar: () => Promise<string>;
  planificar: () => Promise<FotoBaja[]>;
  copiarYVerificar: (origen: string, destino: string) => Promise<void>;
  confirmar: (origen: string, verificada: boolean) => Promise<void>;
  retirar: (origen: string) => Promise<void>;
  finalizar: () => Promise<boolean>;
  soltar: () => Promise<void>;
};
export async function procesarBaja(op: OperacionesBaja): Promise<string> {
  const estado=await op.iniciar();
  if (estado==='ocupada'||estado==='completada') return estado;
  if (estado!=='lista') throw Error('BAJA_NO_VALIDA');
  try {
    const fotos=await op.planificar();
    if (!Array.isArray(fotos)||fotos.length>5) throw Error('BAJA_PLAN_NO_VALIDO');
    for (const foto of fotos) {
      if (!foto.confirmada) {
        let verificada=false;
        if (foto.referenciada) {
          if (!foto.origen_existe) throw Error('BAJA_ORIGEN_NO_DISPONIBLE');
          await op.copiarYVerificar(foto.origen,foto.destino);
          verificada=true;
        }
        await op.confirmar(foto.origen,verificada);
      }
      // La confirmación persistente exige que ninguna ficha conserve la ruta.
      // Si falló una copia o su confirmación, no se alcanza este paso.
      if (foto.origen_existe) await op.retirar(foto.origen);
    }
    return await op.finalizar() ? 'completada' : 'pendiente';
  } finally {
    try { await op.soltar(); } catch { /* la reserva caduca por sí sola */ }
  }
}

export async function compararFotos(a: Blob,b: Blob): Promise<boolean> {
  if (a.size!==b.size || a.size===0 || a.size>5*1024*1024) return false;
  const [x,y]=await Promise.all([a.arrayBuffer(),b.arrayBuffer()]);
  const [h1,h2]=await Promise.all([crypto.subtle.digest('SHA-256',x),crypto.subtle.digest('SHA-256',y)]);
  return new Uint8Array(h1).every((v,i)=>v===new Uint8Array(h2)[i]);
}
