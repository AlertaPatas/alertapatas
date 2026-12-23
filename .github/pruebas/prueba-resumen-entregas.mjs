import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const ctx=vm.createContext({});
vm.runInContext(readFileSync(new URL('../../js/resumen-entregas.js',import.meta.url),'utf8'),ctx);
const lineas=ctx.lineasResumenEntregas({fases:[{fase:'cierre',sin_planificar:1},{fase:'inicio'},{fase:'seguimiento',sin_entregas:1}],canales:[
  {fase:'inicio',canal:'email',aceptadas:2,fallidas:1,pendientes:3,con_retraso:2},
  {fase:'seguimiento',canal:'push',detenidas:1,omitidas:1}
]});
assert.equal(lineas.length,3);
assert.match(lineas[0],/^Aviso inicial · Email: 2 enviados, 1 en camino, 2 con retraso \(seguimos intentándolo\), 1 fallido$/);
assert.match(lineas[1],/^Seguimiento.*1 aviso sin nadie a quien enviarlo.*1 caducado sin enviar.*1 no necesario$/);
assert.match(lineas[2],/^Aviso de cierre.*1 aviso caducado sin enviar/);
assert.doesNotMatch(lineas.join(' '),/recibid|atendid|entregad|leíd/);
assert.match(ctx.lineasResumenEntregas({fases:[],canales:[]})[0],/No hay información/);
assert.equal(ctx.lineasResumenEntregas(null),null);
console.log('Resumen de envíos: inicio, seguimiento y cierre separados; enviado no equivale a recepción; historial ausente y consulta fallida diferenciados.');
