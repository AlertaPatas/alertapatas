// Regresión local del asistente. DOM y base de datos ficticios; no contacta Supabase.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const el=(textContent='')=>({textContent,disabled:false,hidden:false,children:[],events:{},dataset:{},classList:{toggle(){},add(){},remove(){}},addEventListener(k,f){this.events[k]=f},append(...a){this.children.push(...a)},setAttribute(){},removeAttribute(){},focus(){}});
const ids=new Map();
const get=id=>{if(!ids.has(id))ids.set(id,el());return ids.get(id)};
const p1=el(),p2=el(),b1=el('Siguiente'),b2=el('Siguiente');
p1.nombre={value:'Nube'};p1.especie={value:'gato',append(){}};
p2.nombre={value:'Ana'};p2.telefono={value:'600000000'};p2.email={value:''};
p1.querySelector=()=>b1;p2.querySelector=()=>b2;
let altaGuardada=null,perderRespuesta=true;
let insertsMascota=0,insertsContacto=0,updatesContacto=0,pdfOk=false,failContact=false;
const avisos=[],personas=[], solicitudes=[]; let uuid=0;
const asistente=get('asistente');
asistente.querySelector=q=>q==='[data-paso="1"]'?p1:q==='[data-paso="2"]'?p2:null;
asistente.querySelectorAll=q=>q==='button'?[b1,b2,get('asistente-atras'),get('asistente-ahora-no'),get('asistente-tarjeta'),get('asistente-terminar')]:[];
const ctx=vm.createContext({
 document:{getElementById:get,createElement:()=>el(),body:el()}, ESPECIES:{},VISIBILIDAD_POR_DEFECTO:{},
 window:{scrollTo(){}}, usuarioId:'test', localStorage:{getItem(){},setItem(){}},
 crypto:{randomUUID:()=> 'test-'+(++uuid)}, sesionActiva:async()=>true, sesionCerrada(){},
 aviso:{}, mostrarAviso:(_el,m)=>avisos.push(m), traducirError:e=>e.message,
 crearContactoV2:async(solicitud,datos,ids)=>{insertsContacto++;solicitudes.push(solicitud);assert.equal(ids.length,1);assert.equal(ids[0],"test-1");if(failContact)throw Error("Fallo simulado");return {id:solicitud,codigo:"test",...datos,confianza_mascotas:ids.map(mascota_id=>({mascota_id}))}},
 cargarMascotas:async()=>{},cargarPersonas:async()=>{},personas,
 telefonoParaWhatsApp:v=>v, telefonoOpcionalValido:()=>true, textoInvitacion:()=> 'invitacion-ficticia',
 mostrarSolo(){},elegirPestana(){},descargarTarjetaEmergencia:async()=>pdfOk,
 bd:{async rpc(nombre,args){assert.equal(nombre,"guardar_cambios_mascota_v2");assert.equal(args.p_id,altaGuardada.id);altaGuardada={...altaGuardada,...args.p_cambios};return {data:{ok:true,ficha:altaGuardada}}},from(tabla){return {
  select(){return {eq(k,id){return {async maybeSingle(){return {data:altaGuardada?.id===id?altaGuardada:null,error:null}}}}}},
  insert(datos){
    if(tabla==='mascotas'){insertsMascota++;altaGuardada={...datos,propietario_id:'test'};if(perderRespuesta){perderRespuesta=false;throw Error('Respuesta perdida')}return Promise.resolve({error:null})}
    throw Error('Alta de contacto no atómica');
  },
  update(){return {async eq(){if(tabla==='personas_confianza')updatesContacto++;return {error:null}}}}
 }}}
});
vm.runInContext(readFileSync(path.join(root,'js/asistente.js'),'utf8'),ctx);
const submit=p=>p.events.submit({preventDefault(){}});
await Promise.all([submit(p1),submit(p1)]);
assert.equal(insertsMascota,1);
assert.match(avisos.at(-1),/No hemos podido completar/);
p1.nombre.value="Nube corregida";
await submit(p1);
assert.equal(insertsMascota,1);assert.equal(altaGuardada.id,'test-1');assert.equal(altaGuardada.nombre,"Nube corregida");
assert.equal(get('asistente-paso').textContent,'Paso 2 de 3');
failContact=true;await submit(p2);assert.equal(b2.disabled,false);assert.equal(avisos.at(-1),'Fallo simulado');
failContact=false;
await Promise.all([submit(p2),submit(p2)]);
assert.equal(insertsContacto,2); // un intento fallido y uno correcto
assert.equal(solicitudes[0],solicitudes[1]);
await submit(p2);assert.equal(insertsContacto,2);assert.equal(updatesContacto,0);
p2.nombre.value='Ana corregida';await submit(p2);assert.equal(insertsContacto,2);assert.equal(updatesContacto,1);
vm.runInContext('irAPaso("3")',ctx);get('asistente-atras').events.click();assert.equal(vm.runInContext('pasoAsistente',ctx),'2b');
const tarjeta=get('asistente-tarjeta');
await tarjeta.events.click({currentTarget:tarjeta});assert.equal(tarjeta.textContent,'Descargar mi tarjeta de emergencia');assert.equal(tarjeta.disabled,false);
pdfOk=true;await tarjeta.events.click({currentTarget:tarjeta});assert.equal(tarjeta.textContent,'Descargar de nuevo');assert.equal(get('asistente-terminar').className,'boton');
console.log('Asistente: Escenarios de regresión correctos (doble clic, alta confirmada tras perder la respuesta, fallo, retorno, edición, descarga)');
