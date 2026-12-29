import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const js=readFileSync(new URL('../../js/propietarios.js',import.meta.url),'utf8');
const cuenta=readFileSync(new URL('../../js/mi-cuenta.js',import.meta.url),'utf8');
let confirmada=false, llamadas=0, cierres=0;
const ctx=vm.createContext({
  confirm: mensaje=>{assert(mensaje.includes('Lua'));return confirmada;},
  bd:{rpc:async (nombre,args)=>{assert.equal(nombre,'dejar_mascota');assert.equal(args.p_mascota,'lua');llamadas++;return {error:null};}},
  cerrarFicha:()=>cierres++,mostrarAviso(){},cargarMascotas(){},plegarMascota:async()=>{},aviso:{},compartidasPromesa:null,traducirError:e=>e.message,
});
vm.runInContext(js.slice(js.indexOf('async function dejarMascota')),ctx);
ctx.mascota={id:'lua',nombre:'Lua'};
await vm.runInContext('dejarMascota(mascota)',ctx);
assert.equal(llamadas,0,'Cancelar jamás quita el acceso');
confirmada=true;
await vm.runInContext('dejarMascota(mascota)',ctx);
assert.equal(llamadas,1);
assert.equal(cierres,1);
assert.match(cuenta,/boton-borrar-mascota"\)\.hidden\s*=\s*!mascota\s*\|\|\s*mascota\.propietario_id !== usuarioId/);
assert.match(cuenta,/rpc\("borrar_mascota_con_placas_v2"/);
console.log('Copropiedad: cancelación, baja explícita, acción reservada al titular y confirmación de eliminación.');
