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
// Zona del cartel de búsqueda: sale del punto ya marcado y se recuerda; no se vuelve a pedir
{
  const memoria=new Map(),llamadas=[];let respuesta={address:'FERNAN NUÑEZ',tip_via:'PASEO',muni:'Madrid',portalNumber:20,lat:40.4157,lng:-3.6793};
  const c=vm.createContext({URLSearchParams,AbortController,setTimeout,clearTimeout,localStorage:{getItem:k=>memoria.get(k)??null,setItem:(k,v)=>memoria.set(k,v)},
    fetch:async u=>{llamadas.push(new URL(u));if(!respuesta)throw Error('sin red');return{ok:true,json:async()=>respuesta}}});
  vm.runInContext(leer('js/buscar-direccion.js'),c);
  const m={id:'m1',perdida_desde:'2026-12-30',busqueda_latitud:40.41571,busqueda_longitud:-3.67931},campo={};
  let z=c.prepararZonaCartel(m,campo);await z.lista;z.guardar();
  assert.equal(campo.value,'Paseo Fernan Nuñez, Madrid','la calle, sin número');assert.equal(llamadas[0].searchParams.get('lat'),'40.4157');
  z=c.prepararZonaCartel(m,campo);await z.lista;assert.equal(campo.value,'Paseo Fernan Nuñez, Madrid');assert.equal(llamadas.length,1,'la segunda vez ya se sabe');
  campo.value='Parque del Retiro';campo.oninput();z.guardar();
  c.prepararZonaCartel(m,campo);assert.equal(campo.value,'Parque del Retiro','manda lo que escribió la persona');
  z=c.prepararZonaCartel({...m,busqueda_latitud:40.45},campo);await z.lista;assert.equal(campo.value,'Madrid','otro sitio se mira de nuevo; lejos de un portal, solo el municipio');
  z=c.prepararZonaCartel({id:'m2',zona_latitud:40.4157,zona_longitud:-3.6793},campo);await z.lista;assert.equal(campo.value,'Madrid','de la zona aproximada no se saca una calle');
  z=c.prepararZonaCartel({...m,id:'m3'},campo);campo.value='Mi barrio';campo.oninput();await z.lista;assert.equal(campo.value,'Mi barrio','una respuesta tardía no pisa lo escrito');
  const n=llamadas.length;z=c.prepararZonaCartel({id:'m4'},campo);await z.lista;assert.equal(campo.value,'');assert.equal(llamadas.length,n,'sin sitio no se pregunta');
  respuesta=null;z=c.prepararZonaCartel({...m,id:'m5'},campo);await z.lista;z.guardar();assert.equal(campo.value,'');assert.equal(memoria.has('alertapatas-cartel-m5'),false,'si falla, se reintenta otro día');
}
