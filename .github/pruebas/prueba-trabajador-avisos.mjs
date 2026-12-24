import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createECDH} from "node:crypto";
import {clavesPushValidas,destinoPushValido} from "../../supabase/functions/procesar-avisos/clave-push.ts";
import {procesarReserva,resultadoEmail,resultadoPush,vaciarCola} from "../../supabase/functions/procesar-avisos/trabajador.ts";
import {prepararConfirmacion,prepararMensaje} from "../../supabase/functions/procesar-avisos/mensajes.ts";
const r={id:"entrega-1",lease_id:"reserva-1",canal:"email"};
const aviso={id:"aviso-1",tipo:"accidente",mensaje:"Se ha caído",lugar:"Calle Mayor",telefono:"600111222",latitud:null,longitud:null,creado_en:"2026-12-23T10:00:00Z",es_prueba:false,resuelto_por:null};
const base={entrega:r.id,canal:"email",alcance:"contacto",tipo_evento:"paso",email:"qa@example.invalid",movil:null,token:"a".repeat(64),se_encargaba:false,
  propietario:"Ana",espera:15,mascota:null,codigo_placa:null,mascotas:["Lua"],aviso};
// Contenido
const real=prepararMensaje(base);
assert.ok(real.html.includes("https://alertapatas.es/alerta.html?c="+base.token));
assert.match(real.notificacion.url,/^\/alerta\.html\?c=/);
assert.doesNotMatch(real.asunto+real.html+real.notificacion.titulo,/prueba|simulacro/i);
assert.match(prepararMensaje({...base,aviso:{...aviso,es_prueba:true}}).asunto,/prueba/i);
// SQL 68: se dice cuándo no queda nadie más, y la segunda pregunta explica por qué llega
assert.doesNotMatch(real.html,/ningún otro contacto/);
const ultima=prepararMensaje({...base,sin_alternativa:["Lua","Toby"]});
for(const t of [ultima.html,ultima.texto,ultima.notificacion.cuerpo]) assert.match(t,/ningún otro contacto disponible para Lua y Toby/);
assert.doesNotMatch(ultima.html,/avisaremos enseguida a otra persona/);
const segunda=prepararMensaje({...base,repregunta:true,sin_alternativa:["Toby"]});
assert.match(segunda.texto,/Volvemos a preguntarte/);assert.match(segunda.texto,/disponible para Toby/);
assert.match(prepararMensaje({...base,repregunta:true,sin_alternativa:["Toby"],aviso:{...aviso,es_prueba:true}}).texto,/Esto es una prueba.*Volvemos a preguntarte/s);
assert.match(prepararMensaje({...base,alcance:"propietario",tipo_evento:"sin_respuesta",token:null,repreguntados:["Luis"]}).texto,/vuelto a preguntar a Luis por si ahora puede ayudar/);
// Quien comparte la mascota no recibe el enlace personal ni los datos del accidente
const familia=prepararMensaje({...base,alcance:"copropietario",token:null});
assert.doesNotMatch(JSON.stringify(familia),/600111222|Se ha caído|Calle Mayor|alerta\.html|Ana/);
assert.ok(prepararConfirmacion({id:"c",email:"qa@example.invalid",token:"b".repeat(64),propietario:"Ana",contacto:"Luis"}).html.includes("/invitacion.html?confirmar="+"b".repeat(64)));
// Respuestas de los proveedores
for(const s of [401,403,408,409,429,500,503]) assert.equal(resultadoEmail(s).estado,"reintento");
assert.equal(resultadoEmail(422).estado,"fallida");
for(const s of [404,410]) assert.equal(resultadoPush(s).motivo,"dispositivo_retirado");
assert.equal(resultadoPush(429).estado,"reintento");
// Una clave dañada no debe llegar a la librería de envío: puede parar los avisos de los demás
const curva=createECDH("prime256v1"); curva.generateKeys();
const clave=curva.getPublicKey(), secreto="A".repeat(22);
assert.equal(clavesPushValidas(clave.toString("base64url"),secreto),true);
const fuera=Buffer.from(clave); fuera[64]^=1;
for(const c of [fuera.toString("base64url"),"a".repeat(87),Buffer.alloc(65).toString("base64url"),"","%"]) assert.equal(clavesPushValidas(c,secreto),false);
assert.equal(clavesPushValidas(clave.toString("base64url"),"corta"),false);
const [una,otra]=["procesar-avisos","alertar-comunidad"].map(f=>readFileSync(new URL("../../supabase/functions/"+f+"/clave-push.ts",import.meta.url),"utf8"));
assert.equal(una,otra);
for(const u of ["https://fcm.googleapis.com/x","https://updates.push.services.mozilla.com/x","https://web.push.apple.com/x","https://db5p.notify.windows.com/x"]) assert.ok(destinoPushValido(u),u);
for(const u of ["http://fcm.googleapis.com/x","https://fcm.googleapis.com.example.com/x","https://example.com/","https://a:b@fcm.googleapis.com/x","https://fcm.googleapis.com:8443/x","no"]) assert.ok(!destinoPushValido(u),u);
// Una entrega
let enviados=[],anotado,contexto=base,fallo=false,fin=true;
const uno={contexto:async()=>contexto,enviarEmail:async c=>{enviados.push(c);if(fallo)throw Error("red");return resultadoEmail(200)},finalizar:async(_,x)=>{anotado=x;return fin}};
assert.equal(await procesarReserva(r,uno),"aceptada");await procesarReserva(r,uno);
assert.equal(enviados[0].clave,enviados[1].clave,"misma clave: el proveedor no lo manda dos veces");
contexto={...base,email:"otro@example.invalid"};await procesarReserva(r,uno);assert.notEqual(enviados[2].clave,enviados[0].clave);
enviados=[];contexto=null;await procesarReserva(r,uno);assert.equal(anotado.estado,"omitida");assert.equal(enviados.length,0);
contexto=base;fallo=true;await procesarReserva(r,uno);assert.equal(anotado.estado,"reintento");
fallo=false;fin=false;assert.equal(await procesarReserva(r,uno),"sin_confirmar");
// La cola entera: 45 entregas en una sola llamada, y otra llamada simultánea no entra
let cola=Array.from({length:45},(_,i)=>({id:"e"+i,lease_id:"l",canal:"email"})),turno=false,reloj=0,emails=0;
const op={tomarTurno:async()=>{turno=true;return true},soltarTurno:async()=>{turno=false;return false},planificar:async()=>0,reservar:async()=>cola.splice(0,20),
  contexto:async x=>({...base,entrega:x.id}),finalizar:async()=>true,confirmaciones:async()=>[],finalizarConfirmacion:async()=>{},
  enviarEmail:async()=>{emails++;return resultadoEmail(200)},enviarPush:async()=>resultadoPush(201),esperar:async ms=>{reloj+=ms},ahora:()=>reloj};
assert.equal((await vaciarCola(op)).aceptada,45);assert.equal(emails,45);assert.equal(turno,false);assert.ok(reloj>=45*100,"no supera 10 emails por segundo");
assert.equal((await vaciarCola({...op,tomarTurno:async()=>false})).turno,false);
console.log("Trabajador: contenido, privacidad, respuestas de proveedores, claves sin duplicados, cola completa y turno único.");
