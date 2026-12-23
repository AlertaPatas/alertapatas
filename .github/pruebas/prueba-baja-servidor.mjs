import assert from 'node:assert/strict';
import {procesarBaja,compararFotos} from '../../supabase/functions/eliminar-cuenta/proceso.ts';
const f={origen:'a',destino:'b',confirmada:false,referenciada:true,origen_existe:true};
let orden=[],fallo='',estado='lista',fotos=[f],final=true;
const op={
 iniciar:async()=>estado,planificar:async()=>fotos,
 copiarYVerificar:async()=>{orden.push('copiar');if(fallo==='copia')throw Error('copia')},
 confirmar:async(_,v)=>{orden.push('confirmar:'+v);if(fallo==='confirmar')throw Error('confirmar')},
 retirar:async()=>{orden.push('retirar');if(fallo==='retirar')throw Error('retirar')},
 finalizar:async()=>{orden.push('finalizar');return final},
 soltar:async()=>{orden.push('soltar')}
};
assert.equal(await procesarBaja(op),'completada');assert.deepEqual(orden,['copiar','confirmar:true','retirar','finalizar','soltar']);
for(const etapa of ['copia','confirmar','retirar']) {
 orden=[];fallo=etapa;await assert.rejects(procesarBaja(op));assert.equal(orden.includes('finalizar'),false);assert.equal(orden.at(-1),'soltar');
 if(etapa!=='retirar')assert.equal(orden.includes('retirar'),false);
}
fallo='';orden=[];fotos=[{...f,confirmada:true,referenciada:false}];final=false;
assert.equal(await procesarBaja(op),'pendiente');assert.deepEqual(orden,['retirar','finalizar','soltar']);
orden=[];fotos=[{...f,referenciada:false,origen_existe:false}];final=true;assert.equal(await procesarBaja(op),'completada');assert.deepEqual(orden,['confirmar:false','finalizar','soltar']);
orden=[];estado='ocupada';assert.equal(await procesarBaja(op),'ocupada');assert.deepEqual(orden,[]);
assert.equal(await compararFotos(new Blob(['abc']),new Blob(['abc'])),true);
assert.equal(await compararFotos(new Blob(['abc']),new Blob(['abd'])),false);
assert.equal(await compararFotos(new Blob([]),new Blob([])),false);
console.log('Baja servidor: no borrar al fallar copia o confirmación, reintento, exclusión y verificación de bytes.');
