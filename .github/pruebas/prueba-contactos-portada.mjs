import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const leer = p => readFileSync(new URL('../../'+p, import.meta.url), 'utf8');
const src=leer('js/plan.js');
const hijos=[];
let focoRestaurado=0;
const foco={focus(){focoRestaurado++}};
const padre={insertBefore(a,b){hijos.splice(hijos.indexOf(a),1);hijos.splice(hijos.indexOf(b),0,a)}};
const bloque=()=>({parentNode:padre, get nextElementSibling(){return hijos[hijos.indexOf(this)+1]},contains(x){return this===confiadas&&x===foco}});
const propias=bloque(),confiadas=bloque(),mensaje={textContent:''};
hijos.push(propias,confiadas);
const ctx=vm.createContext({document:{activeElement:foco,getElementById:id=>({'bloque-mascotas':propias,'bloque-cuidadas':confiadas,'sin-mascotas':mensaje})[id]}});
vm.runInContext(src.match(/const conPuntos = .*;/)[0],ctx);
vm.runInContext(src.slice(src.indexOf('function presentarMascotasConfiadas'),src.indexOf('function actualizarPlan()')),ctx);
ctx.presentarMascotasConfiadas(true);
assert.deepEqual(hijos,[confiadas,propias]);
assert.equal(focoRestaurado,1);
assert.match(mensaje.textContent,/cuando quieras/);
ctx.presentarMascotasConfiadas(true);
assert.equal(focoRestaurado,1);
ctx.presentarMascotasConfiadas(false);
assert.deepEqual(hijos,[propias,confiadas]);
assert.match(mensaje.textContent,/Todavía/);
assert.equal(ctx.resumenContactos([],false),'No hemos podido cargar tus contactos');
assert.equal(ctx.resumenContactos([],true),'Aún no tienes contactos');
assert.equal(ctx.resumenContactos([{estado:'aceptada',nombre:'Marta'},{estado:'pendiente',nombre:'Iván'},{estado:'rechazada',nombre:'Eva'}],true),'Marta · Iván, pendiente');
assert.equal(ctx.resumenContactos([{estado:'aceptada',nombre:'Marta'},{estado:'aceptada',nombre:'Iván'}],true),'Marta · Iván');
const html=leer('mi-cuenta.html');
assert.match(html,/<strong>Contactos de confianza<\/strong><small id="resumen-cuidadores"/);
assert.doesNotMatch(html,/id="kit-coche"|id="ir-kit-ajustes"|class="kit-concepto"/);
assert.doesNotMatch(src,/ir-kit-ajustes|kit-coche/);
console.log('Contactos: prioridad de mascotas confiadas, foco, resumen de carga y kit sin funciones no disponibles.');

const confianza=leer('js/confianza.js');
const consultas=[];
const controles={};
let pintadas=0;
const carga=vm.createContext({
  usuarioId:'qa',planDatos:{contactos:true},personas:[{id:'previo'}],
  document:{getElementById:id=>controles[id]??=( {addEventListener(){}} ),querySelectorAll:()=>[]},
  bd:{from(){const q={select(){return q},eq(){return q},order(){return q},then(resolve,reject){consultas.push({resolve,reject})}};return q}},
  pintarPersonas(){pintadas++}
});
vm.runInContext(confianza.slice(confianza.indexOf('let turnoContactos = 0;'),confianza.indexOf('function pintarPersonas()')),carga);
const esperarConsulta=async()=>{await Promise.resolve();await Promise.resolve();return consultas.at(-1)};
const inicial=carga.cargarPersonas();
(await esperarConsulta()).resolve({error:Error('red')});
assert.equal(await inicial,false);assert.equal(carga.planDatos.contactos,false);assert.equal(carga.personas[0].id,'previo');
const antigua=carga.cargarPersonas();const qAntigua=await esperarConsulta();
const actual=carga.cargarPersonas();const qActual=await esperarConsulta();
qActual.resolve({data:[{id:'actual'}],error:null});assert.equal(await actual,true);
qAntigua.resolve({data:[],error:null});assert.equal(await antigua,false);
assert.equal(carga.planDatos.contactos,true);assert.equal(carga.personas[0].id,'actual');assert.equal(pintadas,2);
// «Preparado» y su marca verde, solo si en el último simulacro no faltó ayuda (js/probar-plan.js)
{
  const probar=leer('js/probar-plan.js'),estoy=leer('js/estoy-bien.js');
  const c=vm.createContext({ultimaPrueba:null});
  vm.runInContext(estoy.slice(estoy.indexOf('function resumirCoberturaAviso'),estoy.indexOf('// Se ha vuelto a preguntar')),c);
  vm.runInContext(probar.slice(probar.indexOf('function simulacroSinAyuda'),probar.indexOf('// Preparado no es lo mismo')),c);
  const con=(estados,fin='hoy')=>{c.ultimaPrueba={terminado_en:fin,avisos_cadena:[],cobertura:{individual:true,mascotas:estados.map(estado=>({estado}))}};return c.simulacroSinAyuda()};
  assert.equal(c.simulacroSinAyuda(),false);
  assert.equal(con(['confirmada','confirmada']),false);
  assert.equal(con(['confirmada','pendiente']),true);
  assert.equal(con(['pendiente']),true);
  assert.equal(con(['pendiente'],null),false,'en marcha');
  assert.equal(con([]),false,'sin mascotas');
}
