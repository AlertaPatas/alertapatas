// Alertas: qué queda en «Pendientes» y qué pasa solo a «Anteriores» (js/avisos.js).
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../../js/avisos.js',import.meta.url),'utf8');
const trozo=src.slice(src.indexOf('let avisos ='),src.indexOf('const TEXTO_AVISO'));
const ctx=vm.createContext({usuarioId:'u',mascotas:[{id:'lua',nombre:'Lua'},{id:'toby',nombre:'Toby'}],personas:[]});
vm.runInContext(trozo+';globalThis.clasificar=(lista)=>{avisos=lista;return lista.map(a=>esAnterior(a))}',ctx);
const hace=dias=>new Date(Date.now()-dias*86400000).toISOString();
const a=(tipo,dias,leido,extra={})=>({tipo,creado_en:hace(dias),leido,oculto:false,mascota_id:'lua',propietario_id:'u',mascotas:{},...extra});
const una=x=>ctx.clasificar([x])[0];
let n=0; const es=(valor,esperado,que)=>{assert.equal(valor,esperado,que);n++};

es(una(a('accidente',30,true)),false,'una emergencia abierta nunca se aparta');
es(una(a('accidente',30,true,{oculto:true})),false,'ni aunque estuviera marcada');
es(una(a('accidente',1,false,{terminado_en:hace(0)})),true,'se cierra al terminar');
for (const tipo of ['escaneo','perdida','en_casa','busqueda_quitada','traspaso_mascota']) {
  es(una(a(tipo,20,false)),false,tipo+' sin leer'); es(una(a(tipo,0,true)),true,tipo+' leída');
}
es(una(a('encontrada',1,true)),false,'leída no es resuelta');
es(una(a('encontrada',1,false,{oculto:true})),true,'«Ya está resuelta»');
es(una(a('encontrada',8,true)),true,'leída y con más de 7 días');
es(una(a('encontrada',8,false)),false,'sin leer no caduca');
es(una(a('encontrada',8,true,{mascotas:{modo_perdida:true}})),false,'si se sigue buscando, no caduca');
es(ctx.clasificar([a('en_casa',0,false),a('encontrada',1,false)])[1],true,'ya está en casa');
es(ctx.clasificar([a('encontrada',1,true),a('en_casa',2,true)])[0],false,'volvió a casa antes de esta alerta');
es(ctx.clasificar([a('en_casa',0,true,{mascota_id:'toby'}),a('encontrada',1,true)])[1],false,'volvió otra mascota');
for (const tipo of ['casa','objeto_encontrado']) { es(una(a(tipo,3,true)),false,tipo); es(una(a(tipo,8,true)),true,tipo+' 7 días'); }

const contacto=(...c)=>({estado:'aceptada',confianza_mascotas:c.map(([mascota_id,d])=>({mascota_id,creado_en:hace(d)}))});
const baja=a('confianza_baja',20,true), varias=a('confianza_baja',5,true,{mascota_id:null,lugar:'Lua, Toby'});
es(una(baja),false,'sin elegir a nadie');
ctx.personas=[contacto(['lua',40])]; es(una(baja),false,'el contacto ya estaba de antes');
ctx.personas=[contacto(['toby',1])]; es(una(baja),false,'elegido para otra mascota');
ctx.personas=[contacto(['lua',1])]; es(una(baja),true,'elegido después'); es(una(varias),false,'falta Toby');
ctx.personas=[contacto(['lua',1]),contacto(['toby',1])]; es(una(varias),true,'todas tienen a otra persona');
ctx.personas=[{...contacto(['lua',1]),estado:'pendiente'}]; es(una(baja),false,'una invitación pendiente no es cobertura');

ctx.personas=[];
for (const tipo of ['perdida','en_casa','busqueda_quitada']) {
  es(una(a(tipo,0,false,{creado_por:'u'})),true,tipo+' hecha por ti no es una novedad');
  es(una(a(tipo,0,false,{creado_por:'ana',mascota_id:'nala'})),false,tipo+' de otra persona');
}
const ajena=a('perdida',2,true,{creado_por:'ana',mascota_id:'nala',mascotas:{modo_perdida:true}});
es(una(ajena),false,'se sigue buscando a la mascota de otra persona, aunque la hayas visto');
es(una({...ajena,mascota_id:'lua'}),true,'la tuya compartida ya sale en «Mascotas en búsqueda»');
es(ctx.clasificar([a('en_casa',1,false,{mascota_id:'nala'}),{...ajena,leido:false}])[1],true,'ya ha vuelto a casa');
// Lo que ves por primera vez en esta visita no cambia de sitio hasta la siguiente
const visita=x=>{vm.runInContext('vistasAhora.add("x")',ctx);const ahora=una(x);vm.runInContext('vistasAhora.clear()',ctx);return [ahora,una(x)]};
assert.deepEqual(visita(a('escaneo',0,true,{id:'x'})),[false,true]);n++;
assert.deepEqual(visita(a('encontrada',9,true,{id:'x'})),[false,true]);n++;
assert.deepEqual(visita(a('encontrada',1,true,{id:'x'})),[false,false],'verla no la resuelve');n++;
console.log('Alertas pendientes y anteriores: '+n+' casos correctos.');
