import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createECDH} from "node:crypto";
import {clavesPushValidas,destinoPushValido} from "../../supabase/functions/procesar-avisos/clave-push.ts";
import {procesarReserva,resultadoEmail,resultadoPush,vaciarCola} from "../../supabase/functions/procesar-avisos/trabajador.ts";
import {prepararConfirmacion,prepararCorreoCuenta,prepararMensaje} from "../../supabase/functions/procesar-avisos/mensajes.ts";
const r={id:"entrega-1",lease_id:"reserva-1",canal:"email"};
const aviso={id:"aviso-1",tipo:"accidente",mensaje:"Se ha caído",lugar:"Calle Mayor",telefono:"600111222",latitud:null,longitud:null,creado_en:"2026-12-23T10:00:00Z",es_prueba:false,resuelto_por:null};
const base={entrega:r.id,canal:"email",alcance:"contacto",tipo_evento:"paso",email:"qa@example.invalid",movil:null,token:"a".repeat(64),se_encargaba:false,
  propietario:"Ana",espera:15,mascota:null,codigo_placa:null,mascotas:["Lua"],aviso};
// Contenido
const real=prepararMensaje(base);
assert.ok(real.html.includes("https://alertapatas.es/alerta.html?c="+base.token));
assert.match(real.notificacion.url,/^\/alerta\.html\?c=/);
assert.doesNotMatch(real.asunto+real.html+real.notificacion.titulo,/prueba|simulacro/i);
assert.match(prepararMensaje({...base,aviso:{...aviso,es_prueba:true}}).asunto,/^SIMULACRO/);
// SQL 68: se dice cuándo no queda nadie más, y la segunda pregunta explica por qué llega
assert.doesNotMatch(real.html,/ningún otro contacto/);
const ultima=prepararMensaje({...base,sin_alternativa:["Lua","Toby"]});
for(const t of [ultima.html,ultima.texto,ultima.notificacion.cuerpo]) assert.match(t,/ningún otro contacto disponible para Lua y Toby/);
assert.doesNotMatch(ultima.html,/avisaremos enseguida a otra persona/);
const segunda=prepararMensaje({...base,repregunta:true,sin_alternativa:["Toby"]});
assert.match(segunda.texto,/Volvemos a preguntarte/);assert.match(segunda.texto,/disponible para Toby/);
assert.match(prepararMensaje({...base,repregunta:true,sin_alternativa:["Toby"],aviso:{...aviso,es_prueba:true}}).texto,/Esto es un simulacro.*Volvemos a preguntarte/s);
assert.match(prepararMensaje({...base,alcance:"propietario",tipo_evento:"sin_respuesta",token:null,repreguntados:["Luis"]}).texto,/vuelto a preguntar a Luis por si ahora puede ayudar/);
// Quien comparte la mascota no recibe el enlace personal ni los datos del accidente
const familia=prepararMensaje({...base,alcance:"copropietario",token:null});
assert.doesNotMatch(JSON.stringify(familia),/600111222|Se ha caído|Calle Mayor|alerta\.html|Ana/);
assert.ok(prepararConfirmacion({id:"c",email:"qa@example.invalid",token:"b".repeat(64),propietario:"Ana",contacto:"Luis"}).html.includes("/invitacion.html?confirmar="+"b".repeat(64)));
// SQL 93: quien aceptó sin cuenta puede dejar de ser contacto desde sus emails, y nadie más recibe ese enlace
const codigo="c".repeat(32),dejar="https://alertapatas.es/invitacion.html?codigo="+codigo;
for(const tipo_evento of ["paso","sin_respuesta","aportacion","me_encargo","estoy_bien"]){
  const m=prepararMensaje({...base,tipo_evento,baja:codigo});
  assert.ok(m.html.includes(dejar+"&amp;dejar=1")&&m.texto.includes(dejar+"&dejar=1"),tipo_evento);
}
for(const m of [real,prepararMensaje({...base,baja:"x\"><script>"}),prepararMensaje({...base,alcance:"propietario",tipo_evento:"sin_respuesta",token:null,baja:codigo})]) assert.doesNotMatch(m.html+m.texto,/dejar=1/);
const pide={id:"s",clase:"solicitud_confianza",email:"qa@example.invalid",codigo:"d".repeat(64),mascota:null,invita:"Ana",mascotas:["Lua"]};
assert.ok(prepararCorreoCuenta({...pide,baja:codigo}).html.includes(dejar));assert.doesNotMatch(prepararCorreoCuenta(pide).html,/dejar=1/);
// SQL 91: la busca el contacto que la cuidaba. A él, que contacte ya; a la familia, copia sin depender de ella.
{ const busca={nombre:"Marta",telefono:"612345678",soy_yo:false,cerrada:false},de=(alcance,tipo,b={})=>prepararMensaje({...base,alcance,tipo_evento:"nuevo",token:null,mascota:"Lua",codigo_placa:"ABC",busca:{...busca,...b},
    aviso:{...aviso,tipo,mensaje:null,lugar:null,telefono:tipo==="encontrada"?"655444333":null}});
  const ella=de("contacto","encontrada",{soy_yo:true}),ana=de("propietario","encontrada");
  assert.match(ella.texto,/Llevas su búsqueda: contacta cuanto antes/);assert.match(ella.texto,/655444333/);assert.match(ella.notificacion.cuerpo,/Te ha dejado su móvil: 655444333/);
  assert.match(ana.texto,/Marta lleva la búsqueda y ha recibido este mismo aviso/);assert.match(ana.notificacion.cuerpo,/Marta lleva la búsqueda.*655444333/);
  for(const x of ["propietario","contacto"]){const p=de(x,"perdida");assert.match(p.texto,/Marta, que cuida de Lua, ha empezado su búsqueda/);assert.match(p.texto,/Teléfono de Marta: 612345678/);assert.doesNotMatch(p.texto,/Ana está buscando/);
    assert.match(de(x,"en_casa",{cerrada:true,telefono:null}).texto,/Marta ha finalizado la búsqueda: Lua ya está a salvo/);}
  assert.match(de("contacto","en_casa",{soy_yo:true}).texto,/ha vuelto a casa con Ana/);   // la ha cerrado Ana
  assert.doesNotMatch(prepararMensaje({...base,alcance:"propietario",tipo_evento:"nuevo",token:null,mascota:"Lua",aviso:{...aviso,tipo:"perdida"}}).texto,/lleva la búsqueda|directamente/); }
