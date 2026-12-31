import vm from 'node:vm';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = n => readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const cuenta=src('mi-cuenta.js');
const fragment=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function entorno(){
  const nodes=new Map();
  function el(){return {hidden:false,disabled:false,dataset:{},remove(){},children:[],events:{},value:'',checked:false,focus(){},before(...x){this.antes=x},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},addEventListener(k,f){this.events[k]=f},
    querySelectorAll(){return this.children.flatMap(n=>n.children).filter(x=>x.type==='checkbox'||x.type==='radio')},querySelector(){return this.querySelectorAll().find(x=>x.checked)}}}
  const get=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
  return {get,doc:{getElementById:get,createElement:el,querySelector:()=>null,querySelectorAll:s=>get('mascotas-cartel-lista').querySelectorAll().filter(x=>x.checked)}};
}
let {doc,get}=entorno(), destinos=[], errores=[], retiradas=[], descargas=0;
const ctx=vm.createContext({document:doc,location:{assign:s=>destinos.push(s)},mascotas:[{id:'a',nombre:'Lua',especie:'gato'},{id:'b',nombre:'Toby',especie:'perro'}],estadoVinculos:true,placasActivadas:new Map([['a','A1']]),usuarioId:'u',productosFisicos:[{tipo:'placa',mascota_id:'a',codigo:'A1',usuario_id:'u'}],revocacionDisponible:true,abrirRetirada:c=>retiradas.push(c),emojiDeEspecie:()=> '🐾',abrirFicha(){},aviso:{},actualizarPlan(){},Option:function(t,v){this.textContent=t;this.value=v},pdfPlaca:async()=>descargas++,mostrarAviso:(_a,m,t)=>errores.push([m,t])});
vm.runInContext(fragment(cuenta,'const llevaPlaca','// ',),ctx);
vm.runInContext(fragment(cuenta,'// Una fila que se abre al tocarla','const FORMAS_PIEZA'),ctx);
vm.runInContext(fragment(cuenta,'async function descargarKit','// Comparte su ficha'),ctx);
vm.runInContext(fragment(cuenta,'const viveEn','const campoCartelQr'),ctx);
ctx.pintarBotonesPlacas();
assert.equal(get('botones-placas').children[0].children[0].children[1].textContent,'Placa AlertaPatas');assert.equal(get('botones-placas').children[1].children[0].children[1].textContent,'Aún no tiene placa');
assert.match(get('kit-placas-estado').textContent,/^Sin placa: Toby$/);
// Puesta: se quita sin anularla. En espera: se pone a otra mascota o se elimina para siempre (SQL 94)
const conQuitar=()=>get('botones-placas').children[0]?.children.flatMap(x=>x.children).find(x=>x.textContent==='Ya no la lleva');
let quitada=null;ctx.bd={rpc:async(n,p)=>{quitada=[n,p.p_codigo];ctx.productosFisicos[0].mascota_id=null;ctx.productosFisicos[0].liberado_en='x';return{data:'2027-01-01T00:00:00Z'}}};
ctx.cargarMascotas=async()=>{};ctx.pintarVinculosKit=()=>{};ctx.turnoCargarMascotas=0;Object.assign(get('ventana-quitar-placa'),{showModal(){this.open=true},close(){this.open=false}});
conQuitar().events.click();assert.equal(quitada,null);await get('quitar-placa-confirmar').events.click();assert.deepEqual(quitada,['quitar_placa_v2','A1']);
const espera=get('placas-en-espera').children[0];assert.equal(espera.children[0].children[1].textContent,'Pónsela a una mascota');assert.equal(espera.children[1].antes[0].children[0].href,'/activar.html?c=A1');
espera.children[1].children[0].events.click();assert.deepEqual(retiradas,['A1']);
Object.assign(ctx.productosFisicos[0],{mascota_id:'a',liberado_en:null});ctx.usuarioId='otra';ctx.pintarBotonesPlacas();assert.equal(conQuitar(),undefined,'quien comparte no quita la placa de otra persona');ctx.usuarioId='u';
ctx.estadoVinculos=false;ctx.pintarBotonesPlacas();assert.match(get('botones-placas').children[0].children[0].children[1].textContent,/No hemos podido comprobar/);
get('codigo-producto-kit').value='ABC-123';ctx.abrirActivacionKit();assert.equal(destinos.length,0);
get('codigo-producto-kit').value='abcd1234';ctx.abrirActivacionKit();assert.equal(destinos[0],'/activar.html?c=ABCD1234');
// La selección del cartel se guarda en la cuenta y es la que enseña el QR (SQL 71)
let cuentaCartel=null,guardado=null,falloCartel=false;
Object.assign(ctx,{planDatos:{perfil:true},guardandoCartel:false,estadoCartelConfirmado:true,casas:[{id:null,mascotas:null}],cartelQr:'cuidados',usuarioId:'u',campoCartelQr:get('opciones-cartel-qr'),campoMascotasCartel:get('mascotas-cartel'),botonCartelPdf:get('boton-pdf-puerta'),estadoCartelQr:get('estado-cartel-qr'),estadoMascotasCartel:get('estado-mascotas-cartel'),
 bd:{from:t=>({update:c=>({eq:(_c,id)=>({select:()=>({maybeSingle:async()=>{if(falloCartel)return{error:Error()};guardado=[t,id];cuentaCartel=c.cartel_mascotas||c.mascotas;return{data:c}}})})})})}});
