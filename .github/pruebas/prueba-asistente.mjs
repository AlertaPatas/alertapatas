// Regresión local del asistente. DOM y base de datos ficticios; no contacta Supabase.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const el=(textContent='')=>({textContent,disabled:false,hidden:false,children:[],events:{},dataset:{},classList:{toggle(){},add(){},remove(){}},addEventListener(k,f){this.events[k]=f},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},setAttribute(){},removeAttribute(){},focus(){}});
const ids=new Map();
const get=id=>{if(!ids.has(id))ids.set(id,el());return ids.get(id)};
const p1=el(),p2=el(),b1=el('Siguiente'),b2=el('Siguiente'),p1b=el(),b1b=el('Siguiente');
p1b.dieta={value:'Pienso'};p1b.medicacion={value:' '};p1b.querySelector=()=>b1b;
p1.nombre={value:'Nube'};p1.especie={value:'gato',append(){}};
p2.nombre={value:'Ana'};p2.telefono={value:'600000000'};p2.email={value:''};
p1.querySelector=()=>b1;p2.querySelector=()=>b2;
let movil=true,ventanas=0,altaGuardada=null,perderRespuesta=true;
let insertsMascota=0,insertsContacto=0,updatesContacto=0,pdfOk=false,failContact=false;
const avisos=[],personas=[], solicitudes=[]; let uuid=0;
const asistente=get('asistente');
asistente.querySelector=q=>q==='[data-paso="1"]'?p1:q==='[data-paso="1b"]'?p1b:q==='[data-paso="2"]'?p2:null;
asistente.querySelectorAll=q=>q==='button'?[b1,b1b,b2,get('asistente-atras'),get('asistente-ahora-no'),get('asistente-tarjeta'),get('asistente-terminar')]:[];
const ctx=vm.createContext({
 document:{getElementById:get,createElement:()=>el(),body:el()}, ESPECIES:{},VISIBILIDAD_POR_DEFECTO:{},
 window:{scrollTo(){}}, usuarioId:'test', localStorage:{getItem(){},setItem(){}},
 crypto:{randomUUID:()=> 'test-'+(++uuid)}, sesionActiva:async()=>true, sesionCerrada(){},
 aviso:{}, mostrarAviso:(_el,m)=>avisos.push(m), traducirError:e=>e.message,
 crearContactoV2:async(solicitud,datos,ids)=>{insertsContacto++;solicitudes.push(solicitud);assert.equal(ids.length,1);assert.equal(ids[0],"test-1");if(failContact)throw Error("Fallo simulado");return {id:solicitud,codigo:"test",...datos,confianza_mascotas:ids.map(mascota_id=>({mascota_id}))}},
 cargarMascotas:async()=>{},cargarPersonas:async()=>{},personas,
 telefonoParaWhatsApp:v=>v, telefonoOpcionalValido:()=>true, textoInvitacion:()=> 'invitacion-ficticia',
 mostrarSolo(){},elegirPestana(){},descargarTarjetaEmergencia:async()=>pdfOk,tarjetaLista:()=>pdfOk,esIphone:()=>movil,esAndroid:()=>false,abrirVentanaMovil(){ventanas++},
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
assert.equal(get('asistente-paso').textContent,'Paso 1 de 3');assert.match(get('asistente-pregunta-cuidados').textContent,/quien cuide de Nube corregida/);
await submit(p1b);assert.equal(altaGuardada.dieta,'Pienso');assert.equal(altaGuardada.medicacion,undefined,'lo vacío no se toca');assert.equal(get('asistente-paso').textContent,'Paso 2 de 3');
get('asistente-atras').events.click();assert.equal(vm.runInContext('pasoAsistente',ctx),'1b');await submit(p1b);assert.equal(vm.runInContext('pasoAsistente',ctx),'2');
failContact=true;await submit(p2);assert.equal(b2.disabled,false);assert.equal(avisos.at(-1),'Fallo simulado');
failContact=false;
await Promise.all([submit(p2),submit(p2)]);
assert.equal(insertsContacto,2); // un intento fallido y uno correcto
assert.equal(solicitudes[0],solicitudes[1]);
await submit(p2);assert.equal(insertsContacto,2);assert.equal(updatesContacto,0);
p2.nombre.value='Ana corregida';await submit(p2);assert.equal(insertsContacto,2);assert.equal(updatesContacto,1);
vm.runInContext('irAPaso("3")',ctx);get('asistente-atras').events.click();assert.equal(vm.runInContext('pasoAsistente',ctx),'2b');
const tarjeta=get('asistente-tarjeta'),terminar=get('asistente-terminar'),enMovil=get('asistente-movil');
vm.runInContext('irAPaso("3")',ctx);assert.equal(enMovil.className,'boton');assert.equal(terminar.textContent,'Lo haré luego');
enMovil.events.click();assert.equal(ventanas,1);
await tarjeta.events.click();assert.equal(tarjeta.textContent,'Descargar para imprimir');assert.equal(tarjeta.disabled,false);
// Sin tarjeta y sin que nadie haya aceptado, el final no dice que el plan funcione
get('asistente-invitar-botones').querySelector=()=>({href:'https://wa.me/x'});
await terminar.events.click();const resumen=()=>get('asistente-resumen').children.map(li=>li.children[1].children.map(x=>x.textContent).join('|')).join(' / ');
assert.equal(get('asistente-fin-titulo').textContent,'Falta que Ana corregida acepte');assert.match(get('asistente-fin-nota').textContent,/nadie recibiría el aviso/);
assert.equal(resumen(),'Nube corregida|Con su comida apuntada|Hecho / Ana corregida|Tiene que aceptar tu invitación|Pendiente / Tu tarjeta de emergencia|Falta guardarla o imprimirla|Pendiente');
assert.equal(get('asistente-fin-botones').children.map(b=>b.textContent).join(),'Volver a escribir a Ana corregida,Ver mi plan');
pdfOk=true;movil=false;vm.runInContext('irAPaso("3")',ctx);await tarjeta.events.click();assert.equal(tarjeta.textContent,'Descargar de nuevo');assert.equal(terminar.className,'boton');assert.equal(terminar.textContent,'Siguiente');assert.equal(enMovil.hidden,true);
personas.push({id:solicitudes[0],nombre:'Ana corregida',estado:'aceptada'});await terminar.events.click();
assert.equal(get('asistente-fin-titulo').textContent,'Ana corregida ya ha aceptado');assert.equal(get('asistente-fin-botones').children.length,1);
console.log('Asistente: Escenarios de regresión correctos (doble clic, alta confirmada tras perder la respuesta, fallo, retorno, edición, cuidados, tarjeta y final)');
