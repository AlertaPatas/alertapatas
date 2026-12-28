// Envío a la Comunidad: qué se repite, qué no, y que repetir no duplique (envio.ts, SQL 87). Sin red.
import assert from 'node:assert/strict';
import {enviarLote,porLotes,resultadoEmail,resultadoPush,mejor} from '../../supabase/functions/alertar-comunidad/envio.ts';
for(const [s,t,q] of [[200,'','enviada'],[429,'','reintento'],[500,'','reintento'],[0,'','reintento'],[403,'','reintento'],[422,'','fallida'],[409,'concurrent_idempotent_requests','reintento'],[409,'invalid_idempotent_request','enviada']])assert.equal(resultadoEmail(s,t),q,s+t);
assert.equal(resultadoPush(410),'fallida');assert.equal(resultadoPush(undefined),'reintento');
assert.equal(mejor(['fallida','enviada']),'enviada');assert.equal(mejor(['fallida','reintento']),'reintento');assert.equal(mejor([]),'fallida');
const piezas=n=>Array.from({length:n},(_,i)=>({id:'id'+String(i).padStart(3,'0'),correo:{a:i}}));
// Repetir el mismo lote, aunque llegue en otro orden, lleva la misma clave
const claves=[];let numero=10;
const enviar=async(p,mandar,separar=async()=>numero++,lote=0)=>{const r=new Map();r.ya=await enviarLote(p,lote,{mandar:(c,k)=>{claves.push(k);return mandar(c,k)},separar,clave:n=>'lote-'+n},r);return r};
const red=async()=>{throw Error('sin red')};
let r=await enviar(piezas(3),red);assert.deepEqual([...r.values()],['reintento','reintento','reintento']);await enviar(piezas(3).reverse(),red);assert.equal(claves[0],claves[1]);
// …y también si ahora falta alguien: es el número del lote, no quién va dentro
await enviar(piezas(2),red);assert.equal(claves[2],claves[0]);
r=await enviar(piezas(2),async()=>({status:409,texto:'invalid_idempotent_request'}));assert.equal(r.ya,true);assert.deepEqual([...r.values()],['enviada','enviada']);
// Una dirección mala no deja sin alerta a las demás
claves.length=0;let envios=0;r=await enviar(piezas(100),async c=>{envios++;return {status:c.some(x=>x.a===37)?422:200}});
assert.equal([...r.values()].filter(x=>x==='enviada').length,99);assert.equal(r.get('id037'),'fallida');assert.ok(envios<20);assert.equal(new Set(claves).size,envios,'cada parte, su número');
// Si el número nuevo no se puede guardar, no se envía a ciegas
envios=0;r=await enviar(piezas(4),async()=>{envios++;return {status:422}},async()=>null);assert.equal(envios,1);assert.ok([...r.values()].every(x=>x==='reintento'));
// Un fallo pasajero no se parte: se repite entero
envios=0;await enviar(piezas(100),async()=>{envios++;return {status:503}});assert.equal(envios,1);
assert.deepEqual([...porLotes([{lote:0},{lote:2},{lote:0}])].map(([n,l])=>[n,l.length]),[[0,2],[2,1]]);
console.log('Comunidad: respuestas del proveedor, lote partido, misma clave al repetir y dispositivos.');
