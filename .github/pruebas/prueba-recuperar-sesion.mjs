import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const recorte=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
const authSrc=recorte(src('mi-cuenta.js'),'// ---------- SESIÓN CADUCADA ----------','// ---------- 10. BORRAR LA CUENTA');
const sessionSrc=recorte(src('conexion.js'),'async function sesionActiva','// Página a la que volver');
const sesion=id=>({user:{id},expires_at:Math.floor(Date.now()/1000)+3600});
let sesionLocal=sesion('ana'), renovar=null, falloRed=false, refrescos=0;
const authCtx=vm.createContext({bd:{auth:{
  getSession:async()=>{if(falloRed)throw Error('offline');return{data:{session:sesionLocal}}},
  refreshSession:async()=>{refrescos++;return{data:{session:renovar}}}
}}});
vm.runInContext(sessionSrc,authCtx);
assert.equal((await authCtx.sesionActiva('ana')).user.id,'ana');
assert.equal(await authCtx.sesionActiva('otra'),null);
sesionLocal={...sesionLocal,expires_at:0};renovar=sesion('ana');
assert.equal((await authCtx.sesionActiva('ana')).user.id,'ana');assert.equal(refrescos,1);
renovar=sesion('otra');assert.equal(await authCtx.sesionActiva('ana'),null);
falloRed=true;assert.equal(await authCtx.sesionActiva('ana'),null);
function entorno(){
  const nodes=new Map(),eventos={},redirecciones=[],mensajes=[],storage=[],dirty=new Set(),foto={archivo:{name:'nube.jpg'}};
  const get=id=>{if(!nodes.has(id))nodes.set(id,{id,hidden:false,inert:false,disabled:false,textContent:'',value:'',isConnected:true,addEventListener(k,f){this[k]=f},focus(){},getClientRects(){return[{}]},matches(){return false},querySelectorAll(){return[]}});return nodes.get(id)};
  const form=get('form-mascota');form.nombre={value:'Lua'};form.medicacion={value:'cuidados privados'};dirty.add(form);
  get('asistente').hidden=true;get('recuperar-estado').textContent='';
  const modal={returnValue:'confirmar',open:true,close(){this.open=false}};
  let authEvent,actual=null,verificada=null,claveIncorrecta=false,espera=null;
  const c=vm.createContext({
    usuarioId:'ana',correoSesionCuenta:'ana@example.invalid',formMascota:form,fotosFicha:[foto],perfilGuardando:false,
    formulariosConCambios:dirty,saliendoSinGuardar:false,hayCambiosSinGuardar:()=>dirty.size>0,
    document:{getElementById:get,querySelectorAll:()=>modal.open?[modal]:[],querySelector:()=>null,activeElement:get('guardar'),addEventListener(k,f){eventos[k]=f}},
    window:{scrollY:10,scrollTo(){},addEventListener(k,f){eventos[k]=f}},navigator:{},confirm:()=>true,
    location:{replace:p=>redirecciones.push(p)},mostrarAviso:(_a,m)=>mensajes.push(m),aviso:{},prepararInterruptorNotificaciones(){},
    crypto:{randomUUID:()=> 'nonce'},localStorage:{setItem:(k,v)=>storage.push([k,v]),removeItem:k=>storage.push([k,null])},
    sesionActiva:async id=>actual?.user.id===id?actual:null,
    bd:{auth:{
      getSession:async()=>({data:{session:actual}}),
      signInWithPassword:async ({email,password})=>{assert.equal(email,'ana@example.invalid');assert.equal(password,'clave ficticia');return claveIncorrecta?{error:Error()}:{data:{session:actual}}},
      getUser:async()=>espera?await espera:{data:{user:verificada}},
      onAuthStateChange:f=>authEvent=f,signOut:async()=>({error:null})
    }}
  });
  vm.runInContext(authSrc,c);
  return {c,get,form,dirty,foto,modal,redirecciones,mensajes,storage,eventos,authEvent,setActual:s=>actual=s,setVerificada:u=>verificada=u,setClaveIncorrecta:v=>claveIncorrecta=v,setEspera:p=>espera=p};
}
{
 const e=entorno();e.authEvent('SIGNED_OUT');assert.equal(e.get('panel').hidden,true);assert.equal(e.get('panel').inert,true);assert.equal(e.modal.open,false);assert.equal(e.modal.returnValue,'');
 assert.equal(e.form.medicacion.value,'cuidados privados');assert.equal(e.c.fotosFicha[0],e.foto);assert.equal(e.dirty.size,1);assert.equal(e.storage.length,0);
 assert.equal(await e.c.recuperarSesionCuenta(),false);assert.equal(e.get('panel').hidden,true);
 e.setActual(sesion('ana'));e.setClaveIncorrecta(true);e.get('recuperar-contrasena').value='clave ficticia';
 assert.equal(await e.c.recuperarSesionCuenta('clave ficticia'),false);assert.equal(e.get('recuperar-contrasena').value,'');
 e.setClaveIncorrecta(false);e.setVerificada(null);assert.equal(await e.c.recuperarSesionCuenta('clave ficticia'),false);
 e.setVerificada({id:'ana'});assert.equal(await e.c.recuperarSesionCuenta('clave ficticia'),true);assert.equal(e.get('panel').hidden,false);assert.equal(e.get('panel').inert,false);
 assert.equal(e.form.medicacion.value,'cuidados privados');assert.equal(e.c.fotosFicha[0],e.foto);assert.equal(e.dirty.size,1);assert.equal(e.storage.length,0);assert.equal(e.redirecciones.length,0);
}
{
 const e=entorno();e.c.sesionCerrada();e.setActual(sesion('otra'));
 assert.equal(await e.c.recuperarSesionCuenta(),false);assert.equal(e.get('panel').hidden,true);assert.deepEqual(e.redirecciones,['entrar.html']);
}
{
 const e=entorno();e.c.sesionCerrada();e.setActual(sesion('ana'));
 let resolver;e.setEspera(new Promise(r=>resolver=r));const pendiente=e.c.recuperarSesionCuenta();
 await Promise.resolve();await Promise.resolve();
 e.eventos.storage({key:'alertapatas-cierre-cuenta-v2',newValue:'otro-nonce'});
 resolver({data:{user:{id:'ana'}}});assert.equal(await pendiente,false);assert.equal(e.get('panel').hidden,true);assert.equal(e.dirty.size,0);
}
{
 const e=entorno();e.authEvent('SIGNED_IN',sesion('otra'));assert.equal(e.get('panel').hidden,true);assert.deepEqual(e.redirecciones,['entrar.html']);
}
{
 const e=entorno();await e.c.cerrarSesion();
 assert.deepEqual(e.redirecciones,['/']);assert.deepEqual(e.storage,[['alertapatas-cierre-cuenta-v2','nonce'],['alertapatas-cierre-cuenta-v2',null]]);
}
console.log('Recuperación de sesión: red, token caducado, identidad, bloqueo y cierre de diálogo, credenciales incorrectas, verificación de servidor, borrador en memoria, cierre cruzado y carrera.');
