// «Añadir al kit»: qué QR vale, y que con uno que no sirve se sigue mirando (js/escaner.js)
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src=readFileSync(new URL('../../js/escaner.js',import.meta.url),'utf8');
const nodo=()=>({classList:{add(){},remove(){},contains(){}},addEventListener(){},getContext(){},set srcObject(x){}});
const nodos=new Map(),get=id=>{if(!nodos.has(id))nodos.set(id,nodo());return nodos.get(id)};
const destinos=[];let dicho='',estado={data:{tipo:'tarjeta'},error:null};
const ctx=vm.createContext({URL,setTimeout,window:{addEventListener(){}},navigator:{},location:{hostname:'copia.pages.dev',assign:s=>destinos.push(s)},
  document:{getElementById:get,createElement:nodo,addEventListener(){}},mostrarAviso:(n,t)=>{dicho=t},bd:{rpc:async()=>estado},
  productosFisicos:[{codigo:'MIA1',revocado_en:null},{codigo:'LIBRE1',liberado_en:'x'}]});
vm.runInContext(src,ctx);
for(const [t,c] of [['HTTPS://ALERTAPATAS.ES/t/ab12','AB12'],['https://alertapatas.es/p/AB12/','AB12'],['https://v2.alertapatas.es/c/AB12','AB12'],['https://copia.pages.dev/activar.html?c=ab12','AB12'],
  ['https://otraalertapatas.es/t/AB12',null],['https://alertapatas.es.malo.com/t/AB12',null],['https://alertapatas.es/ayuda',null],['javascript:alert(1)',null],['hola',null],['https://alertapatas.es/activar.html?c=a-b',null]])
  assert.equal(ctx.codigoDeQR(t),c,t);
const turno=vm.runInContext('turnoEscaner',ctx),leer=c=>ctx.atenderQR('https://alertapatas.es/t/'+c,turno);
assert.equal(await ctx.atenderQR('https://example.com',turno),false);assert.match(dicho,/no es de AlertaPatas/);
assert.equal(await leer('MIA1'),false);assert.match(dicho,/ya está en tu kit/);
estado={data:null,error:null};assert.equal(await leer('IMP1'),false);assert.match(dicho,/algo impreso/);assert.deepEqual(destinos,[]);
estado={data:{tipo:'placa'},error:null};assert.equal(await leer('LIBRE1'),true);
assert.deepEqual(destinos,['/activar.html?c=LIBRE1']);
assert.equal(await leer('TARDE1'),true);assert.equal(destinos.length,1,'si se cerró mientras tanto, no se va a ningún sitio');
console.log('Escáner: solo valen los QR de AlertaPatas sin estrenar o en espera.');
