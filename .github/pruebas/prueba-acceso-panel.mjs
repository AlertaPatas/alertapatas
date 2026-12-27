import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../../js/admin.js',import.meta.url),'utf8');
const nodos=new Map(), get=id=>{if(!nodos.has(id))nodos.set(id,{hidden:true,addEventListener(){}});return nodos.get(id)};
let respuesta={error:{message:'Load failed'}}, sesion={data:{session:{}}}, iniciado=0, evento, destino;
const ctx=vm.createContext({document:{getElementById:get},location:{replace:u=>{destino=u}},bd:{auth:{getSession:async()=>sesion,onAuthStateChange:f=>{evento=f}},rpc:async()=>respuesta},
  pintarResumen(){iniciado++},cargarEnvios(){},cargarHistorico(){},cargarAjustes(){},cargarCuentas(){},cargarLotes(){},cargarDenuncias(){}});
vm.runInContext(s.slice(s.indexOf('async function empezar()'),s.indexOf('// ---------- 2.')),ctx);
const iniciar=()=>ctx.empezar();
await iniciar();assert.equal(get('error-panel').hidden,false);assert.equal(get('sin-permiso').hidden,true);
respuesta={error:{message:'NO_ADMIN'}};await iniciar();assert.equal(get('error-panel').hidden,true);assert.equal(get('sin-permiso').hidden,true);assert.equal(get('cuenta-sin-permiso').hidden,false,'ha entrado, pero sin permisos');
sesion={data:{session:null}};await iniciar();assert.equal(get('sin-permiso').hidden,false);assert.equal(get('cuenta-sin-permiso').hidden,true);
sesion={data:{session:{}}};respuesta={data:{cuentas:1,cuentas_provisionales:2}};await iniciar();assert.equal(get('panel').hidden,false);assert.equal(iniciado,1);assert.equal(get('cargando').hidden,true);
evento('SIGNED_OUT');assert.equal(destino,'/','cerrar sesión retira el panel de la vista');
console.log('Panel: fallo de conexión, falta de permiso, sesión ausente y reintento correcto.');
