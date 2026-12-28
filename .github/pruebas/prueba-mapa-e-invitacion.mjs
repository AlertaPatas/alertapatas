// Mapa «Se buscan ahora»: no poder comprobarlo no es lo mismo que no haber ninguna, y hay lista. Invitación que no se pierde.
import vm from 'node:vm';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');const esperar=async()=>{for(let i=0;i<6;i++)await new Promise(r=>setTimeout(r))};
async function mapa(respuestas,leaflet=false){
  const nodos=new Map();const nuevo=()=>({hidden:true,children:[],ev:{},textContent:'',style:{},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},addEventListener(k,f){this.ev[k]=f},querySelector(){return this.ul||=nuevo()}});
  const get=id=>{if(!nodos.has(id))nodos.set(id,nuevo());return nodos.get(id)};
  const c=vm.createContext({AP_CONFIG:{url:'http://prueba',clave:'k'},window:{},setTimeout,document:{getElementById:get,createElement:nuevo,head:{append:x=>setTimeout(leaflet?x.onload:x.onerror)}},
    fetch:async u=>u.includes('/rpc/')?respuestas.shift()():{ok:false}});
  vm.runInContext(src('mapa-perdidas.js'),c);await esperar();return {get,esperar};
}
const ok=x=>()=>({ok:true,json:async()=>x}),lua={nombre:'Lua',codigo:'AB',desde:new Date().toISOString(),latitud:40,longitud:-3};
let m=await mapa([ok([])]);assert.equal(m.get('se-buscan').hidden,true,'ninguna: la sección no sale');
for(const mal of [()=>({ok:false}),()=>{throw Error('sin red')}]){
  m=await mapa([mal,ok([lua])]);assert.equal(m.get('se-buscan').hidden,false);assert.match(m.get('se-buscan-texto').textContent,/No hemos podido comprobar/);assert.equal(m.get('se-buscan-reintentar').hidden,false);
  await m.get('se-buscan-reintentar').ev.click();await m.esperar();
  assert.equal(m.get('se-buscan-reintentar').hidden,true);assert.match(m.get('se-buscan-texto').textContent,/se busca 1 mascota/);
  const lista=m.get('se-buscan-lista');assert.equal(lista.hidden,false);assert.equal(lista.open,true,'sin mapa, la lista abierta');assert.equal(lista.ul.children[0].children[0].href,'/p/AB?desde=mapa');
}
const almacen={v:'AMIGA'};let r={error:{message:'red'}};const llamadas=[];
const c=vm.createContext({localStorage:{getItem:()=>almacen.v,removeItem:()=>{almacen.v=null}},bd:{rpc:async(n,p)=>{llamadas.push(p.p_codigo);if(r==='cae')throw Error();return r}}});vm.runInContext(src('invitar.js'),c);
await c.apuntarInvitacion();assert.equal(almacen.v,'AMIGA','si falla, se guarda para otra vez');r='cae';await c.apuntarInvitacion();assert.equal(almacen.v,'AMIGA');
r={data:true};await c.apuntarInvitacion();assert.equal(almacen.v,null);await c.apuntarInvitacion();assert.equal(llamadas.length,3);
console.log('Mapa: ninguna, sin poder comprobar, reintento y lista. Invitación: se conserva hasta que llega.');