// SQL 90: han escaneado su placa, igual para quien la comparte, y sin decir que la han encontrado
for(const alcance of ["propietario","copropietario"]){
  const n=prepararMensaje({...base,canal:"push",alcance,tipo_evento:"nuevo",token:null,propietario:null,mascota:"Lua",aviso:{...aviso,tipo:"escaneo",mensaje:null,lugar:null,telefono:null}}).notificacion;
  assert.match(n.titulo,/Han escaneado la placa de Lua/);assert.doesNotMatch(n.titulo+n.cuerpo,/encontrado/);assert.equal(n.url,"/mi-cuenta.html#bloque-avisos");
}
// Respuestas de los proveedores
for(const s of [401,403,408,409,429,500,503]) assert.equal(resultadoEmail(s).estado,"reintento");
assert.equal(resultadoEmail(422).estado,"fallida");
for(const s of [404,410]) assert.equal(resultadoPush(s).motivo,"dispositivo_retirado");
assert.equal(resultadoPush(429).estado,"reintento");
// Nuestra clave o dominio: se reintenta y se distingue de una dirección o un móvil que ya no valen
for(const s of [401,403]) for(const f of [resultadoEmail,resultadoPush]) assert.deepEqual(f(s),{estado:"reintento",motivo:"configuracion"});
assert.equal(resultadoPush(400).estado,"fallida");
// SQL 73: quien dejó de ser contacto sabe que ha terminado, y nada más
const neutro=prepararMensaje({...base,tipo_evento:"estoy_bien",token:null,propietario:null,cierre_neutro:true});
assert.match(neutro.asunto,/ha terminado/);assert.doesNotMatch(JSON.stringify(neutro),/Ana|Alguien|Lua|600111222|Se ha caído|alerta\.html/);
assert.match(prepararMensaje({...base,tipo_evento:"estoy_bien",token:null,propietario:null,cierre_neutro:true,aviso:{...aviso,es_prueba:true}}).asunto,/^SIMULACRO/);
// Todas las plantillas: con asunto, texto, enlaces propios y SIMULACRO solo en un simulacro
const tipos=["encontrada","escaneo","casa","perdida","en_casa","busqueda_quitada","objeto_encontrado","confianza_baja","traspaso_mascota"];
assert.throws(()=>prepararMensaje({...base,tipo_evento:"nuevo",token:null,aviso:{...aviso,tipo:"objeto_encontrado"}}),/privado/,"un objeto nunca se comparte con contactos");
const todas=[...tipos.flatMap(t=>(["objeto_encontrado","confianza_baja"].includes(t)?["propietario"]:["propietario","contacto"]).map(alcance=>({...base,alcance,tipo_evento:"nuevo",token:null,mascota:"Lua",codigo_placa:"ABC123",aviso:{...aviso,tipo:t}}))),
  ...["sin_respuesta","cobertura_perdida","me_encargo","aportacion"].map(t=>({...base,alcance:"propietario",tipo_evento:t,token:null})),
  ...["paso","sin_respuesta","me_encargo","estoy_bien","aportacion"].map(t=>({...base,tipo_evento:t}))];
