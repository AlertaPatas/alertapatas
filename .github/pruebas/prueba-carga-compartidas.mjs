import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src = nombre => readFileSync(new URL('../../js/'+nombre,import.meta.url),'utf8');
let consultas=0, resolver;
const ctx=vm.createContext({usuarioId:'u',bd:{from:()=>({select:()=>({eq:()=>{consultas++;return new Promise(r=>resolver=r)}})})}});
const p=src('propietarios.js');
vm.runInContext(p.slice(p.indexOf('let compartidasPromesa'),p.indexOf('async function pintarPropietarios')),ctx);
const a=ctx.idsCompartidas(), b=ctx.idsCompartidas();
assert.equal(a,b); assert.equal(consultas,1);
resolver({error:Error('red')});
await assert.rejects(a,/red/);
const c=ctx.idsCompartidas(); assert.equal(consultas,2);
resolver({data:[{mascota_id:'lua'}]});
assert.equal((await c).join(','),'lua');
const d=ctx.idsCompartidas(); assert.equal(consultas,3);
resolver({data:[]});
assert.equal((await d).length,0);
console.log('Compartidas: consulta conjunta, error no confundido con lista vacía, reintento y revocación.');
{
  const elements=new Map();
  const el=id=>{if(!elements.has(id))elements.set(id,{hidden:true,disabled:false});return elements.get(id)};
  const x=vm.createContext({document:{getElementById:el},formComunidad:{hidden:false},miembro:{activo:true},
    zonas:[{id:'casa'}],comunidadCargada:true,invitarComunidad:{hidden:false},
    bd:{from:t=>({select:()=>({maybeSingle:async()=>({data:null,error:Error('red')}),order:async()=>({data:[{id:'casa'}]})})})}});
  const s=src('comunidad.js');
  vm.runInContext(s.slice(s.indexOf('let revisionComunidad'),s.indexOf('document.getElementById("comunidad-reintentar").addEventListener')),x);
  assert.equal(await x.cargarComunidad(),false);
  assert.equal(x.miembro.activo,true);
  assert.equal(x.zonas[0].id,'casa');
  assert.equal(x.formComunidad.hidden,true);
  assert.equal(el('comunidad-error-carga').hidden,false);
  assert.equal(el('comunidad-reintentar').disabled,false);
  console.log('Comunidad: fallo de consulta conserva datos y no simula una baja.');
}
