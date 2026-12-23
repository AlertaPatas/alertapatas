import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../../js/avisos.js',import.meta.url),'utf8');
const ctx=vm.createContext({usuarioId:'pablo',mascotas:[{id:'lua',propietario_id:'ana',modo_perdida:true},{id:'toby',propietario_id:'pablo',modo_perdida:false}],
  cuidadas:[{id:'otra',modo_perdida:true}]});
vm.runInContext(s.slice(s.indexOf('function mascotaPropiaParaBuscar('),s.indexOf('async function mostrarMapa(')),ctx);
assert.equal(ctx.mascotaPropiaParaBuscar({mascota_id:'lua',propietario_id:'ana'}).id,'lua');
assert.equal(ctx.mascotaPropiaParaBuscar({mascota_id:'toby',propietario_id:'pablo'}),null);
assert.equal(ctx.mascotaPropiaParaBuscar({mascota_id:'otra',propietario_id:'ana'}),null);
assert.equal(ctx.mascotaPropiaParaBuscar({mascota_id:'no-existe'}),null);
console.log('Aviso de mascota compartida: permite buscar a las mascotas propias y compartidas, no a las confiadas ni a las que están en casa.');
