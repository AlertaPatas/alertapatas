import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../../js/mi-cuenta.js',import.meta.url),'utf8');
const c=vm.createContext({});
vm.runInContext(s.slice(s.indexOf('function valorCanonicoFicha'),s.indexOf('function confirmarConflictosFicha')),c);
const patch=(actual,original,servidor)=>JSON.parse(JSON.stringify(c.cambiosDeFicha(actual,original,servidor)));
const inicial={nombre:'Lua',medicacion:null,dieta:'Pienso',visibilidad:{dieta:'busqueda',medicacion:'confianza'},telefono_en_placa:'perdida'};
const servidor={...inicial,telefono_en_placa:null};
assert.deepEqual(patch({...inicial,dieta:'Comida húmeda'},inicial,servidor),{cambios:{dieta:'Comida húmeda'},base:{dieta:'Pienso'}});
assert.deepEqual(patch({...inicial,visibilidad:{medicacion:'confianza',dieta:'busqueda'}},inicial,servidor),{cambios:{},base:{}});
assert.deepEqual(patch({...inicial,telefono_en_placa:'nunca'},inicial,servidor),{cambios:{telefono_en_placa:'nunca'},base:{telefono_en_placa:null}});
assert.deepEqual(patch({...inicial,dieta:null},inicial,servidor),{cambios:{dieta:null},base:{dieta:'Pienso'}});
console.log('Edición selectiva: campos independientes, orden JSON, valores por defecto y eliminación explícita.');
{
 const fuente=readFileSync(new URL('../../js/alerta.js',import.meta.url),'utf8');
 class Nodo{
   constructor(tag){this.tag=tag;this.children=[];this.textContent='';}
   append(el){this.children.push(el)}
   set innerHTML(_){this.children=[]}
 }
 const dl=new Nodo('dl');
 const ctx=vm.createContext({Node:Nodo,document:{createElement:t=>new Nodo(t),getElementById:()=>dl},
   sinAccionPersonal:a=>a.sinAccion,
   alerta:{creado_en:'2026-12-22T12:00:00Z',mensaje:'Primero',aportaciones:[
     {creado_en:'2026-12-22T12:01:00Z',mensaje:'Segundo',telefono:'600000002',lugar:'Otro lugar',latitud:40,longitud:-3}
   ]}});
 vm.runInContext(fuente.slice(fuente.indexOf('function crearEn'),fuente.indexOf('function pintarCuidados')),ctx);
 ctx.pintarDatos();
 assert.ok(dl.children.some(x=>x.textContent==='Primero'));
 assert.ok(dl.children.some(x=>x.textContent==='Segundo'));
 assert.ok(dl.children.some(x=>x.children.some(a=>a.href==='tel:600000002')));
 ctx.alerta.sinAccion=true;ctx.pintarDatos();assert.equal(dl.children.length,0);
 console.log('Aportaciones: datos iniciales y adicionales, llamada y ocultación sin acción.');
}
