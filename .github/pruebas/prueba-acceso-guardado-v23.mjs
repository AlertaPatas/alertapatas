import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const fragment=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function el(){return {disabled:false,hidden:false,textContent:'Guardar',value:'',type:'text',dataset:{},events:{},attrs:{},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this.attrs[k]},addEventListener(k,f){this.events[k]=f},focus(){this.focused=true},classList:{toggle(){}}};}
{
 const boton=el(), input=el(), nav=el(), google=el(), form=el(), aviso=el(), mensajes=[];
 google.disabled=true; form.querySelector=()=>boton; form.querySelectorAll=()=>[boton,input];
 const c=vm.createContext({document:{querySelectorAll:()=>[nav,google]},aviso,mostrarAviso:(_a,m,t)=>mensajes.push([m,t])});
 vm.runInContext('let accesoOcupado=false;'+fragment(src('entrar.js'),'async function conBotonOcupado','// ---------- ENTRAR'),c);
 let resolve,calls=0;
 const p=c.conBotonOcupado(form,()=>{calls++;return new Promise(r=>resolve=r)});
 await c.conBotonOcupado(form,()=>calls++);assert.equal(calls,1);assert.equal(input.disabled,true);assert.equal(nav.disabled,true);
 resolve();await p;assert.equal(input.disabled,false);assert.equal(nav.disabled,false);assert.equal(google.disabled,true);
 await c.conBotonOcupado(form,async()=>{throw Error()});assert.equal(boton.disabled,false);assert.equal(aviso.focused,true);assert.equal(mensajes.at(-1)[1],'error');
 console.log('Acceso: 3 comprobaciones (bloqueo, restauración de controles y error de conexión).');
}
{
 const boton=el(), campo=el();campo.type='password';boton.dataset.verContrasena='clave';
 const c=vm.createContext({document:{querySelectorAll:()=>[boton],getElementById:()=>campo}});
 vm.runInContext(fragment(src('app.js'),'// Mostrar contraseña','// ---------- Invitaciones'),c);
 boton.events.click();assert.equal(campo.type,'text');assert.equal(boton.textContent,'Ocultar contraseña');
 boton.events.click();assert.equal(campo.type,'password');assert.equal(boton.textContent,'Mostrar contraseña');
 console.log('Contraseña: visualización reversible correcta.');
}
{
 const p={id:'p',nombre:'Luis'}, casilla={value:'p',checked:true,dataset:{inicial:'0'}};let rows=[],writes=0,fail=false,drop=false,renuncia=false;const pedidos=[];
 const c=vm.createContext({document:{querySelectorAll:()=>[casilla]},personas:[p],planDatos:{contactos:true},permisoDe:()=>renuncia&&{estado:'renunciada'},cargarPermisosContactos:async()=>{},bd:{rpc:async(n,a)=>{pedidos.push([n,a.p_persona,a.p_mascota]);return{}},from:()=>({
 select:()=>({eq:async()=>({data:rows.map(m=>({mascota_id:m}))})}),
 insert:async({mascota_id})=>{writes++;if(fail)return{error:Error()};rows.push(mascota_id);return{}},
 delete:()=>({eq:()=>({eq:async(_,id)=>{writes++;if(!drop)rows=rows.filter(m=>m!==id);return{}}})})
 })}});
 vm.runInContext(fragment(src('confianza.js'),'async function guardarConfianzaFicha','// Nombres bonitos'),c);
 let r=await c.guardarConfianzaFicha('m');assert.equal(r.fallos.length,0);assert.equal(writes,1);
 r=await c.guardarConfianzaFicha('m');assert.equal(r.fallos.length,0);assert.equal(writes,1);
 casilla.checked=false;r=await c.guardarConfianzaFicha('m');assert.equal(r.sinMascotas.length,1);assert.equal(writes,1);
 rows.push('otra');drop=true;r=await c.guardarConfianzaFicha('m');assert.equal(r.fallos.length,1);assert.equal(rows.includes('m'),true);
 drop=false;r=await c.guardarConfianzaFicha('m');assert.equal(r.fallos.length,0);assert.equal(rows.includes('m'),false);
 renuncia=true;casilla.checked=true;{const antes=writes;r=await c.guardarConfianzaFicha('m');assert.equal(writes,antes,'quien dejó de cuidarla no se asigna sin preguntar');assert.deepEqual(pedidos,[['pedir_consentimiento_v2','p','m']]);assert.equal(r.solicitados[0],'Luis');assert.equal(casilla.checked,false)}renuncia=false;
 casilla.checked=true;fail=true;r=await c.guardarConfianzaFicha('m');assert.equal(r.fallos.length,1);
 // Cambio no editado: otra sesión puede haber retirado una asignación o añadido una nueva.
 casilla.checked=false;casilla.dataset.inicial='0';rows=['m','otra'];const prev=writes;
 r=await c.guardarConfianzaFicha('m');assert.equal(writes,prev);assert.equal(rows.includes('m'),true);
 casilla.checked=true;casilla.dataset.inicial='1';rows=['otra'];
 r=await c.guardarConfianzaFicha('m');assert.equal(writes,prev);assert.equal(rows.includes('m'),false);
 c.planDatos.contactos=false;casilla.checked=false;r=await c.guardarConfianzaFicha('m');assert.equal(r.fallos.length,1);assert.equal(writes,prev);
 console.log('Asignaciones: 9 comprobaciones ficticias (retoma sin duplicar, mínimo, RLS sin efecto, corrección y fallo).');
}
{
 const form=el(), b=el(), aviso=el(), nodes=new Map();
 form.nombre=el();form.telefono=el();form.querySelector=()=>b;
 let response={error:Error()},write={data:{nombre:'Ana',telefono:'600000000'}},writes=0,resolve,wait=false;
 const get=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
 const c=vm.createContext({document:{getElementById:get,querySelector:()=>null},formPerfil:form,planDatos:{perfil:false},usuarioId:'u',aviso,codigoTarjeta:null,tarjetaPreparadaEnCuenta:null,leerMarca:()=>false,claveTarjetaLista:()=>'x',marcarTarjetaPreparada(){},tarjetaComprobadaEnCuenta:null,casas:[{id:null}],pintarMascotasCartel(){},cartelQr:null,mostrarAviso:(_a,m,t)=>{aviso.textContent=m;aviso.tipo=t},cambiosGuardados(){},bd:{from:()=>({select:()=>({eq:()=>({single:async()=>response})}),update:()=>{writes++;return{eq:()=>({select:()=>({single:()=>wait?new Promise(r=>resolve=r):Promise.resolve(write)})})}}})}});
 vm.runInContext(fragment(src('conexion.js'),'function telefonoParaWhatsApp(telefono)','// Pide la ubicación'),c);
 vm.runInContext(fragment(src('mi-cuenta.js'),'const estadoPerfil =','// ---------- 3. LISTA DE MASCOTAS'),c);
 await c.cargarPerfil();assert.equal(b.disabled,true);assert.equal(form.nombre.disabled,true);assert.equal(get('reintentar-perfil').hidden,false);
 response={data:{nombre:'Ana',telefono:'600000000',codigo_tarjeta:'A',codigo_cartel:'B'}};await c.cargarPerfil();assert.equal(b.disabled,false);assert.equal(form.nombre.value,'Ana');
 const submit=()=>form.events.submit({preventDefault(){}});wait=true;const pending=submit();await submit();assert.equal(writes,1);resolve(write);await pending;assert.equal(aviso.textContent,'Tus datos se han guardado');assert.equal(b.disabled,false);
 wait=false;write={error:Error()};await submit();assert.equal(aviso.tipo,'error');assert.equal(form.nombre.disabled,false);
 console.log('Perfil: 4 escenarios ficticios correctos (error inicial, recarga, doble envío y fallo de escritura).');
}
{
 let row=null, inserts=0,updates=0, closed=0, warnings=[], partial=true, ids=0;
 const form=el();form.nombre=el();form.nombre.value='Nube';form.querySelectorAll=()=>[];
 const c=vm.createContext({guardarRecogida:async()=>{},formMascota:form,CAMPOS_TEXTO:['nombre'],baseFichaServidor:null,baseFichaFormulario:null,intentoAltaFicha:null,editandoId:null,idBorradorFicha:null,crypto:{randomUUID:()=>{ids++;return 'nuevo-id'}},usuarioId:'u',cuentaBloqueada:false,fotosFicha:[],fotosABorrar:[],aviso:{},sesionActiva:async()=>true,leerExtras:()=>[],placaElegida:()=>null,cerrarFicha:()=>closed++,mostrarAviso:(_a,m,t)=>warnings.push([m,t]),cargarMascotas:async()=>{},cargarPersonas(){},guardarConfianzaFicha:async()=>({sinMascotas:[],fallos:partial?['Luis']:[]}),bd:{rpc:async(_,p)=>{updates++;Object.assign(row,p.p_cambios);return {data:{ok:true,ficha:{...row}}}},from:()=>({
 select:()=>({eq:()=>({maybeSingle:async()=>({data:row})})}),
 insert:f=>({select:()=>({single:async()=>{inserts++;row={...f,propietario_id:'u'};return {error:Error('lost response')};}})}),
 update:()=>({eq:(_,id)=>({select:()=>({single:async()=>{updates++;return {data:{id}}}})})})
 })}});
 vm.runInContext(fragment(src('mi-cuenta.js'),'function serializarFotoFicha','// ---------- 8. BORRAR'),c);
 c.sesionCerrada=()=>warnings.push(['sesion cerrada']);
 c.cuentaBloqueada=true;await c.guardarFicha();assert.equal(inserts,0);assert.equal(ids,0);assert.match(warnings.at(-1)[0],/sesion cerrada/);
 c.cuentaBloqueada=false;let sesiones=0;c.sesionActiva=async()=> ++sesiones===1;
 await c.guardarFicha();assert.equal(inserts,0);assert.equal(ids,1);assert.match(warnings.at(-1)[0],/sesion cerrada/);
 c.sesionActiva=async()=>true;
 await c.guardarFicha();assert.equal(inserts,1);assert.equal(ids,1);assert.equal(closed,0);
 await c.guardarFicha();assert.equal(inserts,1);assert.equal(updates,1);assert.equal(ids,1);assert.equal(closed,0);assert.match(warnings.at(-1)[0],/quedan cambios pendientes/);
 partial=false;await c.guardarFicha();assert.equal(inserts,1);assert.equal(updates,2);assert.equal(closed,1);
 console.log('Ficha: 3 comprobaciones (respuesta perdida, recuperación con ID fijo, guardado parcial y reintento).');
}