ctx.casaActual=ctx.casas[0];
ctx.pintarMascotasCartel();const check=()=>get('mascotas-cartel-lista').querySelectorAll();assert.equal(check().length,2);check()[1].checked=false;await check()[1].events.change();
assert.deepEqual([...cuentaCartel],['a']);assert.equal(check()[1].checked,false);
ctx.mascotas.push({id:'c',nombre:'Nueva',especie:'perro'});ctx.pintarMascotasCartel();assert.equal(check()[2].checked,false);
check()[0].checked=false;await check()[0].events.change();assert.equal(check()[0].checked,true);assert.match(get('estado-mascotas-cartel').textContent,/al menos una/);
falloCartel=true;check()[1].checked=true;await check()[1].events.change();assert.equal(check()[1].checked,false);assert.match(get('estado-mascotas-cartel').textContent,/No hemos podido guardar/);assert.equal(ctx.guardandoCartel,false);
// Otra casa guarda en su sitio y no toca la primera (SQL 81)
falloCartel=false;ctx.casas.push({id:'h',mascotas:['b']});ctx.casaActual=ctx.casas[1];ctx.pintarMascotasCartel();assert.deepEqual(check().map(x=>x.checked),[false,true,false]);
check()[2].checked=true;await check()[2].events.change();assert.deepEqual(guardado,['casas_v2','h']);assert.deepEqual([...ctx.casas[1].mascotas],['b','c']);assert.deepEqual([...ctx.casas[0].mascotas],['a']);
let resolve;const b=get('test');const pending=ctx.descargarKit(b,()=>new Promise(r=>resolve=r));assert.equal(b.disabled,true);assert.equal(await ctx.descargarKit(b,()=>descargas++),false);resolve();await pending;assert.equal(b.disabled,false);
await ctx.descargarKit(b,async()=>{throw Error()});assert.equal(errores.at(-1)[1],'error');assert.equal(b.disabled,false);
console.log('Mi kit: 8 escenarios ficticios correctos (vínculos, código manual, selección de vivienda y generación de PDF).');

