import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const ctx=vm.createContext({});
vm.runInContext(readFileSync(new URL('../../js/resumen-entregas.js',import.meta.url),'utf8'),ctx);
const lineas=ctx.lineasResumenEntregas({fases:[{fase:'cierre',sin_planificar:1},{fase:'inicio'},{fase:'seguimiento',sin_entregas:1}],canales:[
  {fase:'inicio',canal:'email',aceptadas:2,fallidas:1,pendientes:1},
  {fase:'seguimiento',canal:'push',detenidas:1,omitidas:1}
]});
assert.equal(lineas.length,3);
assert.match(lineas[0],/^Aviso inicial.*2 aceptadas por el proveedor.*1 pendientes.*1 fallidas/);
assert.match(lineas[1],/^Seguimiento.*1 eventos sin canales.*1 fuera de la ventana.*1 omitidas/);
assert.match(lineas[2],/^Aviso de cierre.*1 eventos sin programar/);
assert.doesNotMatch(lineas.join(' '),/recibidas|atendidas|entregadas/);
assert.match(ctx.lineasResumenEntregas({fases:[],canales:[]})[0],/No hay información/);
assert.equal(ctx.lineasResumenEntregas(null),null);
console.log('Resumen de envíos: inicio, seguimiento y cierre separados; aceptación por proveedor no equivale a recepción; historial ausente y consulta fallida diferenciados.');
