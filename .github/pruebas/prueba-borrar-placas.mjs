import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../../js/mi-cuenta.js',import.meta.url),'utf8');
let action, writes=[], shouldFail=true, cleaned=0, closed=0, choices=0;
const boton={disabled:false,addEventListener(k,f){action=f}};
const op={checked:false,value:'liberar'};
const ventana={returnValue:'',querySelector:()=>op,addEventListener(k,f){this.close=f},showModal(){choices++;this.returnValue='eliminar';this.close()}};
const ctx=vm.createContext({document:{getElementById:id=>id==='boton-borrar-mascota'?boton:id==='ventana-borrar-mascota'?ventana:{}},
  mascotas:[{id:'m',propietario_id:'a',nombre:'Lua',fotos:[{ruta:'foto'}]}],usuarioId:'a',editandoId:'m',aviso:{},CARPETA_FOTOS:'fotos',
  mostrarAviso(){},cerrarFicha(){closed++},cargarMascotas:async()=>{},cargarPersonas(){},
  bd:{rpc:async(r,p)=>{assert.equal(r,'borrar_mascota_con_placas_v2');writes.push(JSON.parse(JSON.stringify(p)));return shouldFail?{error:Error()}:{data:'m'}},
    storage:{from:()=>({remove:async()=>{cleaned++;return {error:null}}})}}});
vm.runInContext(s.slice(s.indexOf('// ---------- 8. BORRAR UNA MASCOTA'),s.indexOf('// ---------- PDF')),ctx);
await action({currentTarget:boton});assert.equal(cleaned,0);assert.equal(closed,0);
shouldFail=false;await action({currentTarget:boton});assert.equal(cleaned,1);assert.equal(closed,1);assert.equal(choices,1);assert.deepEqual(writes[0],writes[1]);
ctx.usuarioId='otro';await action({currentTarget:boton});assert.equal(writes.length,2);
console.log('Eliminar ficha: elección explícita, reintento idéntico, fotos después de confirmar, no copropietario.');