async function activar({code='TEST1234',estado={tipo:'placa',activado:false},consultaError=false,session=true,pets=[{id:'a',nombre:'Lua',especie:'gato'}],writeError=null,verified=null,clave='CLAVE',respuesta='activado',pendientes={}}={}){
 const {get,doc}=entorno();let writes=0, payload, funcion;
 const form=get('form-activar');form.hidden=true;get('elegir-casa-cartel').hidden=true;form.querySelector=()=>get('lista-mascotas').querySelectorAll().find(x=>x.checked);form.clave=Object.assign(get('clave-activacion'),{value:clave,focus(){}});
 const c=vm.createContext({celebrar(){},document:doc,URLSearchParams,location:{search:'?c='+encodeURIComponent(code),reload(){}},emojiDeEspecie:()=> '🐾',mostrarAviso:(a,m,t)=>{a.textContent=m;a.tipo=t},traducirError:e=>e.message,cambiosGuardados(){},
 bd:{rpc:async(r,p)=>{if(r==='estado_codigo')return {data:estado,error:consultaError?Error():null};if(r==='pendientes_caja_v2')return {data:pendientes};writes++;payload=p;funcion=r;return {data:writeError?null:respuesta,error:writeError}},auth:{getSession:async()=>({data:{session:session?{user:{id:'u'}}:null}})},
 from:t=>({select:()=>({or:f=>{assert.match(f,/propietario_id.eq.u/);return {order:async()=>({data:pets})}},eq:()=>t==="mascota_propietarios"?Promise.resolve({data:[]}):({maybeSingle:async()=>({data:verified})})})})}});
 vm.runInContext(src('activar.js').replace(/\nempezar\(\);\s*$/,''),c);await c.empezar();
 return {get,submit:()=>form.events.submit({preventDefault(){}}),writes:()=>writes,payload:()=>payload,funcion:()=>funcion};
}
let a=await activar({code:'ABC-123'});assert.match(a.get('titulo').textContent,/no válido/);
a=await activar({consultaError:true});assert.equal(a.get('reintentar-activacion').hidden,false);
a=await activar({session:false});assert.equal(a.get('sin-cuenta').hidden,false);assert.equal(a.get('form-activar').hidden,true);
a=await activar();assert.equal(a.get('lista-mascotas').querySelectorAll()[0].checked,false);await a.submit();assert.equal(a.writes(),0);
a.get('lista-mascotas').querySelectorAll()[0].checked=true;await a.submit();assert.equal(a.payload().p_mascota,'a');assert.equal(a.get('titulo').textContent,'Producto vinculado');
a=await activar({writeError:Error(),verified:{tipo:'placa',usuario_id:'u',mascota_id:'a',activado_en:'hoy'}});a.get('lista-mascotas').querySelectorAll()[0].checked=true;await a.submit();assert.equal(a.get('titulo').textContent,'Producto vinculado');
a=await activar({writeError:Error(),verified:{tipo:'placa',usuario_id:'otro',mascota_id:'a',activado_en:'hoy'}});a.get('lista-mascotas').querySelectorAll()[0].checked=true;await a.submit();assert.match(a.get('titulo').textContent,/No podemos confirmar/);
assert.equal((a=await activar()).get('campo-clave').hidden,false);
a=await activar({pendientes:{placa:1}});assert.equal(a.get('campo-clave').hidden,true);a.get('lista-mascotas').querySelectorAll()[0].checked=true;await a.submit();await null;assert.equal(a.funcion(),'activar_producto_v2');assert.equal(a.payload().p_clave,null);await new Promise(r=>setTimeout(r));assert.match(a.get('texto').textContent,/demás piezas/);
a=await activar({pendientes:{placa:1},respuesta:'falta_clave'});a.get('lista-mascotas').querySelectorAll()[0].checked=true;await a.submit();assert.equal(a.get('campo-clave').hidden,false);
for(const respuesta of ['no_valida','completa','espera','cualquier cosa']){a=await activar({respuesta});a.get('lista-mascotas').querySelectorAll()[0].checked=true;await a.submit();
 assert.equal(a.funcion(),'activar_producto_v2');assert.equal(a.payload().p_clave,'CLAVE');assert.notEqual(a.get('titulo').textContent,'Producto vinculado');assert.equal(a.get('aviso').tipo,'error')}
a=await activar({pets:[]});assert.equal(a.get('sin-mascotas').hidden,false);assert.equal(a.get('boton-activar').hidden,true);
console.log('Activación: 14 escenarios ficticios correctos (código, conexión, sesión, elección, confirmación y respuesta incierta).');

const liberada={tipo:'placa',activado:true,revocado:false,liberado:true};
a=await activar({estado:liberada,verified:null});assert.equal(a.get('form-activar').hidden,true);
assert.equal(a.get('titulo').textContent,'Placa sin vincular');
a=await activar({estado:liberada,verified:{tipo:'placa',usuario_id:'u',liberado_en:'hoy'}});
assert.equal(a.get('form-activar').hidden,false);a.get('lista-mascotas').querySelectorAll()[0].checked=true;await a.submit();assert.equal(a.payload().p_mascota,'a');assert.equal(a.funcion(),'activar_codigo');assert.equal(a.get('campo-clave').hidden,true);
a=await activar({estado:liberada,session:false});assert.equal(a.get('enlace-registro').hidden,true);assert.equal(a.get('form-activar').hidden,true);
console.log('Placa reservada: acceso del titular, sin acceso ajeno, y entrada sin registro innecesario.');
