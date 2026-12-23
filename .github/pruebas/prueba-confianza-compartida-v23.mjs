import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const s=readFileSync(new URL("../../js/confianza.js",import.meta.url),"utf8");
const bloque=s.slice(s.indexOf("async function cargarCuidadas()"),s.indexOf("// ---------- 3."));
const el=(text="")=>({textContent:text,children:[],disabled:false,hidden:false,append(...x){this.children.push(...x)},prepend(x){this.children.unshift(x)},addEventListener(n,f){this[n]=f},set innerHTML(x){this.children=[]}});
const ids=new Map();const get=id=>{if(!ids.has(id))ids.set(id,el());return ids.get(id)};
const m={id:"m",nombre:"Luna",propietario_id:"ana",propietarios:{nombre:"Ana"},especie:"gato",fotos:[]};
let permisos=[{id:"pana",propietario_id:"ana",estado:"aceptada",confianza_mascotas:[{mascota_id:"m"}]},{id:"pluis",propietario_id:"luis",estado:"aceptada",confianza_mascotas:[{mascota_id:"m"}]}];
let llamadas=[],avisos=[],acepta=true,falla=false,inmutable=false,identificable=true;
const ctx=vm.createContext({usuarioId:"carla",misPapeles:[],cuidadas:[],planDatos:{},aviso:{},document:{getElementById:get},crear:(_t,_c,t)=>el(t),fotoDePerfil:()=>null,enlacesDeFotos:async()=>({}),emojiDeEspecie:()=>"🐈",mascotasDe:p=>p.confianza_mascotas.map(c=>c.mascota_id),listaNombres:n=>n.join(", "),mostrarAviso:(_a,t)=>avisos.push(t),traducirError:e=>String(e),confirm:()=>acepta,
 bd:{from(tabla){let filtros={};let data=()=>tabla==="personas_confianza"?permisos:tabla==="propietarios"?[{id:"ana",nombre:"Ana"},...(identificable?[{id:"luis",nombre:"Luis"}]:[])]:tabla==="mascotas"?permisos.some(p=>p.confianza_mascotas.length)?[m]:[]:permisos.filter(p=>p.id===filtros.persona_id).flatMap(p=>p.confianza_mascotas).filter(c=>!filtros.mascota_id||c.mascota_id===filtros.mascota_id);let q={select(){return q},eq(k,v){filtros[k]=v;return q},neq(){return q},in(){return q},order(){return q},then(f){return Promise.resolve({data:data(),error:null}).then(f)}};return q},
 async rpc(_n,a){llamadas.push(a);if(falla)return {error:Error("Red")};if(!inmutable)permisos=permisos.filter(p=>p.id!==a.p_persona);return {error:null}}}});
vm.runInContext(bloque,ctx);
const botones=()=>get("lista-cuidadas").children[0].children.flatMap(x=>x.children).filter(x=>x.click);
await ctx.cargarCuidadas();
assert.deepEqual(botones().map(b=>b.textContent),["Renunciar al permiso de Ana","Renunciar al permiso de Luis"]);
acepta=false;await botones()[1].click();assert.equal(llamadas.length,0);
acepta=true;falla=true;await botones()[1].click();assert.match(avisos.at(-1),/No hemos podido confirmar/);assert.equal(permisos.length,2);
falla=false;inmutable=true;await botones()[1].click();assert.match(avisos.at(-1),/No hemos podido confirmar/);assert.equal(permisos.length,2);
inmutable=false;await botones()[1].click();assert.equal(llamadas.at(-1).p_persona,"pluis");assert.equal(llamadas.at(-1).p_mascota,"m");assert.deepEqual(permisos.map(p=>p.id),["pana"]);assert.equal(botones()[0].textContent,"Dejar de ser contacto de confianza");
permisos=[{id:"pluis",propietario_id:"luis",estado:"aceptada",confianza_mascotas:[{mascota_id:"m"}]}];await ctx.cargarCuidadas();assert.equal(botones()[0].textContent,"Renunciar al permiso de Luis");
identificable=false;await ctx.cargarCuidadas();assert.equal(botones().length,0);
console.log("Confianza compartida: 7 escenarios ficticios correctos (permisos independientes, cancelación, error, verificación, revocación y delegante desconocido)");
