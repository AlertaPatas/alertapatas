import assert from "node:assert/strict";
import {prepararPeticion,huella,procesarReserva,procesarLote,resultadoHTTP} from "../../supabase/functions/procesar-avisos/trabajador.ts";
const r={id:"entrega-1",lease_id:"reserva-1",canal:"email"};
const base={entrega:r.id,evento:"evento-1",aviso:"aviso-1",tipo_evento:"paso",tipo_aviso:"accidente",alcance:"contacto",canal:"email",email:"qa@example.invalid",movil:null,token:"a".repeat(64),creado_en:"2026-12-23",huella_contexto:"b".repeat(64)};
const p=prepararPeticion(base);
assert.match(p.mensaje.titulo,/^PRUEBA/);
assert.match(p.mensaje.url,/alerta.html\?c=/);
const neutral=prepararPeticion({...base,alcance:"copropietario"});
assert.ok(!neutral.mensaje.url.includes(base.token));assert.ok(!neutral.mensaje.titulo.includes("emergencia"));
const push=prepararPeticion({...base,canal:"push",movil:{endpoint:"https://example.invalid",auth:"qa",p256dh:"qa"}});
assert.match(push.mensaje.url,/^\/alerta.html/);assert.equal(push.mensaje.repetir,false);
assert.equal(await huella(p),await huella(prepararPeticion(base)));
assert.notEqual(await huella(p),await huella(prepararPeticion({...base,email:"otro@example.invalid"})));
let orden=[],estado,contexto=base,autorizacion="autorizada",fallo=false,fin=true;
const op={
 planificar:async()=>1,reservar:async()=>[r],
 contexto:async()=>{orden.push("contexto");return contexto},
 autorizar:async()=>{orden.push("autorizar");return autorizacion},
 entregar:async()=>{orden.push("entregar");if(fallo)throw Error("red");return resultadoHTTP(200)},
 finalizar:async(_,x)=>{orden.push("finalizar");estado=x;return fin}
};
assert.equal(await procesarReserva(r,op),"confirmada");assert.deepEqual(orden,["contexto","autorizar","entregar","finalizar"]);assert.equal(estado.estado,"aceptada");
orden=[];fallo=true;await procesarReserva(r,op);assert.equal(estado.estado,"reintento");
orden=[];fallo=false;autorizacion="contenido_cambiado";await procesarReserva(r,op);assert.equal(estado.estado,"fallida");assert.ok(!orden.includes("entregar"));
orden=[];contexto=null;await procesarReserva(r,op);assert.equal(estado.estado,"omitida");assert.ok(!orden.includes("entregar"));
orden=[];contexto=base;autorizacion="autorizada";fin=false;assert.equal(await procesarReserva(r,op),"pendiente");assert.equal(orden.filter(x=>x==="entregar").length,1);
fin=true;assert.deepEqual(await procesarLote(op),{planificados:1,reservadas:1,confirmadas:1});
assert.equal(resultadoHTTP(429).estado,"reintento");assert.equal(resultadoHTTP(503).estado,"reintento");assert.equal(resultadoHTTP(410).estado,"fallida");
console.log("Trabajador: contenido de prueba, privacidad, revocación, reintento y confirmación de reserva.");
