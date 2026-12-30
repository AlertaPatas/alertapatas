// Un contacto que dice que no a la invitación (SQL 84): su tarjeta, el plan y la alerta. Y «Cómo recogerla» en la ficha.
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const trozo=(s,a,b)=>{const i=s.indexOf(a);assert.ok(i>=0,a);return s.slice(i,s.indexOf(b,i))};
const el=(t='',c='',x='')=>({textContent:x,hidden:false,disabled:false,value:'',children:[],events:{},addEventListener(k,f){this.events[k]=f},replaceChildren(...a){this.children=a},append(...a){this.children.push(...a)}});
const nodos={},get=id=>nodos[id]||=el();

// Su tarjeta en Contactos
let c=vm.createContext({document:{getElementById:get},crear:el,mascotasDe:()=>['lua'],botonesInvitar:()=>[el('a','','Enviar')]});
vm.runInContext(trozo(src('confianza.js'),'function actualizarInvitacionPersona','// Marcar o desmarcar'),c);
const textos=p=>{const z=el();c.actualizarInvitacionPersona(p,z);return z.hidden?'':z.children.map(x=>x.textContent).join('|')};
assert.equal(textos({nombre:'Nora',estado:'pendiente'}),'Enviar');
assert.equal(textos({nombre:'Nora',estado:'pendiente',rechazada_en:'x'}),'Elige a otra persona. Si Nora cambia de idea, su enlace sigue sirviendo.|Añadir otro contacto');
assert.equal(textos({nombre:'Nora',estado:'aceptada'}),'');

// En el plan no cuenta como pendiente: la mascota no tiene a nadie
const plan=src('plan.js');
c=vm.createContext({permisosContactos:[{persona_id:'luis',mascota_id:'lua',estado:'pendiente'},{persona_id:'marta',mascota_id:'lua',estado:'aceptada'}],personas:[{id:'luis',nombre:'Luis',estado:'aceptada'},{id:'marta',nombre:'Marta',estado:'aceptada'},{nombre:'Nora',estado:'pendiente',rechazada_en:'x'},{nombre:'Eva',estado:'pendiente'}],mascotasDe:()=>['lua']});
vm.runInContext(trozo(plan,'const conPuntos','\n')+'\n'+trozo(plan,'const contactosPendientesDe','// Lleva a elegir')+trozo(plan,'function resumenContactos','function actualizarPlan'),c);
assert.equal(vm.runInContext("contactosPendientesDe({id:'lua'}).map(p=>p.nombre).join()",c),'Luis,Eva','también quien ya es contacto y no ha respondido por esta mascota (SQL 89)');
assert.equal(vm.runInContext('resumenContactos(personas,true)',c),'Luis · Marta · Nora, no puede · Eva, pendiente');

// La alerta se cierra sola si después acepta
const alerta={mascota_id:'lua',creado_en:'2026-12-27T10:00:00Z'};
c=vm.createContext({mascotas:[{id:'lua',nombre:'Lua'}],personas:[]});
vm.runInContext(trozo(src('avisos.js'),'const despuesDe','function seCierraSola')+trozo(src('avisos.js'),'function haElegidoOtraPersona','\n}\n')+'\n}',c);
const cerrada=p=>{c.personas=[{confianza_mascotas:[{mascota_id:'lua',creado_en:'2026-12-01T10:00:00Z'}],...p}];return c.haElegidoOtraPersona(alerta)};
assert.equal(cerrada({estado:'pendiente',rechazada_en:'x'}),false);
assert.equal(cerrada({estado:'aceptada',aceptada_en:'2026-12-01T10:00:00Z'}),false);
assert.equal(cerrada({estado:'aceptada',aceptada_en:'2026-12-28T10:00:00Z'}),true);

// «Cómo recogerla»: no se guarda si no ha cambiado, ni si no se ha podido leer lo que había
let fila={texto:'Pablo tiene llaves',actualizada_en:'v1'},falla=null;const guardados=[];
c=vm.createContext({document:{getElementById:get},bd:{from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:fila,error:falla})})})}),rpc:async(r,p)=>{guardados.push(p);return falla?{error:falla}:{data:p.p_texto?'v2':null}}}});
vm.runInContext(src('carta.js').slice(src('carta.js').indexOf('// ---------- «Cómo recogerla»')),c);
const campo=get('f-recogida');
await c.cargarRecogida({id:'lua'});assert.equal(campo.value,'Pablo tiene llaves');await c.guardarRecogida('lua');assert.equal(guardados.length,0);
campo.value='Eva tiene llaves';await c.guardarRecogida('lua');assert.equal(guardados[0].p_version,'v1');await c.guardarRecogida('lua');assert.equal(guardados.length,1);
campo.value='';falla=Error('RECOGIDA_CAMBIADA');await assert.rejects(c.guardarRecogida('lua'));falla=null;await c.guardarRecogida('lua');assert.equal(guardados.at(-1).p_version,'v2');
falla=Error('sin conexión');await c.cargarRecogida({id:'lua'});assert.equal(campo.disabled,true);assert.equal(get('recogida-estado').hidden,false);campo.value='x';const antes=guardados.length;await c.guardarRecogida('lua');assert.equal(guardados.length,antes);
falla=null;await c.cargarRecogida(null);assert.equal(campo.disabled,false);campo.value='Nueva';await c.guardarRecogida('nueva');assert.equal(guardados.at(-1).p_version,null);
console.log('Contacto que no puede: tarjeta, plan y alerta; y «Cómo recogerla» se guarda solo si cambia y sin pisar nada.');
