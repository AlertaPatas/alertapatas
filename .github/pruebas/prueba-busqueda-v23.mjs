// Regresión local de selección de zona y cambio de estado. Sin red, GPS ni Supabase reales.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const source=name=>readFileSync(new URL('../../js/'+name,import.meta.url),'utf8');
const fragment=(s,ini,fin)=>s.slice(s.indexOf(ini),s.indexOf(fin,s.indexOf(ini)));
const elems=new Map(), get=id=>{if(!elems.has(id))elems.set(id,{textContent:'',disabled:false,hidden:false,scrollIntoView(){},setAttribute(){}});return elems.get(id)};
const form=get('form-busqueda'), dialog=get('ventana-busqueda'), boton={};
Object.assign(form,{mensaje:{value:''},avisar_comunidad:{},sin_lugar:{},unirme:{},querySelector:()=>boton});
Object.assign(dialog,{open:false,showModal(){this.open=true},close(){this.open=false}});
let loads=[], geo=[], marker, map, mapActions={}, markerActions={}, notices=[], rpcError=null, updated=0, closure=0, refreshOk=true, deferred=null, rpcData='finalizada', cierre;
const L={marker(sitio){marker={p:{lat:sitio[0],lng:sitio[1]},setLatLng(x){this.p=Array.isArray(x)?{lat:x[0],lng:x[1]}:x},getLatLng(){return this.p},addTo(){return this},on(k,f){markerActions[k]=f}};return marker}};
const ctx=vm.createContext({
 FALTA_LUGAR:'Elige dónde',pintarEleccionLugar(){},
 ponerBuscadorDireccion:()=>({limpiar(){},vaciar(){}}),
 plegarAlBorrar:async()=>{},
 document:{getElementById:get,querySelectorAll:()=>[]},window:{L},L,zones:[],zonas:[],miembro:null,CENTRO_ESPANA:[40,-3],RADIO_DEFECTO_KM:5,RADIO_MAX_KM:20,
 cerrarInfo(){},mostrarSinLugar(){},cargarLeaflet:()=>new Promise((r,j)=>loads.push({r,j})),setTimeout:f=>f(),iconoPin(){},
 nuevoMapa(){map={zoom:15,getZoom(){return this.zoom},on(k,f){mapActions[k]=f},setView(s,z){if(z>5)this.zoom=z},invalidateSize(){}};return map},
 pedirUbicacion:()=>new Promise(r=>geo.push(r)),redondear:n=>n,guardarMiembro:async()=>null,cargarComunidad(){},
 bd:{from(){return {update(){updated++;return {eq:()=>deferred||Promise.resolve({error:null})}}}},rpc:async(n,d)=>{assert.equal(n,'finalizar_busqueda_v2');cierre=d;closure++;await deferred;return {data:rpcData,error:rpcError}}},
 mascotas:[],solicitudes:new Map(),COMUNIDAD_PENDIENTE:"",mostrarAviso:(_a,m,t)=>notices.push([m,t]),aviso:{},traducirError:e=>e.message,
 preguntarSiHaVuelto:async()=> 'volvio',cargarMascotas:async()=>refreshOk
});
const cx=source('conexion.js');vm.runInContext(cx.slice(cx.indexOf('const ZOOM_CALLES'),cx.indexOf('// Traduce al español')),ctx);
const comunidad=source('comunidad.js'),cuenta=source('mi-cuenta.js');
vm.runInContext(fragment(comunidad,'const ventanaBusqueda =','// «No lo sé»: se esconde'),ctx);
vm.runInContext(fragment(comunidad,'async function ponerEnMiUbicacion()','document.getElementById("busqueda-ubicacion").addEventListener'),ctx);
const open=(m={nombre:'Nube'},move=false)=>{ctx.pet=m;ctx.move=move;const r=vm.runInContext('preguntarDondeSePerdio(pet, move)',ctx);vm.runInContext('sesionBusqueda.eleccion||=eleccion',ctx);return r};ctx.eleccion='mapa';
const submit=()=>form.onsubmit({preventDefault(){}});
const resolveMap=async()=>{loads.at(-1).r();await Promise.resolve();await Promise.resolve()};
ctx.eleccion='';let sinElegir=open();await submit();assert(dialog.open);assert(notices.some(([m])=>/Elige dónde/.test(m)),'sin elegir ninguno de los tres botones no se empieza');get('busqueda-cancelar').onclick();assert.equal(await sinElegir,null);notices.length=0;ctx.eleccion='mapa';loads.length=0;
let result=open();get('busqueda-cancelar').onclick();assert.equal(await result,null);loads[0].r();await Promise.resolve();assert.equal(dialog.open,false);
result=open();await submit();assert(dialog.open);assert.match(get('busqueda-estado-mapa').textContent,/no está disponible/);await resolveMap();
await submit();assert(dialog.open);assert.match(get('busqueda-estado-mapa').textContent,/Marca el lugar/);assert.equal(geo.length,0);
map.zoom=5;mapActions.click({latlng:{lat:42,lng:1}});assert.equal(map.zoom,10);await submit();assert(dialog.open,'un toque lejano no vale');map.zoom=15;mapActions.click({latlng:{lat:42,lng:1}});await submit();assert.equal((await result).latitud,42);
result=open();form.sin_lugar.checked=true;await submit();const sin=await result;assert.equal(sin.latitud,null);assert.equal(sin.avisar,false);loads.at(-1).r();await Promise.resolve();
result=open({nombre:'Nube',busqueda_latitud:41,busqueda_longitud:2},true);loads.at(-1).j(Error('offline'));await Promise.resolve();await Promise.resolve();form.sin_lugar.checked=true;await submit();assert(dialog.open);get('busqueda-cancelar').onclick();assert.equal(await result,null);
result=open();await resolveMap();const locating=vm.runInContext('ponerEnMiUbicacion()',ctx);get('busqueda-cancelar').onclick();await result;
result=open({nombre:'Luna'});await resolveMap();geo[0]({latitud:12,longitud:13});await locating;await submit();assert(dialog.open);mapActions.click({latlng:{lat:43,lng:5}});await submit();assert.equal((await result).latitud,43);
result=open();await resolveMap();const locate2=vm.runInContext('ponerEnMiUbicacion()',ctx);geo[1]({latitud:44,longitud:6});await locate2;await submit();assert.equal((await result).latitud,44);
result=open();await resolveMap();const locate3=vm.runInContext('ponerEnMiUbicacion()',ctx);mapActions.click({latlng:{lat:45,lng:7}});geo[2]({latitud:10,longitud:20});await locate3;await submit();assert.equal((await result).latitud,45);
vm.runInContext(fragment(cuenta,'let cambiandoBusqueda =','// «Cambiar mensaje»'),ctx);
// Finalizar es una sola petición, con la búsqueda que se ve en pantalla; no se escribe la ficha por separado
ctx.tag={disabled:false};ctx.pet={id:'a',modo_perdida:true,nombre:'Nube',perdida_desde:'2026-01-02T03:04:05.678901+00:00'};
let complete;deferred=new Promise(r=>complete=r);const before=updated;const changing=vm.runInContext('cambiarModoPerdida(pet,tag)',ctx);assert.equal(ctx.tag.disabled,true);await vm.runInContext('cambiarModoPerdida(pet,tag)',ctx);complete();await changing;assert.equal(updated,before);assert.equal(closure,1);assert.equal(ctx.tag.disabled,false);
assert.equal(cierre.p_mascota,'a');assert.equal(cierre.p_volvio,true);assert.equal(cierre.p_desde,ctx.pet.perdida_desde);assert.match(notices.at(-1)[0],/está en casa/);
// Se pierde la respuesta: manda lo que diga la cuenta
deferred=null;rpcData=null;rpcError={message:'fallo'};ctx.mascotas=[{id:'a',modo_perdida:true}];await vm.runInContext('cambiarModoPerdida(pet,tag)',ctx);assert.deepEqual(notices.at(-1),['fallo','error']);assert.equal(ctx.tag.disabled,false);
ctx.mascotas=[{id:'a',modo_perdida:false}];await vm.runInContext('cambiarModoPerdida(pet,tag)',ctx);assert.match(notices.at(-1)[0],/está en casa/);
refreshOk=false;await vm.runInContext('cambiarModoPerdida(pet,tag)',ctx);assert.deepEqual(notices.at(-1),['fallo','error'],'sin poder comprobarlo no se da por hecho');
// Ya hay otra búsqueda en marcha: no se toca y se dice
refreshOk=true;rpcError=null;rpcData='otra';await vm.runInContext('cambiarModoPerdida(pet,tag)',ctx);assert.match(notices.at(-1)[0],/ha cambiado desde otro dispositivo/);
rpcData='finalizada';refreshOk=false;await vm.runInContext('cambiarModoPerdida(pet,tag)',ctx);assert.match(notices.at(-1)[0],/Cambio guardado/);
console.log('Búsqueda V2.3: 15 escenarios ficticios correctos (cancelación, mapa, punto explícito, sin zona, GPS tardío, doble clic, cierre, respuesta perdida, búsqueda cambiada y recarga).');
