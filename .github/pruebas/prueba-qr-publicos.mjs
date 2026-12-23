// Prueba sin red: estados de consulta y registro de los QR públicos, incluidos fallos.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const src = readFileSync(fileURLToPath(new URL('../../js/publica.js', import.meta.url)), 'utf8');
let resultado, activarError, gps, gpsError, writes, guardados, errores;
const nodes = new Map();
const el = () => ({ hidden:true, disabled:false, textContent:'Registrar', events:{}, focus(){},scrollIntoView(){},
  setAttribute(){},removeAttribute(){},addEventListener(k,f){this.events[k]=f} });
const get = id=>{if(!nodes.has(id)) nodes.set(id,el());return nodes.get(id)};
const ctx=vm.createContext({
 document:{getElementById:get},location:{reload(){}},bd:{rpc:async()=>resultado},
 mostrarSinActivar:async()=>{if(activarError) throw Error('offline');return false},
 mostrarAviso:(a,m,t)=>{a.textContent=m;a.tipo=t;a.hidden=false},
 telefonoParaWhatsApp:t=>t.length>=9?t:'',
 pedirUbicacion:async()=>{if(gpsError)throw Error('denied'); return gps},
 traducirError:e=>e.message,
 cambiosGuardados:()=>guardados++
});
vm.runInContext(src,ctx);
const consultar = ()=>ctx.consultarQR('ver_placa','TEST');
resultado={data:{nombre:'Nube'},error:null};
assert.equal((await consultar()).nombre,'Nube');
resultado={data:null,error:null}; await consultar();assert.equal(get('no-existe').hidden,false);
resultado={data:null,error:{message:'Offline'}};await consultar();assert.equal(get('error-consulta').hidden,false);assert.equal(get('no-existe').hidden,true);
get('error-consulta').hidden=true;resultado={data:null,error:null};activarError=true;
await consultar();assert.equal(get('error-consulta').hidden,false);assert.equal(get('no-existe').hidden,true);
function fixture({phone='',loc=false,send=async()=>({error:null}),opciones={}}={}){
  writes=0;guardados=0;
  const form=el(), aviso=el(), boton=el();form.hidden=false;
  form.telefono={value:phone,focus(){}};form.ubicacion={checked:loc};form.querySelector=()=>boton;form.querySelectorAll=()=>[form.telefono,form.ubicacion];
  ctx.prepararAvisoPublico(form,aviso,async u=>{writes++;return send(u)},null,opciones);
  return {form,aviso,boton,submit:()=>form.events.submit({preventDefault(){}})};
}
let f=fixture();await Promise.all([f.submit(),f.submit()]);assert.equal(writes,1);assert.equal(guardados,1);assert.equal(f.form.hidden,true);
await f.submit();assert.equal(writes,1);
f=fixture({phone:'123'});await f.submit();assert.equal(writes,0);assert.equal(f.aviso.tipo,'error');
f=fixture({send:async()=>({error:{code:'P0001',message:'Límite'}})});await f.submit();assert.equal(f.aviso.textContent,'Límite');assert.equal(f.boton.disabled,false);assert.equal(f.form.hidden,false);
f=fixture({send:async()=>{throw Error('offline')}});await f.submit();assert.match(f.aviso.textContent,/No podemos confirmar/);assert.equal(f.form.hidden,false);
gps=null; f=fixture({loc:true,send:async u=>{assert.equal(u,null);return {error:null}}});await f.submit();assert.match(f.aviso.textContent,/No hemos podido incluir tu ubicación/);
gpsError=true; f=fixture({loc:true});await f.submit();assert.equal(writes,1);assert.equal(f.form.hidden,true);
gpsError=false;gps={latitud:1,longitud:2};f=fixture({loc:true,send:async u=>{assert.equal(u.latitud,1);return {error:null}}});await f.submit();assert.equal(f.aviso.tipo,'ok');assert.equal(guardados,1);
console.log('QR públicos: 4 escenarios de consulta y 8 de registro correctos (ficticios).');

// Retries after ambiguous transport results preserve the exact fields and GPS.
let intento=0;gpsError=false;gps={latitud:1,longitud:2};
f=fixture({loc:true,opciones:{reintentoSeguro:true},send:async u=>{
  assert.equal(u.latitud,1); assert.equal(f.form.telefono.disabled,true);
  return {error:++intento===1?{code:'NETWORK'}:null};
}});
await f.submit();assert.equal(f.form.telefono.disabled,true);assert.equal(f.boton.textContent,'Reintentar');
gps={latitud:8,longitud:9};await f.submit();assert.equal(writes,2);assert.equal(f.form.hidden,true);
f=fixture({send:async()=>{throw Error('offline')}});await f.submit();
assert.equal(f.boton.textContent,'Reintentar (puede duplicarse)');assert.match(f.form.avisoPendiente,/dos veces/);
f=fixture({opciones:{validar:()=> 'Datos insuficientes'}});await f.submit();assert.equal(writes,0);assert.equal(f.aviso.textContent,'Datos insuficientes');
gpsError=true; f=fixture({loc:true,opciones:{validarUbicacion:u=>!u?'Falta ubicación':''}});await f.submit();assert.equal(writes,0);assert.equal(f.form.telefono.disabled,false);
console.log('QR públicos: 4 escenarios adicionales de recuperación y datos insuficientes correctos.');
let consultas=0;ctx.bd.rpc=async()=>{consultas++;return {data:null,error:null}};
await ctx.consultarQR('ver_tarjeta','');assert.equal(consultas,0);
const conexion=readFileSync(new URL('../../js/conexion.js',import.meta.url),'utf8');
const inicio=conexion.indexOf('function codigoDeLaDireccion()'),fin=conexion.indexOf('// "desde hace',inicio);
const codigoCtx=vm.createContext({location:{pathname:'/p/Ab12',search:''},URLSearchParams});
vm.runInContext(conexion.slice(inicio,fin),codigoCtx);
assert.equal(codigoCtx.codigoDeLaDireccion(),'AB12');
for(const invalido of ['/p/AB-12','/p/AB%2012','/p/ABC12345678901234567']) {codigoCtx.location.pathname=invalido;assert.equal(codigoCtx.codigoDeLaDireccion(),'');}
console.log('QR públicos: 5 escenarios adicionales de código inválido o válido sin modificación destructiva.');
