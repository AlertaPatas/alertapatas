import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src = n => readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const conexion = src('conexion.js');
const fragment = conexion.slice(conexion.indexOf('function mostrarProductoRetirado('));
let estado, error;
function el(tag='div') { return {tag,hidden:true,children:[],classList:{add(c){this[c]=true}},attrs:{},events:{},append(...nodes){this.children.push(...nodes)},replaceChildren(...nodes){this.children=nodes},setAttribute(k,v){this.attrs[k]=v},focus(){this.focused=true},addEventListener(k,f){this.events[k]=f}}; }
const priority=el(), caja=el();priority.hidden=false;caja.parentElement={querySelector:s=>s==='.emergencia--prioritaria'?priority:null};
const nodes=new Map();
const get=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
const ctx=vm.createContext({document:{createElement:el,getElementById:get},bd:{rpc:async()=>({data:estado,error})},location:{search:'?c=TEST1234'},URLSearchParams});
vm.runInContext(fragment,ctx);
for (const [tipo,palabra] of [['placa','placa'],['tarjeta','tarjeta o llavero'],['cartel','cartel']]) {
 priority.hidden=false;caja.hidden=true;estado={tipo,activado:true,revocado:true};
 assert.equal(await ctx.mostrarSinActivar('TEST1234',caja,tipo),true);
 assert.equal(caja.hidden,false);assert.equal(caja.children[1].textContent,'Este QR está desactivado');assert.equal(caja.children[1].focused,true);
 assert.match(caja.children[2].textContent,new RegExp(palabra));
 const ayuda=caja.children[3];assert.equal(ayuda.children[2].href,'tel:112');
 assert.equal(priority.hidden,true);assert.equal(caja.children.length,4);
 assert.equal(caja.children.filter(n=>n.tag==='form').length,0);
}
priority.hidden=false;caja.hidden=true;
estado={tipo:'placa',activado:true,revocado:true};
assert.equal(await ctx.mostrarSinActivar('TEST1234',caja,'tarjeta'),false);assert.equal(priority.hidden,false);
estado={tipo:'placa',activado:true,revocado:false};
assert.equal(await ctx.mostrarSinActivar('TEST1234',caja,'placa'),false);assert.equal(priority.hidden,false);
estado={tipo:'placa',activado:true,revocado:false,liberado:true};caja.hidden=true;
assert.equal(await ctx.mostrarSinActivar('TEST1234',caja,'placa'),true);
assert.equal(caja.children[1].textContent,'Esta placa no está vinculada');
assert.equal(caja.children[4].href,'/activar.html?c=TEST1234');
assert.equal(caja.children[3].children[2].href,'tel:112');
priority.hidden=false;error=Error('sin conexión');await assert.rejects(ctx.mostrarSinActivar('TEST1234',caja,'placa'));assert.equal(priority.hidden,false);
error=null;estado={tipo:'placa',activado:true,revocado:true};vm.runInContext(src('activar.js').replace(/\nempezar\(\);\s*$/,''),ctx);
await ctx.empezar();
assert.equal(get('introduccion-activar').hidden,true);
assert.equal(get('producto-retirado').hidden,false);
assert.equal(get('producto-retirado').children[3].children[2].href,'tel:112');assert.equal(get('form-activar').hidden,true);
console.log('QR retirado: 8 escenarios ficticios correctos (3 productos, tipo incorrecto, activo, error y activación).');
