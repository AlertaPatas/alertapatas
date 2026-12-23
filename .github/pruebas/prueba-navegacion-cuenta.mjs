import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../../js/mi-cuenta.js',import.meta.url),'utf8');
const nodos=new Map(),dirty=new Set(),messages=[],scroll=[],classes=new Set();
const el=id=>({id,hidden:false,attrs:{},dataset:{},isConnected:true, getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},dispatchEvent(){return true},getClientRects(){return [{}]},focus(){}});
const get=id=>{if(!nodos.has(id))nodos.set(id,el(id));return nodos.get(id)};
const document={getElementById:get,querySelectorAll:()=>[],body:{classList:{remove(k){classes.delete(k)},toggle(k,v){if(v)classes.add(k);else classes.delete(k)}}},activeElement:get('origen')};
let index=0, confirmacion=false, confirmaciones=0, dialogs=[];
const entradas=[{state:null,url:'/mi-cuenta.html'}];
const history={
 replaceState(state,_title,url){entradas[index]={state,url}},
 pushState(state,_title,url){entradas.splice(index+1);entradas.push({state,url});index++},
 go(delta){index+=delta;assert.ok(index>=0&&index<entradas.length)},
 back(){this.go(-1)}
};
const ctx=vm.createContext({document,window:{scrollY:90,scrollTo:v=>scroll.push(v),confirm(){confirmaciones++;return confirmacion}},location:{pathname:'/mi-cuenta.html',search:'',hash:''},
 history,crypto:{randomUUID:()=> 'qa-sesion'},URLSearchParams,Event,usuarioId:'u',formMascota:get('form-mascota'),formComunidad:{activo:{checked:false}},editandoId:null,aperturaFicha:0,retornoFicha:null,
 mascotas:[{id:'lua'},{id:'toby'}],cuidadas:[{id:'nube'}],perfilGuardando:false,cuentaBloqueada:false,formulariosConCambios:dirty,pestanaDeLaDireccion:()=>'plan',hayCambiosSinGuardar:ids=>[...dirty].some(f=>!ids||ids.includes(f.id)),
 cambiosGuardados:f=>dirty.delete(f),prepararBloqueApp(){},prepararMapaComunidad(){},mostrarInvitacionComunidad(){},actualizarContadorAlertas(){},aviso:{},mostrarAviso:(_a,m)=>messages.push(m),
 abrirFicha(m){ctx.editandoId=m?.id??null;ctx.mostrarSolo(ctx.formMascota)},verFicha(m){ctx.mostrarSolo(get('ver-ficha'),m.id)}
});
document.querySelectorAll=s=>s==='dialog[open]'?dialogs:[];
vm.runInContext(src.slice(src.indexOf('const PESTANAS ='),src.indexOf('document.querySelectorAll("#barra-pestanas button").forEach((b) =>\n  b.addEventListener')),ctx);
vm.runInContext(src.slice(src.indexOf('function mostrarSolo(parte,'),src.indexOf('document.getElementById("boton-anadir")',src.indexOf('function mostrarSolo(parte,'))),ctx);
const render=()=>ctx.recuperarRutaCuenta({state:entradas[index].state});
const back=async()=>{history.back();await render()};
const forward=async()=>{history.go(1);await render()};
const actual=()=>vm.runInContext('pestanaActual',ctx);
ctx.elegirPestana('plan',{historial:'reemplazar'});
ctx.elegirPestana('kit');ctx.elegirPestana('ajustes');assert.equal(entradas.length,3);
await back();assert.equal(actual(),'kit');await forward();assert.equal(actual(),'ajustes');
await back();await back();assert.equal(actual(),'plan');
ctx.abrirFicha({id:'lua'});assert.equal(get('form-mascota').hidden,false);assert.equal(index,1);
dirty.add(get('form-mascota'));await back();assert.equal(index,1);assert.equal(get('form-mascota').hidden,false);assert.equal(dirty.size,1);await render();
assert.equal(confirmaciones,1);confirmacion=true;await back();assert.equal(index,0);assert.equal(get('form-mascota').hidden,true);assert.equal(dirty.size,0);assert.equal(scroll.at(-1).top,90);
await forward();assert.equal(get('form-mascota').hidden,false);assert.equal(ctx.editandoId,'lua');
get('form-mascota').setAttribute('aria-busy','true');await back();assert.equal(index,1);assert.match(messages.at(-1),/termine el guardado/);await render();get('form-mascota').removeAttribute('aria-busy');
ctx.mostrarTodo();assert.equal(index,0);await render();assert.equal(get('form-mascota').hidden,true);
await forward();assert.equal(ctx.editandoId,'lua');
await back();ctx.verFicha({id:'nube'});assert.equal(get('ver-ficha').hidden,false);await back();assert.equal(get('ver-ficha').hidden,true);await forward();assert.equal(get('ver-ficha').hidden,false);
let cerrada=false;dialogs=[{contains:()=>false,dispatchEvent:e=>e.type==='cancel',close(){cerrada=true;dialogs=[]}}];await back();assert.equal(index,1);assert.equal(cerrada,true);assert.equal(get('ver-ficha').hidden,false);await render();
await back();assert.equal(get('ver-ficha').hidden,true);
ctx.abrirFicha(null);ctx.mostrarTodo();await render();await forward();assert.equal(get('form-mascota').hidden,true);
console.log('Navegación: historial de apartados, ficha editable y confiada, cancelación, guardado en curso, cierre explícito, ventana prioritaria y alta cerrada sin duplicar.');
