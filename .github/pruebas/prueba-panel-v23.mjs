// Pruebas de presentación y navegación de V2.3. Sin red, datos ni navegador reales.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const source = name => readFileSync(fileURLToPath(new URL('../../js/'+name, import.meta.url)), 'utf8');
const cuenta=source('mi-cuenta.js'), confianza=source('confianza.js'), propietarios=source('propietarios.js');
const fragment=(s,ini,fin)=>s.slice(s.indexOf(ini),s.indexOf(fin,s.indexOf(ini)));
const ids=new Map(), scrolls=[], log=[], classes=new Set();
let doc;
function elem(tag='DIV',id=''){
  return {tagName:tag.toUpperCase(),id,hidden:false,disabled:false,isConnected:true,children:[],dataset:{},attrs:{},events:{},textContent:'',
    append(...n){this.children.push(...n)},replaceChildren(...n){this.children=n.flatMap(x=>x.tagName==='FRAGMENT'?x.children:[x])},
    addEventListener(k,f){this.events[k]=f},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},
    focus(){doc.activeElement=this},getClientRects(){return this.hidden?[]:[{}]},scrollIntoView(v){scrolls.push(v)},
    classList:{toggle(k,v){v?classes.add(k):classes.delete(k)},remove(k){classes.delete(k)}}};
}
const get=id=>{if(!ids.has(id))ids.set(id,elem('div',id));return ids.get(id)};
const tabs=['plan','kit','alertas','ajustes'].map(p=>{const e=elem('button');e.dataset.pestana=p;return e});
const allButtons=()=>['lista-mascotas','lista-mascotas-busqueda'].flatMap(id=>get(id).children.flatMap(card=>card.children.flatMap(x=>x.children))).filter(e=>e.dataset?.abrirMascota);
doc={getElementById:get,createElement:t=>elem(t),createDocumentFragment:()=>elem('fragment'),body:elem('body'),activeElement:elem(),
    querySelectorAll:s=>s==='[data-abrir-mascota]'?allButtons():s==='#barra-pestanas button'?tabs:[]};
