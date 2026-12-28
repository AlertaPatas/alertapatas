// Notificaciones (sw.js): la apertura que llega tarde no tapa el cierre, y nunca se esconde una alerta.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const codigo=readFileSync(new URL("../../sw.js",import.meta.url),"utf8");
// Un almacén mínimo como el del navegador: una operación después de otra
function almacen(falla){
  const filas=new Map();let cola=Promise.resolve();
  const pedir=(hacer)=>{const p={};queueMicrotask(()=>{p.result=hacer();p.onsuccess?.({target:p});});return p;};
  return {filas,open(){const p={};queueMicrotask(()=>{if(falla)return p.onerror?.();p.result={close(){},transaction(){
    const op={objectStore:()=>({get:(k)=>pedir(()=>structuredClone(filas.get(k))),put:(v)=>{filas.set(v.etiqueta,structuredClone(v));},openCursor:()=>pedir(()=>null)})};
    cola=cola.then(()=>new Promise(r=>setTimeout(()=>{op.oncomplete?.();r();},2)));return op;}};p.onsuccess();});return p;}};
}
async function movil({falla=false}={}){
  const vistas=[],escuchas={},bd=almacen(falla);
  const self={addEventListener:(t,f)=>escuchas[t]=f,skipWaiting(){},clients:{claim(){}},location:{origin:"https://x.test"},
    registration:{showNotification:async(titulo,o)=>{assert.ok(!(o.silent&&o.renotify),"el navegador lo rechazaría");vistas.push({titulo,...o});}}};
  vm.runInNewContext(codigo,{self,indexedDB:bd,structuredClone,queueMicrotask,setTimeout,Date,URL});
  return {vistas,llega:(d)=>{let espera;escuchas.push({data:{json:()=>d,text:()=>""},waitUntil:(p)=>espera=p});return espera;}};
}
const abre={titulo:"Ana necesita tu ayuda",cuerpo:"a",url:"/alerta.html?c=1",etiqueta:"aviso-1",version:100},cierra={titulo:"Ana está bien",cuerpo:"c",url:"/",etiqueta:"aviso-1",version:200};
let m=await movil();await m.llega(cierra);await m.llega(abre);
assert.deepEqual(m.vistas.map(v=>v.titulo),["Ana está bien","Ana está bien"],"el cierre no se pierde");assert.equal(m.vistas[1].silent,true);assert.equal(m.vistas[1].renotify,false);
m=await movil();await m.llega(abre);await m.llega(cierra);assert.deepEqual(m.vistas.map(v=>v.titulo),["Ana necesita tu ayuda","Ana está bien"]);assert.equal(m.vistas[1].renotify,true);
m=await movil();await Promise.all([m.llega(cierra),m.llega(abre)]);assert.equal(m.vistas.at(-1).titulo,"Ana está bien","tampoco si llegan a la vez");
m=await movil();await m.llega(cierra);await m.llega({...abre,etiqueta:"aviso-2",version:50});assert.equal(m.vistas.at(-1).titulo,abre.titulo,"otra alerta se enseña siempre");
m=await movil();await m.llega(cierra);await m.llega({...abre,version:300});assert.equal(m.vistas.at(-1).titulo,abre.titulo,"una nueva búsqueda, también");
m=await movil({falla:true});await m.llega(cierra);await m.llega(abre);assert.equal(m.vistas.at(-1).titulo,abre.titulo,"sin memoria se enseña tal cual");
m=await movil();await m.llega({titulo:"Sin versión",etiqueta:"x"});await m.llega({});assert.deepEqual(m.vistas.map(v=>v.titulo),["Sin versión","AlertaPatas"]);
console.log("Notificaciones: el cierre no se tapa, las nuevas se enseñan y sin memoria no se esconde ninguna.");
