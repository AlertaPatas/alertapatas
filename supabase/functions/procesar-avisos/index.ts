// Solo para la previsualización V2. No activar ni programar sin un simulacro autorizado.
import {createClient} from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import {procesarLote,resultadoHTTP,cuerpoCorreo,type Peticion,type Resultado,type Reserva,type Contexto} from "./trabajador.ts";
const URL_V2="https://cvuveafeczdcgclzkqoy.supabase.co";
if (Deno.env.get("SUPABASE_URL")!==URL_V2) throw Error("Proyecto V2 incorrecto");
const bd=createClient(URL_V2,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false}});
async function rpc<T>(nombre:string,args:Record<string,unknown>):Promise<T> {
  const {data,error}=await bd.rpc(nombre,args);
  if(error) throw Error("RPC_NO_DISPONIBLE");
  return data as T;
}
async function claveCorrecta(a:string,b:string):Promise<boolean> {
  const [x,y]=await Promise.all([a,b].map(s=>crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))));
  let diff=0;
  new Uint8Array(x).forEach((n,i)=>diff|=n^new Uint8Array(y)[i]);
  return diff===0;
}
async function entregar(p:Peticion):Promise<Resultado> {
  if (Deno.env.get("AP_V2_TRANSPORTE_HABILITADO")!=="SI") return {estado:"omitida",motivo:"ya_no_vigente"};
  // Reenvío email con identidad estable; no registrar contenidos, direcciones ni tokens.
  if(p.canal==="email" && typeof p.destino==="string"){
    const clave=Deno.env.get("RESEND_API_KEY");
    if(!clave) return {estado:"reintento",motivo:"temporal"};
    const r=await fetch("https://api.resend.com/emails",{
      method:"POST",signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer "+clave,"Content-Type":"application/json","Idempotency-Key":p.clave},
      body:JSON.stringify(cuerpoCorreo(p))
    });
    try { await r.body?.cancel(); } catch { /* sin contenido del proveedor en logs */ }
    return resultadoHTTP(r.status);
  }
  if(p.canal==="push" && typeof p.destino!=="string"){
    // Los endpoints nacen en el navegador; nunca enviar a un host arbitrario.
    const destino=new URL(p.destino.endpoint);
    if(destino.protocol!=="https:"||destino.username||destino.password||destino.port||
      !["fcm.googleapis.com","web.push.apple.com","updates.push.services.mozilla.com"].includes(destino.hostname))
      return {estado:"fallida",motivo:"rechazo"};
    const publica=Deno.env.get("VAPID_PUBLIC_KEY"),privada=Deno.env.get("VAPID_PRIVATE_KEY");
    if(!publica||!privada) return {estado:"reintento",motivo:"temporal"};
    try {
      const r=await webpush.sendNotification({endpoint:p.destino.endpoint,keys:{p256dh:p.destino.p256dh,auth:p.destino.auth}},
        JSON.stringify(p.mensaje),{
          timeout:10000,TTL:120,urgency:"high",topic:p.clave.split("/").at(-1)!.replaceAll("-",""),
          vapidDetails:{subject:"mailto:alertas@alertapatas.es",publicKey:publica,privateKey:privada}
        });
      return resultadoHTTP(r.statusCode);
    } catch(e) {
      const s=(e as {statusCode?:number}).statusCode;
      return typeof s==="number" ? resultadoHTTP(s) : {estado:"reintento",motivo:"timeout"};
    }
  }
  return {estado:"fallida",motivo:"rechazo"};
}
Deno.serve(async req=>{
  if(Deno.env.get("AP_V2_TRANSPORTE_HABILITADO")!=="SI") return new Response("Transporte V2 deshabilitado",{status:503});
  if(req.method!=="POST") return new Response("Solo POST",{status:405});
  const secreto=Deno.env.get("AP_V2_TRABAJADOR_SECRETO"),recibido=req.headers.get("x-ap-trabajador");
  if(!secreto||secreto.length<32||!recibido||!(await claveCorrecta(secreto,recibido))) return new Response("Sin autorización",{status:401});
  try {
    const resumen=await procesarLote({
      planificar:()=>rpc<number>("planificar_pruebas_pendientes_v2",{p_limite:20}),
      reservar:()=>rpc<Reserva[]>("reservar_entregas_prueba_v2",{p_limite:5}),
      contexto:r=>rpc<Contexto|null>("contexto_entrega_prueba_v2",{p_entrega:r.id,p_lease:r.lease_id}),
      autorizar:(r,c,h)=>rpc<string>("autorizar_envio_prueba_v2",{p_entrega:r.id,p_lease:r.lease_id,p_contexto:c.huella_contexto,p_huella:h}),
      entregar,
      finalizar:(r,v)=>rpc<boolean>("finalizar_entrega_v2",{p_id:r.id,p_lease:r.lease_id,p_resultado:v.estado,p_motivo:v.motivo??null})
    });
    return Response.json(resumen);
  } catch { return new Response("No se pudo completar el lote",{status:503}); }
});
