// sw.js de verdad, con la memoria del navegador imitada. Lo usan varias pruebas.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
export function trabajador(){
  const vistas=[],filas=new Map(),escuchas={};let cola=Promise.resolve();
  const pedir=h=>{const p={};queueMicrotask(()=>{p.result=h();p.onsuccess?.({target:p})});return p};
  const indexedDB={open(){const p={};queueMicrotask(()=>{p.result={close(){},transaction(){
    const op={objectStore:()=>({get:k=>pedir(()=>structuredClone(filas.get(k))),put:v=>{filas.set(v.etiqueta,structuredClone(v))},openCursor:()=>pedir(()=>null)})};
    cola=cola.then(()=>new Promise(r=>setTimeout(()=>{op.oncomplete?.();r()},1)));return op}};p.onsuccess()});return p}};
  const self={addEventListener:(t,f)=>escuchas[t]=f,skipWaiting(){},clients:{claim(){}},location:{origin:'https://x.test'},registration:{showNotification:async(titulo,o)=>{vistas.push({titulo,...o})}}};
  vm.runInNewContext(readFileSync(new URL('../../sw.js',import.meta.url),'utf8'),{self,indexedDB,structuredClone,queueMicrotask,setTimeout,Date,URL});
  return {vistas,version:e=>filas.get(e)?.version,
    push:d=>{let e;escuchas.push({data:{json:()=>d,text:()=>''},waitUntil:p=>e=p});return e},
    postMessage:(data,ports=[])=>escuchas.message({data,ports,waitUntil(){}})};
}
