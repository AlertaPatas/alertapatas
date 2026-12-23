import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const recorte=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const ctx=vm.createContext({});
vm.runInContext(recorte(src('conexion.js'),'function traducirError(error)','// ¿Sigue abierta la sesión?'),ctx);
vm.runInContext(recorte(src('conexion.js'),'function telefonoParaWhatsApp(telefono)','// Pide la ubicación'),ctx);
for (const m of ['Failed to fetch','Load failed','NetworkError when attempting to fetch resource.']) assert.match(ctx.traducirError({message:m}),/^No hay conexión/);
assert(!ctx.traducirError({message:'unexpected secret SQL error'}).includes('SQL'));
for (const n of ['hola','6001','600000000hola','000000000','+123','6000000000000000']) assert.equal(ctx.telefonoParaWhatsApp(n),'');
assert.equal(ctx.telefonoParaWhatsApp('600 123 456'),'34600123456');
assert.equal(ctx.telefonoParaWhatsApp('0034 600 123 456'),'34600123456');
assert.equal(ctx.telefonoParaWhatsApp('+44 7700 900123'),'447700900123');
for (const f of ['mi-cuenta.js','perdida.js']) assert.match(src(f),/ctx\.fillStyle = "#ffffff";\s*ctx\.fillRect[\s\S]*?ctx\.drawImage/);
assert.match(src('placa.js'),/if \(telefonoValido\)/);
assert.match(src('entrar.js'),/data\.session && !data\.session\.user\?\.is_anonymous/);
assert(!src('perdida.js').includes('yaCreada ? yaCreada.id'));
let log=[],fail=false,failSignOut=false,authCallback;
const nodes=new Map();
const get=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,disabled:false,addEventListener(){}});return nodes.get(id)};
const q={eq:(k,v)=>{log.push('eq:'+k+':'+v);return q;},then:r=>r({error:fail?Error():null})};
const c=vm.createContext({document:{getElementById:get},navigator:{serviceWorker:{}},window:{PushManager:true},usuarioId:'u',
  suscripcionDeEsteDispositivo:async()=>({endpoint:'test',unsubscribe:async()=>{log.push('unsubscribe');return true;}}),
  bd:{from:()=>({delete:()=>{log.push('delete');return q;}}),auth:{signOut:async opts=>{log.push('signOut:'+opts.scope);return {error:failSignOut?Error():null};},onAuthStateChange:f=>authCallback=f}},
  confirm:()=>true,
  comunicarCierreCuenta:()=>log.push('cierre-compartido'),
  abandonarCuentaPrivada:(p="entrar.html")=>{get('panel').hidden=true;log.push('redirect:'+p)},
  ocultarCuentaPrivada:()=>{get('panel').hidden=true},cuentaBloqueada:false,hayBorradorCuenta:()=>false,location:{replace:p=>log.push('redirect:'+p)},mostrarAviso:()=>log.push('error'),prepararInterruptorNotificaciones(){},aviso:{}
});
vm.runInContext(recorte(src('mi-cuenta.js'),'let salidaEnCurso =','// ---------- 10. BORRAR'),c);
fail=true;await c.cerrarSesion();assert(!log.some(x=>x.startsWith('signOut')));assert(log.includes('error'));
fail=false;failSignOut=true;log=[];await c.cerrarSesion();assert(log.includes('error'));assert(!log.some(x=>x.startsWith('redirect')));
failSignOut=false;log=[];await c.cerrarSesion();assert(log.indexOf('unsubscribe')<log.indexOf('signOut:local'));assert(log.includes('redirect:/'));assert(get('panel').hidden);
get('panel').hidden=false;authCallback('SIGNED_OUT');assert(get('panel').hidden);assert(log.includes('redirect:entrar.html'));
console.log('Datos y sesión: teléfono, errores, imagen, cuenta provisional, revocación del móvil y cierre de sesión.');
