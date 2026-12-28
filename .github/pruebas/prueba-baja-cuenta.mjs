import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../../js/mi-cuenta.js',import.meta.url),'utf8');
let confirmacion=false,error=null,accesos=0,salidas=0,avisos=[],alertas=[],redirecciones=[],confirmada=false,estados=[],recibos=[],datos=new Map();
const nodos=new Map(), get=id=>{if(!nodos.has(id))nodos.set(id,{focus(){this.enfocado=1},hidden:false,disabled:false,events:{},addEventListener(k,f){this.events[k]=f}});return nodos.get(id)};
const ctx=vm.createContext({document:{getElementById:get},aviso:{},salidaEnCurso:false,usuarioId:'ana',crypto,AP_CONFIG:{url:'https://test',clave:'ficticia'},
  sessionStorage:{getItem:k=>datos.get(k)||null,setItem:(k,v)=>datos.set(k,v),removeItem:k=>datos.delete(k)},
  fetch:async()=>({ok:true,json:async()=>({estado:confirmada?'completada':'no_confirmada'})}),
  bd:{functions:{invoke:async(nombre,op)=>{assert.equal(nombre,'eliminar-cuenta');accesos++;recibos.push(op.body.recibo);if(error==='red')throw Error('offline');return{error,data:error?null:{estado:estados.shift()||'completada'}}}},
    auth:{getSession:async()=>({data:{session:{user:{id:'ana'}}}}),signOut:async opts=>{assert.equal(opts.scope,'local');salidas++}},
    storage:{from(){assert.fail('El cliente no debe borrar fotos en una baja')}}},
  mostrarAviso:(a,m)=>avisos.push(m),alert:m=>alertas.push(m),location:{replace:p=>redirecciones.push(p)}});
ctx.comunicarCierreCuenta=()=>{};
vm.runInContext(src.slice(src.indexOf('// ---------- 10. BORRAR LA CUENTA'),src.indexOf('// ---------- Instalar la app')),ctx);
ctx.confirmarBajaCuenta=async()=>confirmacion;
const boton=get('boton-borrar-cuenta'), pulsar=()=>boton.events.click({currentTarget:boton});
await pulsar();assert.equal(accesos,0);
confirmacion=true;error={message:'BAJA_FOTOS_PENDIENTE'};await pulsar();assert.equal(accesos,1);assert.equal(salidas,0);assert.equal(redirecciones.length,0);assert.equal(get('panel').hidden,false);assert.equal(boton.disabled,false);
error='red';await pulsar();assert.equal(salidas,0);assert.equal(alertas.length,0);
error=null;estados=['pendiente','ocupada'];await pulsar();assert.equal(salidas,0);assert.equal(new Set(recibos).size,1);
estados=['pendiente','completada'];await pulsar();assert.equal(salidas,1);assert.deepEqual(redirecciones,['/']);assert.equal(get('panel').hidden,true);assert.equal(alertas.length,1);assert.equal(datos.size,0);
// Respuesta perdida después de que el servidor completara la baja.
ctx.salidaEnCurso=false;get('panel').hidden=false;error='red';confirmada=true;
await pulsar();assert.equal(salidas,2);assert.equal(datos.size,0);
console.log('Baja de cuenta: cancelación, fallos, reserva ocupada, reintento con recibo estable y confirmación perdida.');
