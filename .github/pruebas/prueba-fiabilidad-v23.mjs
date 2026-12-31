import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const fragment=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function entorno(){
 const nodes=new Map();
 function el(){return {dataset:{},hidden:false,disabled:false,children:[],events:{},open:false,focus(){},before(){},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},addEventListener(k,f){this.events[k]=f},showModal(){this.open=true},close(){this.open=false;this.events.close?.()}}}
 const get=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
 return {get,doc:{getElementById:get,createElement:el,querySelectorAll:()=>[]}};
}
{
 const {get,doc}=entorno();let writes=0,resolve,verified=null,errors=[];
 const fecha='2026-12-22T12:00:00Z';
 const c=vm.createContext({plegarAlBorrar:async()=>{},document:doc,usuarioId:'u',mascotas:[{id:'m',nombre:'Lua',propietario_id:'u'}],productosFisicos:[{codigo:'A',tipo:'placa',mascota_id:'m',usuario_id:'otra'},{codigo:'B',tipo:'placa',mascota_id:'m',usuario_id:'u'},{codigo:'C',tipo:'tarjeta',usuario_id:'u'}],estadoVinculos:true,revocacionDisponible:false,turnoCargarMascotas:0,placasActivadas:new Map(),pintarVinculosKit(){c.pintarProductosVinculados()},pintarBotonesPlacas(){},actualizarPlan(){},aviso:{},mostrarAviso:(_a,m,t)=>errors.push([m,t]),bd:{rpc:()=>{writes++;return new Promise(r=>resolve=r)},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:verified})})})})}});
 vm.runInContext('var casas=[{}],cartelesSinCasa=new Set();'+fragment(src('mi-cuenta.js'),'// Una fila que se abre al tocarla','function nombreProducto'),c);
 vm.runInContext(fragment(src('mi-cuenta.js'),'function nombreProducto','// Una fila por mascota'),c);
 c.pintarProductosVinculados();c.abrirRetirada('A');assert.equal(get('ventana-revocar-producto').open,false);
 c.revocacionDisponible=true;c.abrirRetirada('A');assert.equal(writes,0);get('ventana-revocar-producto').close();await get('revocar-producto-confirmar').events.click();assert.equal(writes,0);
 c.abrirRetirada('A');const action=get('revocar-producto-confirmar').events.click;const pending=action();await action();assert.equal(writes,1);resolve({data:fecha});await pending;
 assert.equal(c.productosFisicos[0].revocado_en,fecha);assert.equal(c.productosFisicos[1].revocado_en,undefined);assert.equal(c.placasActivadas.get('m'),'B');assert.equal(get('kit-productos-retirados').children.length,1);
 // Quien comparte la mascota no puede retirar la placa que activó otra persona.
 const botones=()=>get('kit-tarjeta-fisica').children.filter(f=>f.children.some(x=>x.children.some(y=>y.textContent==='La he perdido o ya no la uso'))).length;
 c.pintarProductosVinculados();assert.equal(botones(),1);   // las placas se gestionan en su apartado
 c.usuarioId='comparte';c.pintarProductosVinculados();assert.equal(botones(),0);c.usuarioId='u';c.pintarProductosVinculados();
 c.abrirRetirada('B');let p=action();resolve({error:Error()});await p;assert.equal(c.productosFisicos[1].revocado_en,undefined);assert.equal(errors.at(-1)[1],'error');assert.equal(get('ventana-revocar-producto').open,true);
 verified={revocado_en:fecha};p=action();resolve({error:Error()});await p;assert.equal(c.productosFisicos[1].revocado_en,fecha);assert.equal(c.placasActivadas.has('m'),false);assert.equal(c.productosFisicos[2].revocado_en,undefined);
 console.log('Retirada: 5 escenarios ficticios correctos (sin migración, cancelación, concurrencia, error y verificación).');
}
{
 const {get,doc}=entorno();let queries=[],renders=0;
 const c=vm.createContext({document:doc,quitarNotificaciones(){},usuarioId:'u',personasRelacionadas:async()=>new Map(),bd:{rpc:async()=>({data:[]}),from:()=>({select:()=>({order(){return this},eq(){this.open=true;return this},is(){return this},limit(n){if(this.open)return Promise.resolve({data:[]});return new Promise(r=>queries.push({n,r}))}})})},pintarAvisos:()=>renders++});
 vm.runInContext(fragment(src('avisos.js'),'let avisos =','// Guarda el estado personal'),c);
 const row=(id,extra={})=>({id,tipo:'encontrada',propietario_id:'u',...extra});
 let p=c.cargarAvisos();queries.pop().r({data:[row('a'),row('b',{tipo:'accidente',oculto:true})]});await p;
 assert.deepEqual(vm.runInContext('avisos.map(a=>a.id).join(",")',c),'b,a');
 p=c.cargarAvisos();queries.pop().r({error:Error()});await p;assert.equal(get('avisos-error-carga').hidden,false);assert.equal(renders,1);assert.equal(vm.runInContext('avisos.length',c),2);
 let p1=c.cargarAvisos(),p2=c.cargarAvisos();queries[1].r({data:[row('nuevo')]});await p2;queries[0].r({data:[row('viejo')]});await p1;queries=[];assert.equal(vm.runInContext('avisos[0].id',c),'nuevo');
 p=c.cargarAvisos();queries.pop().r({data:Array.from({length:30},(_,i)=>row(i,{oculto:true}))});await p;assert.equal(get('avisos-mas').hidden,false);get('avisos-mas').events.click();assert.equal(queries[0].n,60);queries.pop().r({data:[row('anterior')]});await new Promise(r=>setImmediate(r));assert.equal(vm.runInContext('avisos[0].id',c),'anterior');
 console.log('Bandeja: 4 escenarios ficticios correctos (prioridad, error, carrera y paginación).');
}
{
 const listeners={},docEvents=[];
 const c=vm.createContext({window:{addEventListener:(k,f)=>listeners[k]=f,matchMedia:()=>({matches:false}),navigator:{}},navigator:{},document:{dispatchEvent:e=>docEvents.push(e.type),querySelectorAll:()=>[]},Event:class{constructor(type){this.type=type}}});
 const s=src('app.js');
 vm.runInContext(s.slice(0,s.indexOf('// ---------- Invitaciones')),c);
 let prompts=0,resolve;
 listeners.beforeinstallprompt({preventDefault(){},prompt(){prompts++},userChoice:new Promise(r=>resolve=r)});
 const p=c.instalarApp();assert.equal(await c.instalarApp(),false);assert.equal(prompts,1);resolve({outcome:'accepted'});assert.equal(await p,true);assert.equal(c.appYaInstalada(),false);
 listeners.appinstalled();assert.equal(c.appYaInstalada(),true);
 listeners.beforeinstallprompt({preventDefault(){},prompt(){throw Error()},userChoice:Promise.resolve({outcome:'accepted'})});assert.equal(await c.instalarApp(),false);
 console.log('Instalación: 3 escenarios ficticios correctos (doble clic, aceptación frente a instalación y fallo).');
}
{
 const events={},urls=[];
 const c=vm.createContext({URL,self:{location:{origin:'https://test.example'},addEventListener:(k,f)=>events[k]=f,clients:{matchAll:async()=>[],openWindow:async url=>urls.push(url)}}});
 vm.runInContext(readFileSync(new URL('../../sw.js',import.meta.url),'utf8'),c);
 for(const url of ['https://otro.example','http://[','/mi-cuenta.html#avisos']){
  let done;events.notificationclick({notification:{close(){},data:{url}},waitUntil:p=>done=p});await done;
 }
 assert.deepEqual(urls,['https://test.example/mi-cuenta.html#alertas','https://test.example/mi-cuenta.html#alertas','https://test.example/mi-cuenta.html#avisos']);
 console.log('Notificaciones: 3 destinos comprobados (externo, inválido y propio).');
}
