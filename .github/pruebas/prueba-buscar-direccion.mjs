// «Buscar dirección»: respuestas como las de CartoCiudad (sin red)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const leer=f=>readFileSync(new URL('../../'+f,import.meta.url),'utf8');
const pedidas=[];
const ctx=vm.createContext({URLSearchParams,AbortController,setTimeout,clearTimeout,fetch:async(u,o)=>{pedidas.push([new URL(u),o]);return{ok:true,json:async()=>({lat:40.42,lng:-3.7})}}});
vm.runInContext(leer('js/buscar-direccion.js'),ctx);
const portal=(n,mas)=>({id:'p'+n,type:'portal',address:`CALLE MAYOR ${n}, Alcalá de Henares`,portalNumber:n,postalCode:'28801',province:'Madrid',lat:40.48,lng:-3.36,...mas});
const ids=(t,d)=>[...ctx.ordenarDirecciones(t,d)].map(x=>x.id).join();
assert.equal(ids('mayor 10',[portal(10),portal(11),portal(12)]),'p10','sobran los portales vecinos');
assert.equal(ids('mayor 999',[portal(10),portal(11)]),'p10,p11','sin ese número, se enseñan los parecidos');
assert.equal(ids('alcobendas',[{id:'a',type:'poblacion',address:'Alcobendas, Alcobendas',poblacion:'Alcobendas',muni:'Alcobendas'},{id:'b',type:'Municipio',address:'Alcobendas, Madrid',muni:'Alcobendas'}]),'a');
assert.equal(ids('x',null),'');
assert.equal(ctx.lugarDeDireccion({type:'callejero',address:'CALLE MAYOR, Alcobendas',province:'Madrid'}),'Madrid');
assert.equal(ctx.nombreDeDireccion(portal(10)),'Calle Mayor 10, Alcalá de Henares');
assert.equal(ctx.nombreDeDireccion({address:'CALLE ALFONSO XIII, Cal Mayoral (Olot)'}),'Calle Alfonso XIII, Cal Mayoral (Olot)');
assert.equal(ctx.lugarDeDireccion({type:'callejero',address:'CALLE GRAN VIA, Madrid',postalCode:'28008 28013',province:'Madrid'}),'');
// El portal ya trae su sitio; la calle hay que pedirla aparte. Sin sitio (0,0) no se inventa
assert.equal((await ctx.sitioDeDireccion(portal(10)))[0],40.48);assert.equal(pedidas.length,0);
assert.equal((await ctx.sitioDeDireccion({id:'9',type:'callejero',address:'GRAN VIA',lat:0,lng:0}))[0],40.42);
assert.equal(pedidas[0][0].searchParams.get('type'),'callejero');
assert.equal(pedidas[0][1].credentials,'omit');assert.equal(pedidas[0][1].referrerPolicy,'no-referrer');
ctx.fetch=async()=>({ok:true,json:async()=>({lat:0,lng:0})});
assert.equal(await ctx.sitioDeDireccion({id:'9',type:'callejero',address:'X',lat:0,lng:0}),null);
// Se explica en Privacidad y está en las dos páginas con mapas donde se elige un punto
assert.match(leer('privacidad.html'),/<strong>Buscar dirección:<\/strong>[^]*?CartoCiudad/);
for(const p of ['perdida.html','mi-cuenta.html'])assert.match(leer(p),/js\/buscar-direccion\.js/);
console.log('Buscar dirección: portales exactos, pueblos sin repetir, nombres legibles, sitio no válido y privacidad.');
