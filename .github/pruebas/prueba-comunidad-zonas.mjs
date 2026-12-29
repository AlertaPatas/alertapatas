import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../../js/comunidad.js',import.meta.url),'utf8');
const fragment=(a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
let id=0, calls=[], error=null, geo=[], paints=0;
const elementos=new Map(), get=id=>{if(!elementos.has(id))elementos.set(id,{disabled:false});return elementos.get(id)};
const ctx=vm.createContext({guardandoComunidad:false,comunidadCargada:true,miembro:null, zonas:[],zonaElegida:0,
  MAX_ZONAS:5,RADIO_DEFECTO_KM:5,RADIO_MAX_KM:20,NOMBRES_ZONA:['Casa','Parque'],
  crypto:{randomUUID:()=>String(++id)},document:{getElementById:get}, Number,formComunidad:{},
  buscadorComunidad:{limpiar(){},vaciar(){}},marcarCambios(){},pintarZonas(){paints++},redondear:n=>Math.round(n*1e5)/1e5,encuadrar(){},aviso:{},mostrarAviso(){},
  pedirUbicacion:()=>new Promise(r=>geo.push(r)),
  bd:{rpc:async(r,p)=>{assert.equal(r,'guardar_comunidad_v2');calls.push(JSON.parse(JSON.stringify(p)));return {error}}}});
vm.runInContext(fragment('function moverZona(', 'function encuadrar('),ctx);
vm.runInContext(fragment('function anadirZona()', '// Ventana «¿Dejar'),ctx);
vm.runInContext(fragment('function mensajeErrorComunidad(', '// Viene de la portada'),ctx);
ctx.anadirZona();assert.equal(geo.length,0);assert.equal(ctx.zonas[0].latitud,null);
assert.match((await ctx.guardarMiembro({por_email:true})).message,/ZONAS_NO_VALIDAS/);assert.equal(calls.length,0);
ctx.moverZona(ctx.zonas[0],{lat:37.39,lng:-5.99});assert.equal(ctx.zonas[0]._confirmada,true);
ctx.anadirZona();assert.equal(ctx.zonas[1]._confirmada,false);
assert.match((await ctx.guardarMiembro({por_email:true})).message,/ZONAS_NO_VALIDAS/);
const ubicando=ctx.usarMiUbicacionComunidad();ctx.moverZona(ctx.zonas[1],{lat:38,lng:-4});geo[0]({latitud:40,longitud:-3});await ubicando;
assert.equal(ctx.zonas[1].latitud,38);
error=Error('red');assert.equal(await ctx.guardarMiembro({por_email:true}),error);
error=null;assert.equal(await ctx.guardarMiembro({por_email:true}),null);
assert.deepEqual(calls[0],calls[1]);assert.equal(calls[1].p_zonas.length,2);
assert.notEqual(calls[1].p_zonas[0].id,calls[1].p_zonas[1].id);
assert.equal(ctx.formComunidad.inert,false);
await ctx.guardarEstadoComunidad(false,null);assert.equal(calls.at(-1).p_zonas,null);
await ctx.guardarEstadoComunidad(false,[]);assert.equal(calls.at(-1).p_zonas.length,0);
console.log('Comunidad: ubicación explícita por zona, GPS tardío, guardado atómico, reintento con ids estables, baja con o sin zonas.');
