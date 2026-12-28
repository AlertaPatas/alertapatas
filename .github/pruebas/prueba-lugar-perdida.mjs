import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const s=readFileSync(new URL('../../js/perdida.js',import.meta.url),'utf8');
const nodos=new Map(),eventos={},geo=[];
const get=id=>{if(!nodos.has(id))nodos.set(id,{textContent:'',disabled:false,hidden:false,addEventListener(k,f){this[k]=f}});return nodos.get(id)};
const sin_lugar=get('sin_lugar'),com=Object.assign(get('avisar_comunidad'),{checked:true}),form={sin_lugar,avisar_comunidad:com};
let marcador, mapa, fallo=false;
const L={
 map(){mapa={setView(){return this},on(k,f){eventos[k]=f},invalidateSize(){}};return mapa},
 tileLayer(){return{addTo(){}}},
 divIcon(){},
 marker(sitio){marcador={p:{lat:sitio[0],lng:sitio[1]},setLatLng(x){this.p=Array.isArray(x)?{lat:x[0],lng:x[1]}:x},getLatLng(){return this.p},addTo(){return this},on(k,f){eventos[k]=f}};return marcador}
};
const ctx=vm.createContext({L,lugarBorrador:null,capaDelMapa:()=>L.tileLayer(),mapa:null,punto:null,CENTRO_ESPANA:[40,-3],form,document:{getElementById:get,createElement:()=>({}),head:{append(){}}},cargarScript:async()=>{if(fallo)throw Error('offline')},pedirUbicacion:()=>new Promise(r=>geo.push(r)),setTimeout:f=>f(),propio:t=>Error(t)});
vm.runInContext(s.slice(s.indexOf('// ---------- Mapa ----------'),s.indexOf('// ---------- Foto ----------')),ctx);
await ctx.prepararMapa();
assert.equal(geo.length,0,'No pedir ubicación automáticamente');
assert.throws(()=>ctx.lugarParaBusqueda(),/Marca en el mapa/);
const pendiente=ctx.ponerEnMiUbicacion();
eventos.click({latlng:{lat:41,lng:2}});
geo.shift()({latitud:42,longitud:3});
await pendiente;
assert.equal(ctx.lugarParaBusqueda().lat,41,'Un GPS tardío no sustituye lo elegido');
const elegida=ctx.lugarParaBusqueda();
eventos.click({latlng:{lat:45,lng:5}});
assert.equal(elegida.lat,41,'La selección capturada no cambia');
const ignorar=ctx.ponerEnMiUbicacion();
sin_lugar.checked=true;sin_lugar.change();
geo.shift()({latitud:10,longitud:20});await ignorar;
assert.equal(ctx.lugarParaBusqueda(),null);
sin_lugar.checked=false;sin_lugar.change();
assert.equal(ctx.lugarParaBusqueda().lat,45);
const otra=ctx.ponerEnMiUbicacion();geo.shift()({latitud:44,longitud:6});await otra;
assert.equal(ctx.lugarParaBusqueda().lat,44);
fallo=true;await ctx.prepararMapa();
assert.throws(()=>ctx.lugarParaBusqueda(),/Marca en el mapa/);
sin_lugar.checked=true;assert.equal(ctx.lugarParaBusqueda(),null);
assert.match(get('perdida-estado-mapa').textContent,/No hemos podido cargar/);
// Avisar a la Comunidad: manda lo que eligió la persona, no si se sabe el lugar
const lugar=v=>{sin_lugar.checked=v;sin_lugar.change()},elige=v=>{com.checked=v;com.change()};
for(const elegido of [true,false]){
  lugar(false);elige(elegido);
  for(let i=0;i<2;i++){   // ida y vuelta, dos veces
    lugar(true);assert.equal(com.checked,false,'sin lugar no se avisa');assert.equal(com.disabled,true);
    lugar(false);assert.equal(com.checked,elegido,'al volver a saber el lugar se conserva la elección');assert.equal(com.disabled,false);
  }
}
fallo=false;await ctx.prepararMapa();eventos.click({latlng:{lat:41,lng:2}});assert.equal(com.checked,false,'marcar el mapa no activa la difusión');
console.log('Búsqueda provisional: elección de la Comunidad, GPS explícito, selección tardía, copia, sin zona y mapa no disponible.');
