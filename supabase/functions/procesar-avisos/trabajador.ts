// Procesador comprobable sin red. La adaptación a servicios externos se inyecta.
export type Reserva = { id: string; lease_id: string; canal: "email" | "push"; };
export type Contexto = {
  entrega: string; evento: string; aviso: string; tipo_evento: string; tipo_aviso: string;
  alcance: string; canal: "email" | "push"; email: string;
  movil: {endpoint: string; p256dh: string; auth: string} | null;
  token: string | null; creado_en: string; huella_contexto: string;
};
type Mensaje = {titulo:string; cuerpo:string; url:string; etiqueta:string; repetir:boolean};
export type Resultado = {estado:"aceptada"|"reintento"|"fallida"|"omitida"; motivo?: string};
export type Peticion = {canal:"email"|"push"; destino: string | NonNullable<Contexto["movil"]>; mensaje: Mensaje; clave: string};
export type Operaciones = {
  planificar:()=>Promise<number>;
  reservar:()=>Promise<Reserva[]>;
  contexto:(r:Reserva)=>Promise<Contexto|null>;
  autorizar:(r:Reserva,c:Contexto,huella:string)=>Promise<string>;
  entregar:(p:Peticion)=>Promise<Resultado>;
  finalizar:(r:Reserva,resultado:Resultado)=>Promise<boolean>;
};
const WEB="https://v2.alertapatas.es";
const notas:Record<string,[string,string]> = {
  accidente:["Se ha registrado una alerta de emergencia","Abre el aviso para comprobar el estado de tu plan."],
  casa:["Se ha registrado un aviso de casa","Consulta el aviso para comprobar qué ayuda se necesita."],
  objeto_encontrado:["Han encontrado un objeto tuyo","Consulta el aviso privado para contactar con quien lo encontró."],
  encontrada:["Se ha registrado un aviso sobre una mascota","Consulta la información disponible en tu cuenta o contacta con su familia."],
  perdida:["Se ha iniciado una búsqueda","Consulta la búsqueda y contacta con su familia si puedes ayudar."],
  en_casa:["La búsqueda se ha cerrado porque la mascota ha vuelto","Consulta el estado de la ficha."],
  busqueda_quitada:["Se ha cerrado una búsqueda","Consulta el estado de la ficha."],
  confianza_baja:["Ha cambiado un contacto de confianza","Revisa tu plan y elige otra persona si lo necesitas."],
  traspaso_mascota:["Ha cambiado la titularidad de una ficha","Revisa los contactos de confianza y la protección de la mascota."]
};
const estados:Record<string,[string,string]>={
  paso:["Se solicita tu ayuda","Abre tu enlace personal para comprobar qué mascotas necesitan ayuda y responder."],
  sin_respuesta:["Quedan mascotas pendientes de ayuda","Revisa el estado actual. No se ha confirmado ayuda para todas las mascotas."],
  cobertura_perdida:["Una ayuda confirmada ya no está disponible","Revisa las asignaciones actuales del plan."],
  me_encargo:["Respuestas afirmativas registradas","Comprueba las asignaciones. La alerta sigue abierta hasta que se cierre."],
  estoy_bien:["La alerta ha terminado","Consulta el estado de la alerta."]
};
export function prepararPeticion(c:Contexto):Peticion {
  // Nunca afirmar que un mensaje se entregó, que alguien está físicamente a salvo,
  // ni incluir detalles de un accidente en un aviso a copropietarios.
  const neutral=c.alcance==="copropietario";
  const [titulo,cuerpo]=neutral
    ? ["Hay novedades en tu plan de protección","Consulta tu cuenta para comprobar si alguna mascota necesita ayuda."]
    : (estados[c.tipo_evento] || notas[c.tipo_aviso] || ["Tienes un aviso","Consulta tu cuenta."]);
  const tokenValido=c.alcance==="contacto" && c.tipo_aviso==="accidente" && /^[a-f0-9]{64}$/i.test(c.token||"");
  const ruta=tokenValido ? "/alerta.html?c="+encodeURIComponent(c.token!) : "/mi-cuenta.html#bloque-avisos";
  const mensaje={titulo:"PRUEBA · "+titulo,cuerpo:"Simulacro AlertaPatas V2. No es una emergencia real. "+cuerpo,
    url:c.canal==="email" ? WEB+ruta : ruta,etiqueta:"evento-"+c.evento,repetir:false};
  const destino=c.canal==="email" ? c.email : c.movil;
  if (!destino) throw Error("DESTINO_NO_VALIDO");
  return {canal:c.canal,destino,mensaje,clave:"ap-v2/"+c.entrega};
}
export function cuerpoCorreo(p:Peticion) {
  if (p.canal!=="email" || typeof p.destino!=="string") throw Error("DESTINO_NO_VALIDO");
  return {from:"AlertaPatas <alertas@alertapatas.es>",to:[p.destino],reply_to:"hola@alertapatas.es",
    subject:p.mensaje.titulo,text:p.mensaje.cuerpo+"\n\n"+p.mensaje.url};
}
export async function huella(p:Peticion):Promise<string> {
  const b=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(JSON.stringify(p.canal==="email" ? {clave:p.clave,cuerpo:cuerpoCorreo(p)} : p)));
  return Array.from(new Uint8Array(b),n=>n.toString(16).padStart(2,"0")).join("");
}
export function resultadoHTTP(status:number):Resultado {
  if (status>=200 && status<300) return {estado:"aceptada"};
  if ([408,409,425,429].includes(status) || status>=500) return {estado:"reintento",motivo:"temporal"};
  return {estado:"fallida",motivo:"rechazo"};
}
export async function procesarReserva(r:Reserva,op:Operaciones):Promise<"confirmada"|"pendiente"> {
  let resultado:Resultado;
  try {
    const c=await op.contexto(r);
    if (!c || c.entrega!==r.id || c.canal!==r.canal) resultado={estado:"omitida",motivo:"ya_no_vigente"};
    else {
      const peticion=prepararPeticion(c);
      const autorizada=await op.autorizar(r,c,await huella(peticion));
      if (autorizada==="contenido_cambiado") resultado={estado:"fallida",motivo:"rechazo"};
      else if (autorizada!=="autorizada") resultado={estado:"omitida",motivo:"ya_no_vigente"};
      else resultado=await op.entregar(peticion);
    }
  } catch { resultado={estado:"reintento",motivo:"temporal"}; }
  // Fallo al confirmar: NO volver a enviar aquí. La reserva caduca y se recupera.
  try { return await op.finalizar(r,resultado) ? "confirmada" : "pendiente"; }
  catch { return "pendiente"; }
}
export async function procesarLote(op:Operaciones) {
  const planificados=await op.planificar();
  const reservas=await op.reservar();
  if (!Array.isArray(reservas)||reservas.length>5) throw Error("LOTE_NO_VALIDO");
  const resultados=await Promise.all(reservas.map(r=>procesarReserva(r,op)));
  return {planificados,reservadas:reservas.length,confirmadas:resultados.filter(r=>r==="confirmada").length};
}