// SQL 81: con más de una casa, el correo y la notificación dicen cuál
for(const [alcance,casa,dice] of [["propietario","Pueblo",/«Pueblo»/],["contacto","Pueblo",/en casa de Ana \(«Pueblo»\)/],["propietario",null,/cartel de tu casa/],["contacto",null,/en casa de Ana$/]]){
  const m=prepararMensaje({...base,alcance,tipo_evento:"nuevo",token:null,aviso:{...aviso,tipo:"casa",casa}});
  assert.match(m.asunto,dice);assert.match(m.notificacion.titulo,dice);assert.equal(/Qué casa: Pueblo/.test(m.texto),!!casa);assert.equal(/Qué casa/.test(m.html),!!casa);
}
for(const c of todas){const m=prepararMensaje(c),q=c.aviso.tipo+"/"+c.alcance+"/"+c.tipo_evento;
  assert.ok(m.asunto&&m.texto&&m.html.includes("<html")&&m.notificacion.titulo,q);assert.doesNotMatch(m.asunto+m.texto,/undefined|null|\bprueba\b|simulacro/i,q);
  assert.doesNotMatch(m.asunto+m.texto,/compra|oferta|descuento|suscripci|precio/i,q);
  for(const [,u] of m.html.matchAll(/href="(https?:[^"]+)"/g)) assert.match(u,/^https:\/\/(alertapatas\.es|wa\.me|www\.google\.com\/maps)/,q);}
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
// SQL 85: el número del correo se anota con su entrega, y la notificación lleva grupo, versión y caducidad
let push;fin=true;await procesarReserva(r,{...uno,enviarEmail:async()=>({...resultadoEmail(200),proveedor:"re_1"})});assert.deepEqual(anotado,{estado:"aceptada",proveedor:"re_1"});
contexto={...base,canal:"push",movil:{endpoint:"x",p256dh:"x",auth:"x"},grupo:"aviso-1",version:1767000000000,segundos:3600};
await procesarReserva({...r,canal:"push"},{...uno,enviarPush:async(...x)=>{push=x;return resultadoPush(201)}});
assert.equal(push[1].etiqueta,"aviso-1");assert.equal(push[1].version,1767000000000);assert.deepEqual(push[2],{tema:"aviso-1/1767000000000",segundos:3600});contexto=base;
// La cola entera: 45 entregas en una sola llamada, y otra llamada simultánea no entra
let cola=Array.from({length:45},(_,i)=>({id:"e"+i,lease_id:"l",canal:"email"})),turno=false,reloj=0,emails=0;
const op={tomarTurno:async()=>{turno=true;return true},soltarTurno:async()=>{turno=false;return false},planificar:async()=>0,reservar:async()=>cola.splice(0,20),
  contexto:async x=>({...base,entrega:x.id}),finalizar:async()=>true,confirmaciones:async()=>[],finalizarConfirmacion:async()=>{},correosCuenta:async()=>[],finalizarCorreoCuenta:async()=>{},
  enviarEmail:async()=>{emails++;return resultadoEmail(200)},enviarPush:async()=>resultadoPush(201),esperar:async ms=>{reloj+=ms},ahora:()=>reloj};
assert.equal((await vaciarCola(op)).aceptada,45);assert.equal(emails,45);assert.equal(turno,false);assert.ok(reloj>=45*100,"no supera 10 emails por segundo");
assert.equal((await vaciarCola({...op,tomarTurno:async()=>false})).turno,false);
// Compartir una mascota: la invitación lleva su enlace; al retirar el acceso no se dice quién ha sido
const inv=prepararCorreoCuenta({id:"i",clase:"invitacion_propietario",email:"qa@example.invalid",codigo:"abc123",mascota:"Luna",invita:"Ana"});
assert.ok(inv.html.includes("/propietario.html?c=abc123")&&inv.texto.includes("/propietario.html?c=abc123")&&inv.asunto==="Ana te invita a compartir a Luna");
for(const clase of ["acceso_retirado","contacto_retirado"]){const m=prepararCorreoCuenta({id:"r",clase,email:"qa@example.invalid",codigo:null,mascota:"Luna",invita:null});assert.ok(m.asunto.includes("Luna")&&!/Ana|[?]c=/.test(m.html+m.texto),clase);}
let deCuenta=[{id:"i",clase:"invitacion_propietario",email:"qa@example.invalid",codigo:"abc123",mascota:"Luna",invita:"Ana"}],hechos=[],claves=[];
const opCuenta={...op,reservar:async()=>[],correosCuenta:async()=>deCuenta.splice(0),finalizarCorreoCuenta:async(...x)=>{hechos.push(x)},enviarEmail:async c=>{claves.push(c.clave);return resultadoEmail(200)}};
assert.equal((await vaciarCola(opCuenta)).confirmaciones,1);assert.deepEqual(hechos,[["i","aceptada"]]);assert.deepEqual(claves,["ap/cuenta/i"]);
deCuenta=[{id:"j",clase:"acceso_retirado",email:"qa@example.invalid",codigo:null,mascota:"Luna",invita:null}];hechos=[];
await vaciarCola({...opCuenta,enviarEmail:async()=>resultadoEmail(503)});assert.deepEqual(hechos,[],"un fallo temporal la deja pendiente");
// SQL 89: otra mascota para quien ya es contacto. Email con su enlace, y notificación si tiene móvil
const sol={id:"s",clase:"solicitud_confianza",email:"qa@example.invalid",codigo:"c".repeat(64),mascota:null,invita:"Ana <b>",mascotas:["Rayo","Nube"],moviles:[{endpoint:"x",p256dh:"x",auth:"x"}]};
const ms=prepararCorreoCuenta(sol);assert.equal(ms.asunto,"Ana <b> te pide que cuides de Rayo y Nube");assert.ok(ms.texto.includes("/invitacion.html?solicitud="+sol.codigo)&&!ms.html.includes("Ana <b>"));
let pushes=[];const opSol={...opCuenta,enviarPush:async(...x)=>{pushes.push(x);throw Error("red")}};
deCuenta=[sol];hechos=[];claves=[];await vaciarCola(opSol);assert.equal(pushes.length,1);assert.match(pushes[0][1].titulo,/^Ana .* Rayo y Nube$/);assert.deepEqual(hechos,[["s","aceptada"]],"si falla la notificación, el email sale igual");
deCuenta=[{...sol,email:null,codigo:null}];hechos=[];claves=[];await vaciarCola(opSol);assert.deepEqual(claves,[]);assert.deepEqual(hechos,[["s","aceptada"]]);
console.log("Trabajador: contenido, privacidad, respuestas de proveedores, claves sin duplicados, cola completa y turno único.");
