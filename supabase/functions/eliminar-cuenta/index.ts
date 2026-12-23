// eliminar-cuenta: elimina la cuenta y sus fotos sin perder las de mascotas compartidas.
// La función verifica la sesión de cada baja.
// verify_jwt=false permite consultar un recibo aleatorio después de la baja;
// ninguna operación destructiva funciona sin autenticar al usuario en Auth.
import { createClient } from "npm:@supabase/supabase-js@2";
import { procesarBaja, compararFotos } from "./proceso.ts";
const url=Deno.env.get("SUPABASE_URL")!;
const clave=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
if(!clave) throw Error("Configuración del servidor incompleta");
const bd=createClient(url,clave,{auth:{persistSession:false,autoRefreshToken:false}});
const fotos=bd.storage.from("fotos-mascotas");
const origenes=new Set(["https://alertapatas.es","https://www.alertapatas.es"]);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function rpc(nombre:string,args:Record<string,unknown>={}) {
  const {data,error}=await bd.rpc(nombre,args);
  if(error) throw Error(error.message);
  return data;
}
async function retirar(ruta:string) {
  if(!await rpc("foto_sin_referencias_v2",{p_ruta:ruta})) throw Error("BAJA_FOTO_EN_USO");
  const {error}=await fotos.remove([ruta]);
  if(error) throw Error("BAJA_RETIRO_PENDIENTE");
}
async function copiarYVerificar(origen:string,destino:string) {
  // Respuesta perdida: la copia puede existir. No se sobrescribe.
  const copia=await fotos.copy(origen,destino);
  const [a,b]=await Promise.all([fotos.download(origen),fotos.download(destino)]);
  if(a.error||b.error||!a.data||!b.data||!await compararFotos(a.data,b.data))
    throw Error(copia.error ? "BAJA_COPIA_PENDIENTE" : "BAJA_COPIA_NO_VERIFICADA");
}
Deno.serve(async req=>{
  const origen=req.headers.get("origin");
  const h:Record<string,string>={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin",
    "Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
  if(origen&&origenes.has(origen)) h["Access-Control-Allow-Origin"]=origen;
  const responder=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:h});
  if(origen&&!origenes.has(origen)) return responder({error:"ORIGEN_NO_VALIDO"},403);
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:h});
  if(req.method!=="POST")return responder({error:"METODO_NO_VALIDO"},405);
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  try {
    const cuerpo=await req.json();
    if(cuerpo?.accion==="limpiar") {
      // Operación de mantenimiento: exclusiva de la base de datos (SQL 67), nunca del navegador.
      const secreto=req.headers.get("x-ap-trabajador");
      if(origen||!secreto||!await rpc("comprobar_trabajador_v2",{p_secreto:secreto}))return responder({error:"NO_AUTORIZADO"},403);
      const rutas:string[]=await rpc("reservar_limpieza_fotos_v2");
      let limpiadas=0;
      for(const ruta of rutas) {
        // Verificar la ausencia de referencias justo antes de llamar a Storage.
        if(!await rpc("foto_sin_referencias_v2",{p_ruta:ruta})) continue;
        try {
          await retirar(ruta);
          if(await rpc("confirmar_limpieza_foto_v2",{p_ruta:ruta}))limpiadas++;
        } catch { /* queda reservado temporalmente para reintentar */ }
      }
      await rpc("compactar_bajas_cuenta_v2");
      return responder({limpiadas});
    }
    if(typeof cuerpo?.recibo!=="string"||!uuid.test(cuerpo.recibo))return responder({error:"BAJA_NO_VALIDA"},400);
    const recibo=cuerpo.recibo;
    if(cuerpo.accion==="estado")return responder({estado:await rpc("recibo_baja_cuenta_v2",{p_recibo:recibo})?"completada":"no_confirmada"});
    if(cuerpo.accion!=="continuar"||!token)return responder({error:"HAY_QUE_ENTRAR"},401);
    const {data,error}=await bd.auth.getUser(token);
    if(error||!data?.user)return responder({error:"HAY_QUE_ENTRAR"},401);
    const usuario=data.user.id, trabajador=crypto.randomUUID();
    const args={p_usuario:usuario,p_trabajador:trabajador};
    const estado=await procesarBaja({
      iniciar:()=>rpc("iniciar_baja_cuenta_v2",{...args,p_recibo:recibo}),
      planificar:()=>rpc("planificar_fotos_baja_v2",args),
      copiarYVerificar,
      confirmar:(p_origen,p_copia_verificada)=>rpc("confirmar_foto_baja_v2",{...args,p_origen,p_copia_verificada}),
      retirar,
      finalizar:()=>rpc("finalizar_baja_cuenta_v2",args),
      soltar:()=>rpc("soltar_reserva_baja_v2",args)
    });
    return responder({estado});
  } catch(e) {
    // No exponer rutas, tokens, nombres de usuario ni errores internos.
    const msg=e instanceof Error?e.message:"";
    return responder({error:msg==="BAJA_OBJETOS_NO_ADMITIDOS"?"BAJA_OBJETOS_NO_ADMITIDOS":"BAJA_NO_CONFIRMADA"},409);
  }
});
