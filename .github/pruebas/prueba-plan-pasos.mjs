// Pestaña Plan: qué dice cada paso y qué contactos salen en la tarjeta de cada mascota. Todo ficticio.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../../js/plan.js',import.meta.url),'utf8');
const ele=()=>({dataset:{},children:[],textContent:'',addEventListener(k,f){this[k]=f},setAttribute(){},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x;this.textContent=x.map(y=>y.textContent??y).join('')},click(){this.pulsado=true}});
const nodos={},ir=[],mudo=new Set();
const ctx=vm.createContext({document:{createElement:ele,getElementById:id=>nodos[id]??=ele()},mascotas:[],personas:[],permisosContactos:[],coberturaIndividualDisponible:true,comprobada:false,lista:false,
  abrirFicha:(m,s)=>ir.push('ficha '+(m?.nombre??'nueva')+' '+s),irABloquePlan:id=>ir.push(id),mascotasDe:p=>p.confianza_mascotas.map(c=>c.mascota_id),sePuedeAvisar:p=>!mudo.has(p.nombre)});
const tramo=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b));
vm.runInContext(tramo('function listaConY','const BLOQUES_KIT')+'const tarjetaComprobada=()=>comprobada,tarjetaLista=()=>lista,tarjetaDelKit=()=>false;'+tramo('function prepararTarjetaPlan','function ponerTextoPlan'),ctx);
const m=(id,nombre,dieta='Pienso')=>({id,nombre,dieta}),p=(nombre,estado,...ids)=>({nombre,estado,confianza_mascotas:ids.map(mascota_id=>({mascota_id}))});
const pasos=()=>ctx.pasosDelPlan().map(x=>[x.hecho,x.detalle,x.boton]);
const tarjeta=mascota=>{const e=ele();ctx.pintarContactosDeMascota(e,mascota);return e};
const lua=m('1','Lua'),milo=m('2','Milo');
// Cuenta vacía
assert.deepEqual(pasos()[0],[false,'Añade a la primera','Añadir mascota']);assert.equal(pasos()[1][0],false);
// Milo no tiene a nadie: se dice en el paso, en el botón y en su tarjeta
ctx.mascotas=[lua,milo];ctx.personas=[p('Marta','aceptada','1'),p('Iván','pendiente','1')];
assert.deepEqual(pasos()[0].slice(0,2),[true,'Lua · Milo']);
assert.deepEqual(pasos()[1],[false,'Milo no tiene a nadie','Elegir contacto para Milo']);
assert.equal(tarjeta(lua).textContent,'Contactos: Marta · Iván, pendiente');assert.equal(tarjeta(lua).dataset.estado,'ok');
const t=tarjeta(milo);assert.equal(t.textContent,'Sin contacto de confianza · Elegir');assert.equal(t.dataset.estado,'pendiente');
t.children[2].click();assert.equal(ir.at(-1),'ficha Milo cuidadores');
// Solo pendientes: no cuenta como cubierta
ctx.personas=[p('Marta','aceptada','1'),p('Iván','pendiente','2')];
assert.deepEqual(pasos()[1],[false,'Iván aún no ha aceptado','Revisar invitaciones']);assert.equal(tarjeta(milo).textContent,'Iván aún no ha aceptado · Revisar');
// Ya es contacto de Lua y todavía no ha respondido por Milo (SQL 89)
ctx.personas=[{...p('Marta','aceptada','1'),id:'marta'}];ctx.permisosContactos=[{persona_id:'marta',mascota_id:'2',estado:'pendiente'}];
assert.deepEqual(pasos()[1],[false,'Marta aún no ha aceptado','Revisar invitaciones']);ctx.permisosContactos=[];
// Aceptó, pero no hay forma de avisarle
ctx.personas=[p('Marta','aceptada','1','2')];mudo.add('Marta');assert.equal(tarjeta(milo).textContent,'No podemos avisar a Marta · Revisar');assert.equal(pasos()[1][0],false);mudo.clear();
// Todo hecho
ctx.comprobada=true;assert.deepEqual([...pasos().map(x=>x[0])],[true,true,true]);assert.equal(tarjeta(milo).textContent,'Contacto: Marta');
// Sin ningún contacto todavía, se abre el formulario de alta
ctx.personas=[];pasos();ctx.pasosDelPlan()[1].accion();assert.equal(ir.at(-1),'bloque-confianza');assert.equal(nodos['boton-anadir-persona'].pulsado,true);
// Listas largas
assert.equal(ctx.nombresCortos(['A','B','C','D','E']),'A, B y 3 más');
console.log('Plan: pasos, botón siguiente y contactos por mascota correctos.');
