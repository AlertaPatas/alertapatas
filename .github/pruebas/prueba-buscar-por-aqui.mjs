// «Buscar por aquí» no puede volver a activar la difusión a la Comunidad. Página real, sin red ni Supabase.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const fuente=readFileSync(new URL('../../js/comunidad.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../../mi-cuenta.html',import.meta.url),'utf8');
for(const id of ['ventana-buscar-aqui','buscar-aqui-nombre','buscar-aqui-nota','buscar-aqui-avisar'])assert(html.includes('id="'+id+'"'),id);
const elementos=new Map(),get=id=>{if(!elementos.has(id))elementos.set(id,{});return elementos.get(id)};
let respuesta,guardado,cambios,avisos=[];
Object.assign(get('ventana-buscar-aqui'),{open:false,addEventListener(_t,f){this.cerrar=f},showModal(){this.returnValue=respuesta;this.cerrar()}});
const ctx=vm.createContext({document:{getElementById:get},redondear:n=>n,solicitudes:new Map(),aviso:{},COMUNIDAD_PENDIENTE:'',traducirError:e=>e.message,
  cargarMascotas:async()=>true,mostrarAviso:(_a,t)=>avisos.push(t),
  bd:{from:()=>({update(c){cambios=c;return{eq:()=>({select:()=>({maybeSingle:async()=>{if(guardado)Object.assign(guardado,c);return{data:guardado&&{avisar_comunidad:guardado.avisar_comunidad},error:null}}})})}}})}});
vm.runInContext(fuente.slice(fuente.indexOf('async function moverBusqueda')),ctx);
const pulsar=async(enPantalla,enCuenta,boton)=>{cambios=null;guardado={avisar_comunidad:enCuenta};respuesta=boton;ctx.m={id:'a',nombre:'Luna',avisar_comunidad:enPantalla};await vm.runInContext('buscarPorAqui(m,40,-3)',ctx)};

await pulsar(false,false,'mover');
assert.equal(guardado.avisar_comunidad,false);assert.equal(guardado.busqueda_latitud,40);
assert.equal(get('buscar-aqui-avisar').hidden,false);assert.doesNotMatch(avisos.at(-1),/Avisamos a la Comunidad/);
await pulsar(false,false,'avisar');assert.equal(guardado.avisar_comunidad,true);assert.match(avisos.at(-1),/Avisamos a la Comunidad/);
await pulsar(true,true,'mover');assert.equal(guardado.avisar_comunidad,true);assert.equal(get('buscar-aqui-avisar').hidden,true);
// Otro propietario la desactivó y esta pantalla aún no lo sabe: manda lo guardado.
await pulsar(true,false,'mover');assert.equal(guardado.avisar_comunidad,false);assert.doesNotMatch(avisos.at(-1),/Avisamos a la Comunidad/);
for(const b of ['','cancelar']){await pulsar(false,false,b);assert.equal(cambios,null)}
// «Nuevo avistamiento» sigue guardando la casilla
ctx.preguntarDondeSePerdio=async()=>({latitud:41,longitud:2,avisar:false});
guardado={avisar_comunidad:true};await vm.runInContext('moverBusqueda(m)',ctx);assert.equal(guardado.avisar_comunidad,false);
console.log('Buscar por aquí: la difusión solo se activa si se pide.');
