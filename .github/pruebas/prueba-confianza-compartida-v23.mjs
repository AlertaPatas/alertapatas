import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const s=readFileSync(new URL("../../js/confianza.js",import.meta.url),"utf8");
const bloque=s.slice(s.indexOf("async function cargarSolicitudesConfianza()"),s.indexOf("// ---------- 3."));
const el=(text="")=>({textContent:text,dataset:{},replaceChildren(...x){this.children=x},children:[],disabled:false,hidden:false,append(...x){this.children.push(...x)},prepend(x){this.children.unshift(x)},addEventListener(n,f){this[n]=f},set innerHTML(x){this.children=[]}});
const ids=new Map();const get=id=>{if(!ids.has(id))ids.set(id,el());return ids.get(id)};
const m={id:"m",nombre:"Luna",propietario_id:"ana",propietarios:{nombre:"Ana"},especie:"gato",fotos:[]};
let permisos=[{id:"pana",propietario_id:"ana",estado:"aceptada",confianza_mascotas:[{mascota_id:"m"}]},{id:"pluis",propietario_id:"luis",estado:"aceptada",confianza_mascotas:[{mascota_id:"m"}]}];
let llamadas=[],avisos=[],acepta=true,falla=false,inmutable=false,identificable=true;
const ctx=vm.createContext({plegarAlBorrar:async()=>{},usuarioId:"carla",misPapeles:[],cuidadas:[],planDatos:{},aviso:{},document:{getElementById:get,querySelectorAll:()=>[]},personasRelacionadas:async ids=>new Map([{id:"ana",nombre:"Ana"},...(identificable?[{id:"luis",nombre:"Luis"}]:[])].filter(p=>ids.includes(p.id)).map(p=>[p.id,p])),crear:(_t,_c,t)=>el(t),fotoDePerfil:()=>null,enlacesDeFotos:async()=>({}),emojiDeEspecie:()=>"🐈",mascotasDe:p=>p.confianza_mascotas.map(c=>c.mascota_id),listaNombres:n=>n.join(", "),mostrarAviso:(_a,t)=>avisos.push(t),traducirError:e=>String(e),confirm:()=>acepta,
 bd:{from(tabla){let filtros={};let data=()=>tabla==="personas_confianza"?permisos:tabla==="mascotas"?permisos.some(p=>p.confianza_mascotas.length)?[m]:[]:permisos.filter(p=>p.id===filtros.persona_id).flatMap(p=>p.confianza_mascotas).filter(c=>!filtros.mascota_id||c.mascota_id===filtros.mascota_id);let q={select(){return q},eq(k,v){filtros[k]=v;return q},neq(){return q},in(){return q},order(){return q},then(f){return Promise.resolve({data:data(),error:null}).then(f)}};return q},
 async rpc(_n,a){llamadas.push(a);if(falla)return {error:Error("Red")};if(!inmutable)permisos=permisos.filter(p=>p.id!==a.p_persona);return {error:null}}}});
vm.runInContext(bloque,ctx);
const botones=()=>get("lista-cuidadas").children[0].children.flatMap(x=>x.children).filter(x=>x.click&&!["Ver ficha","Se ha perdido"].includes(x.textContent));
await ctx.cargarCuidadas();
assert.deepEqual(botones().map(b=>b.textContent),["Dejar de cuidar de Luna (Ana)","Dejar de cuidar de Luna (Luis)"]);
acepta=false;await botones()[1].click();assert.equal(llamadas.length,0);
acepta=true;falla=true;await botones()[1].click();assert.match(avisos.at(-1),/No hemos podido confirmar/);assert.equal(permisos.length,2);
falla=false;inmutable=true;await botones()[1].click();assert.match(avisos.at(-1),/No hemos podido confirmar/);assert.equal(permisos.length,2);
inmutable=false;await botones()[1].click();assert.equal(llamadas.at(-1).p_persona,"pluis");assert.equal(llamadas.at(-1).p_mascota,"m");assert.deepEqual(permisos.map(p=>p.id),["pana"]);assert.equal(botones()[0].textContent,"Dejar de cuidar de Luna");
permisos=[{id:"pluis",propietario_id:"luis",estado:"aceptada",confianza_mascotas:[{mascota_id:"m"}]}];await ctx.cargarCuidadas();assert.equal(botones()[0].textContent,"Dejar de cuidar de Luna (Luis)");
identificable=false;await ctx.cargarCuidadas();assert.equal(botones().length,0);
// Solicitudes para volver a cuidar: se enseñan y se responden con su generación
let pedidas=[{id:"s1",generacion:3,propietario:"Ana",mascota:"Sol"}],respuestas=[];
ctx.bd.rpc=async(n,a)=>n==="mis_solicitudes_confianza_v2"?{data:pedidas,error:null}:(respuestas.push(a),pedidas=[],{error:null});
await ctx.cargarSolicitudesConfianza();
const zona=get("solicitudes-confianza");assert.equal(zona.hidden,false);
assert.equal(zona.children[0].children[1].textContent,"Ana te pide que cuides de Sol");
const opciones=zona.children[0].children.at(-1).children;assert.deepEqual(opciones.map(b=>b.textContent),["Acepto","No, gracias","No me lo pidas más"]);
acepta=false;await opciones[2].click();assert.equal(respuestas.length,0,"cancelar no responde");acepta=true;
await opciones[1].click();assert.deepEqual({...respuestas[0]},{p_id:"s1",p_generacion:3,p_respuesta:"no"});assert.equal(zona.hidden,true);
console.log("Confianza compartida: 7 escenarios ficticios correctos (permisos independientes, cancelación, error, verificación, revocación y delegante desconocido)");
