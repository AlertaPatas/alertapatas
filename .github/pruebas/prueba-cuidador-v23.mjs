import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../js/alerta.js',import.meta.url),'utf8').replace(/\ncargar\(\);\s*$/,'');
const nodos = new Map(), writes=[];
const el=()=>({children:[],events:{},hidden:false,disabled:false,textContent:'',checked:false,focus(){},scrollIntoView(){},after(){},
  append(...els){this.children.push(...els)},replaceChildren(){this.children=[]},addEventListener(k,f){this.events[k]=f}});
const get=id=>{if(!nodos.has(id))nodos.set(id,el());return nodos.get(id)};
const inputs=()=>get('mascotas-aceptar-lista').children.map(label=>label.children[0]);
let persistido, error, fallo;
const context=vm.createContext({
  document:{getElementById:get,createElement:el,addEventListener(){},createTextNode:t=>t,querySelectorAll:s=>s.endsWith(':checked')?inputs().filter(i=>i.checked):inputs()},
  URLSearchParams, location:{search:'?c=FICTICIO'},window:{scrollTo(){},addEventListener(){}},setInterval(){},
  estadoPublico:(a,m,t)=>{a.textContent=m;a.hidden=false;a.tipo=t},traducirError:e=>e.message,
  bd:{rpc:async(rpc,payload)=>{writes.push({rpc,payload});if(fallo)throw Error('offline');return {error}}}
});
vm.runInContext(src,context);
await new Promise(r=>setTimeout(r));   // la primera consulta, sin alerta
const asignadas=[{id:'a',nombre:'Lua'},{id:'b',nombre:'Toby'}];
function preparar(mascotas=asignadas){
  writes.length=0;error=null;fallo=false;get('responder').hidden=false;get('aviso').hidden=true;
  const inicial={cobertura_individual:true,mascotas,respuesta:null};
  context.inicial=inicial;
  vm.runInContext('alerta = inicial; pintarSeleccionMascotas();',context);
  persistido=inicial;
}
context.cargar=async()=>{context.persistido=persistido;vm.runInContext('alerta = persistido; pintarSeleccionMascotas();',context);return true;};
const responder=r=>context.responder(r);
preparar();assert.deepEqual(inputs().map(x=>x.checked),[false,false]);assert.equal(get('seleccionar-todas').hidden,false);
await responder('me_encargo');assert.equal(writes.length,0);assert.match(get('aviso').textContent,/Selecciona al menos/);
get('seleccionar-todas').events.click();assert.deepEqual(inputs().map(x=>x.checked),[true,true]);
preparar();inputs()[0].checked=true;persistido={cobertura_individual:true,respuesta:'me_encargo',mascotas:[{...asignadas[0],aceptada:true}]};
await responder('me_encargo');assert.equal(JSON.stringify(writes[0].payload.p_mascotas),'["a"]');assert.equal(get('aviso').hidden,true);
preparar();inputs()[0].checked=true;persistido={cobertura_individual:true,respuesta:'me_encargo',mascotas:[{...asignadas[1],aceptada:true}]};error={message:'ya respondido'};
await responder('me_encargo');assert.match(get('aviso').textContent,/distinta/);
preparar();inputs()[0].checked=true;persistido={cobertura_individual:true,respuesta:'no_puedo',mascotas:[]};
await responder('no_puedo');assert.equal(JSON.stringify(writes[0].payload.p_mascotas),'[]');
preparar([asignadas[0]]);assert.equal(get('seleccionar-todas').hidden,true);assert.equal(get('mascotas-aceptar').hidden,true);assert.equal(inputs().length,0);assert.equal(get('boton-me-encargo').textContent,'Yo cuido de Lua');assert.equal(writes.length,0);
fallo=true;persistido={cobertura_individual:true,respuesta:'me_encargo',mascotas:[{...asignadas[0],aceptada:true}]};
await responder('me_encargo');assert.equal(get('aviso').hidden,true);assert.equal(JSON.stringify(writes[0].payload.p_mascotas),'["a"]');
preparar([asignadas[0]]);persistido={cobertura_individual:true,respuesta:'no_puedo',mascotas:[]};
await responder('no_puedo');assert.equal(JSON.stringify(writes[0].payload.p_mascotas),'[]');
preparar([asignadas[0]]);get('responder').hidden=true;await responder('me_encargo');assert.equal(writes.length,0);
console.log('Cuidador: 10 escenarios ficticios correctos (selección explícita, parcial, concurrencia, rechazo y recuperación).');
