import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const archivo=n=>readFileSync(new URL("../../js/"+n,import.meta.url),"utf8");
const s=archivo("confianza.js");
let resultado, llamadas=[];
const ctx=vm.createContext({bd:{rpc:async(n,a)=>{llamadas.push({n,a});return resultado;}}});
vm.runInContext(s.slice(s.indexOf("function moverPrioridad("),s.indexOf("function pintarOrden("))+
s.slice(s.indexOf("async function guardarPrioridadConfirmada("),s.indexOf('guardarOrden.addEventListener("click"')),ctx);
const original=["luis","marta","pedro"];
assert.equal(JSON.stringify(ctx.moverPrioridad(original,1,0)),JSON.stringify(["marta","luis","pedro"]));
assert.deepEqual(original,["luis","marta","pedro"]);
assert.equal(JSON.stringify(ctx.moverPrioridad(original,0,-1)),JSON.stringify(original));
resultado={data:["marta","luis","pedro"],error:null};await ctx.guardarPrioridadConfirmada(resultado.data,original);
assert.equal(llamadas[0].n,"reordenar_contactos_v2");assert.equal(llamadas[0].a.p_esperado,original);
resultado={data:original,error:null};await assert.rejects(ctx.guardarPrioridadConfirmada(["marta","luis","pedro"],original),/ORDEN_CONTACTOS_NO_CONFIRMADO/);
resultado={data:null,error:Error("ORDEN_CONTACTOS_CAMBIADO")};await assert.rejects(ctx.guardarPrioridadConfirmada(["marta","luis","pedro"],original),/ORDEN_CONTACTOS_CAMBIADO/);
// Test real helper rendering/renunciation with fictitious RPC and persistent refresh.
const alerta=archivo("alerta.js");const els=new Map();const get=id=>{if(!els.has(id))els.set(id,{hidden:false,disabled:false,addEventListener(){}});return els.get(id)};
let estado=[],peticiones=[],ok=true,confirmada=true,confirmar=true,pregunta="";
const c=vm.createContext({document:{getElementById:get,querySelectorAll:()=>[{value:"lua"}]},aviso:{},token:"test",alerta:{renunciadas:[]},respuestaEnCurso:false,confirm:m=>{pregunta=m;return confirmar},estadoPublico:(_a,m,t)=>estado.push([m,t]),traducirError:e=>e.message,
bd:{rpc:async(n,a)=>{peticiones.push({n,a});if(!ok)throw Error("red");return {data:["lua"],error:null}}},cargar:async()=>{c.alerta.renunciadas=confirmada?["lua"]:[];return true;}});
vm.runInContext(alerta.slice(alerta.indexOf("const juntarNombres"),alerta.indexOf("function pintarUltimaOpcion()"))+alerta.slice(alerta.indexOf("async function renunciarAyuda()"),alerta.indexOf('document.getElementById("boton-renunciar-ayuda").addEventListener')),c);
await c.renunciarAyuda();assert.equal(peticiones[0].n,"renunciar_ayuda_v2");assert.match(estado.at(-1)[0],/Cambio confirmado/);
confirmada=false;await c.renunciarAyuda();assert.match(estado.at(-1)[0],/No hemos podido confirmar/);
ok=false;confirmada=true;await c.renunciarAyuda();assert.match(estado.at(-1)[0],/Cambio confirmado/);
confirmar=false;await c.renunciarAyuda();assert.equal(peticiones.length,3);assert.doesNotMatch(pregunta,/ningún otro contacto/);
c.alerta.mascotas=[{id:"lua",nombre:"Lua",aceptada:true,sin_alternativa:true}];await c.renunciarAyuda();assert.match(pregunta,/ningún otro contacto disponible para Lua\. .*se quedará sin cuidador/);
console.log("Prioridad y renuncia: 12 comprobaciones simuladas correctas");
const lateEls=new Map();const getLate=id=>{if(!lateEls.has(id))lateEls.set(id,{textContent:"",hidden:false,classList:{toggle(){}}});return lateEls.get(id)};
const late=vm.createContext({AP_CONFIG:{modoPruebas:false},alerta:{cobertura_individual:true,terminado_en:null,respuesta:null,mascotas:[],ofrecidas_atendidas:["Lua"],es_prueba:false},document:{getElementById:getLate,querySelector:getLate}});
vm.runInContext(alerta.slice(alerta.indexOf("function sinAccionPersonal("),alerta.indexOf("function pintarEstado()")),late);
assert.equal(late.sinAccionPersonal(late.alerta),true);late.pintarSinAccion();
assert.equal(getLate("alerta-titulo").textContent,"No necesitas hacer nada ahora");assert.match(getLate("alerta-intro").textContent,/Lua ya tiene ayuda aceptada/);assert.equal(getLate("responder").hidden,true);
late.alerta.mascotas=[{id:"toby"}];assert.equal(late.sinAccionPersonal(late.alerta),false);
late.alerta.solicitud_sustituida=true;assert.equal(late.sinAccionPersonal(late.alerta),true);
late.alerta.terminado_en="fin";assert.equal(late.sinAccionPersonal(late.alerta),false);
console.log("Enlace tardío: 7 comprobaciones simuladas correctas");