let photoCalls=[],photoAuto=true, planCalls=0, esperaError=null, esperaPending=null, writes=0, ownerResolvers=[];
const ctx=vm.createContext({
 document:doc,window:{scrollY:322,scrollTo:v=>scrolls.push(v)},location:{pathname:'/mi-cuenta',search:''},history:{replaceState(){},pushState(){}}, crypto:{randomUUID:()=> "qa-ruta"}, URLSearchParams,editandoId:null,
 formMascota:get('form-mascota'),formComunidad:{activo:{checked:false}},mascotas:[],planDatos:{mascotas:true},
 turnoPintarMascotas:0,aperturaFicha:0,retornoFicha:null,pintarBotonesPlacas(){},pintarAvisosSinFoto(){},actualizarPlan(){planCalls++},
 fotoDePerfil:()=>null,nombreDeEspecie:()=> 'Gato',emojiDeEspecie:()=> '🐈',barraModoBusqueda:()=>elem('div'),abrirFicha(){},
 enlacesDeFotos:()=>photoAuto?Promise.resolve({}):new Promise(r=>photoCalls.push(r)),
 prepararBloqueApp(){},prepararMapaComunidad(){},mostrarInvitacionComunidad(){},actualizarContadorAlertas(){},
 aviso:{},usuarioId:'u',mostrarAviso:(_a,m,t)=>log.push([m,t]),traducirError:e=>e.message,
 bd:{from(t){return {
   update(){writes++;return {eq:()=>esperaPending||Promise.resolve({error:esperaError})}},
   select(){return {eq(){return {is:()=>({order:()=>Promise.resolve({data:[]})}),order:()=>new Promise(r=>ownerResolvers.push(r)),maybeSingle:()=>new Promise(r=>ownerResolvers.push(r))}}}}
 }}}
});
vm.runInContext(fragment(cuenta,'async function pintarMascotas()','// Recuadros amarillos'),ctx);
vm.runInContext(fragment(cuenta,'const PESTANAS =','document.querySelectorAll("#barra-pestanas button").forEach((b) =>\n  b.addEventListener'),ctx);
vm.runInContext(fragment(cuenta,'function mostrarSolo(parte, mascotaVer = null)','document.getElementById("boton-anadir")'),ctx);
vm.runInContext(fragment(confianza,'let esperaGuardada =','// Formulario dentro de la tarjeta'),ctx);
vm.runInContext(fragment(propietarios,'async function pintarPropietarios','document.getElementById("boton-invitar-propietario").addEventListener'),ctx);
const m=(id,b=false)=>({id,nombre:id,modo_perdida:b,fotos:[]});
const render=async ms=>{ctx.mascotas=ms;await vm.runInContext('pintarMascotas()',ctx)};
const names=id=>get(id).children.map(c=>c.children[1].children[0].textContent);
await render([m('Lua'),m('Toby',true),m('Nube')]);
assert.deepEqual(names('lista-mascotas'),['Lua','Nube']);assert.deepEqual(names('lista-mascotas-busqueda'),['Toby']);assert.equal(get('bloque-busquedas-activas').hidden,false);assert.equal(get('titulo-mis-mascotas').textContent,'Otras mascotas');
await render([m('Toby',true)]);assert.equal(get('todas-en-busqueda').hidden,false);assert.deepEqual(names('lista-mascotas'),[]);
await render([m('Toby')]);assert.equal(get('bloque-busquedas-activas').hidden,true);assert.equal(get('titulo-mis-mascotas').textContent,'Mis mascotas');
await render([]);assert.equal(get('sin-mascotas').hidden,false);
photoAuto=false;ctx.mascotas=[m('Antiguo',true)];const old=vm.runInContext('pintarMascotas()',ctx);ctx.mascotas=[m('Nuevo')];const latest=vm.runInContext('pintarMascotas()',ctx);photoCalls[1]({});await latest;photoCalls[0]({});await old;assert.deepEqual(names('lista-mascotas'),['Nuevo']);assert.equal(get('bloque-busquedas-activas').hidden,true);
photoAuto=true;doc.activeElement=allButtons()[0];await render([m('Nuevo')]);assert.equal(doc.activeElement,allButtons()[0]);
const origen=doc.activeElement;
vm.runInContext('mostrarSolo(formMascota)',ctx);assert(classes.has('con-ficha'));assert.equal(get('apartado-plan').hidden,true);assert.equal(get('form-mascota').hidden,false);
vm.runInContext('mostrarTodo()',ctx);assert(!classes.has('con-ficha'));assert.equal(get('apartado-plan').hidden,false);assert.equal(scrolls.at(-1).top,322);assert.equal(doc.activeElement,origen);
const heading=elem('h2');ctx.heading=heading;vm.runInContext('enfocarFicha(heading)',ctx);assert.equal(heading.tabIndex,-1);assert.equal(doc.activeElement,heading);assert.equal(scrolls.at(-1).top,0);
const control=get('espera-cadena');vm.runInContext('mostrarEspera(15)',ctx);control.value='30';esperaError={message:'Fallo simulado'};await control.events.change({target:control});assert.equal(control.value,'15');assert.equal(control.disabled,false);assert.equal(log.at(-1)[1],'error');
esperaError=null;let finish;esperaPending=new Promise(r=>finish=r);control.value='10';const saving=control.events.change({target:control});assert.equal(control.disabled,true);const before=writes;await control.events.change({target:control});assert.equal(writes,before);finish({error:null});await saving;assert.equal(control.value,'10');assert.equal(control.disabled,false);
ctx.mascotaOwner={id:'a',propietario_id:'u'};const staleOwner=vm.runInContext('++aperturaFicha; pintarPropietarios(mascotaOwner)',ctx);ctx.mascotaOwner={id:'b',propietario_id:'u'};const newOwner=vm.runInContext('++aperturaFicha; pintarPropietarios(mascotaOwner)',ctx);ownerResolvers[2]({data:[]});ownerResolvers[3]({data:{nombre:'Propietario nuevo'}});await newOwner;ownerResolvers[0]({data:[{usuario_id:'otro',propietarios:{nombre:'Antiguo'}}]});ownerResolvers[1]({data:{nombre:'Anterior'}});await staleOwner;assert.equal(get('boton-dejar-mascota').hidden,true);
const html=readFileSync(fileURLToPath(new URL('../../mi-cuenta.html',import.meta.url)),'utf8');
assert(html.indexOf('id="alerta-activa"')<html.indexOf('id="bloque-busquedas-activas"'));assert(html.indexOf('id="bloque-busquedas-activas"')<html.indexOf('id="estado-plan"'));
console.log('Panel V2.3: 12 escenarios ficticios correctos (búsquedas, listas vacías, carrera, foco, retorno, guardado y propietarios).');
