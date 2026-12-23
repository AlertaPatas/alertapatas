import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../../js/tarjeta.js',import.meta.url),'utf8');
const nodos = new Map(), rutas = [], envios = [];
const el=()=>({hidden:false,events:{},dataset:{},getAttribute(){return null},focus(){},scrollIntoView(){},
  addEventListener(k,f){this.events[k]=f},querySelector(){return el()}});
const get=id=>{if(!nodos.has(id))nodos.set(id,el());return nodos.get(id)};
const elegir=get('elegir-aviso');
const rutaEmergencia=el(), rutaObjeto=el();rutaEmergencia.dataset.ruta='emergencia';rutaObjeto.dataset.ruta='objeto';
elegir.querySelectorAll=()=>[rutaEmergencia,rutaObjeto];
elegir.querySelector=()=>rutaEmergencia;
for(const id of ['form-accidente','form-objeto']) {
  const f=get(id);f.mensaje={value:'Prueba'};f.lugar={value:'Comercio'};f.telefono={value:''};
  f.email={value:''};f.que={value:'Ha tenido un accidente'};f.objeto={value:'llaves'};
}
const panel=get('intro-tarjeta');const titulo=el(),parrafo=el();
let capability=true;
const context=vm.createContext({
 document:{getElementById:get,querySelector:q=>q.endsWith('h1')?titulo:parrafo},
 codigoDeLaDireccion:()=>'FICTICIO',
 consultarQR:async()=>({personas:1,objetos:capability}),
 prepararAvisoPublico:(form,aviso,send,done,opts)=>rutas.push({form,send,done,opts}),
 bd:{rpc:(rpc,payload)=>{envios.push({rpc,payload}); return Promise.resolve({error:null})}},
 crypto:{randomUUID:()=> '11111111-1111-4111-8111-111111111111'}
});
const publico = readFileSync(new URL("../../js/publica.js",import.meta.url),"utf8");
vm.runInContext(publico.slice(publico.indexOf("function nuevoEnvioPublico"),publico.indexOf("function prepararAvisoPublico")),context);
vm.runInContext(src,context);await Promise.resolve();
assert.equal(get('opcion-objeto').hidden,false);
rutaObjeto.events.click();assert.equal(get('form-objeto').hidden,false);assert.equal(get('form-accidente').hidden,true);assert.equal(get('ayuda-112').hidden,true);
assert.match(rutas[1].opts.validar(),/teléfono o tu correo/);
get('form-objeto').email.value='test@example.com';assert.equal(rutas[1].opts.validar(),'');
await rutas[1].send();await rutas[1].send();
assert.equal(envios[0].rpc,'avisar_objeto_encontrado');assert.equal(envios[0].payload.p_solicitud,envios[1].payload.p_solicitud);
assert.equal(envios.some(e=>e.rpc==='registrar_aviso_v2'),false);
get('cambiar-ruta').events.click();rutaEmergencia.events.click();
assert.equal(get('form-objeto').hidden,true);assert.equal(get('form-accidente').hidden,false);assert.equal(get('ayuda-112').hidden,false);
await rutas[0].send(null);assert.equal(envios[2].rpc,'registrar_aviso_v2');assert.equal(envios[2].payload.p_tipo,'accidente');
await rutas[0].send(null);assert.equal(envios[2].payload.p_solicitud,envios[3].payload.p_solicitud);
capability=false;await vm.runInContext('empezar()',context);assert.equal(get('opcion-objeto').hidden,true);
vm.runInContext('elegirRuta(null)',context);rutaObjeto.events.click();assert.equal(get('form-objeto').hidden,true);
console.log('Tarjeta: 8 escenarios correctos (selección explícita, contacto, RPC independiente, reintento estable y compatibilidad).');
