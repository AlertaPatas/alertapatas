// Plan con una mascota en búsqueda: se queda en una línea hasta que se abre, salvo con un simulacro en marcha. Todo ficticio.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const src=readFileSync(new URL('../../js/plan.js',import.meta.url),'utf8');
const nodos={},nodo=id=>nodos[id]??={textContent:'',setAttribute(){},focus(){this.enfocado=true},addEventListener(k,f){this[k]=f}};
const clases=new Set(),caja={classList:{toggle:(c,si)=>si?clases.add(c):clases.delete(c)}};
const ctx=vm.createContext({document:{getElementById:nodo},mascotas:[],ultimaPrueba:null,lista:false,coberturaDeMascota:m=>m.contactos??[],tieneCuidadoBasico:m=>!!m.dieta,ponerTextoPlan:(id,t)=>{nodo(id).textContent=t}});
ctx.actualizarPlan=()=>vm.runInContext('plegarPlanEnBusqueda(caja,2)',ctx);ctx.caja=caja;
vm.runInContext('const tarjetaLista=()=>lista;'+src.slice(src.indexOf('const planEmpezado'),src.indexOf('document.querySelectorAll("[data-plan-ir]")')),ctx);
const plegado=()=>{ctx.actualizarPlan();return clases.has('estado-plan--plegado')};
assert.equal(plegado(),false);
ctx.mascotas=[{modo_perdida:true}];assert.equal(plegado(),true);assert.equal(nodo('estado-plan-abrir').hidden,false);assert.equal(nodo('estado-plan-resumen').textContent,'Faltan 2 pasos');
ctx.ultimaPrueba={terminado_en:null};assert.equal(plegado(),false);
ctx.ultimaPrueba={terminado_en:'2026-12-01'};assert.equal(plegado(),true);
nodo('estado-plan-abrir').click();assert.equal(clases.has('estado-plan--plegado'),false);assert.equal(nodo('estado-plan-titulo').enfocado,true);
// «Te quedan tres pasos» en cuanto hay algo hecho para alguna mascota
const empezado=()=>vm.runInContext('planEmpezado()',ctx);
ctx.mascotas=[{}];assert.equal(empezado(),false);ctx.mascotas=[{},{dieta:'Pienso'}];assert.equal(empezado(),true);
ctx.mascotas=[{contactos:['Marta']}];assert.equal(empezado(),true);ctx.mascotas=[];ctx.lista=true;assert.equal(empezado(),true);
console.log('Plan en una línea durante la búsqueda: correcto.');
