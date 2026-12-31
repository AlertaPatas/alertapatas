// Emergencia (alerta.html): la carta y «cómo recogerla» desaparecen en cuanto el servidor dice que ya no corresponden,
// aunque lo demás falle, y ninguna respuesta atrasada las devuelve a la pantalla.
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const esperar=async(n=6)=>{for(let i=0;i<n;i++)await new Promise(r=>setTimeout(r))};
const crear=()=>({hidden:false,disabled:false,textContent:'',children:[],events:{},focus(){},after(){},remove(){},querySelector:()=>crear(),setAttribute(){},scrollIntoView(){},classList:{toggle(){},add(){}},
  append(...x){this.children=[...this.children.filter(y=>!x.includes(y)),...x]},replaceChildren(...x){this.children=x},addEventListener(k,f){this.events[k]=f},set innerHTML(v){if(!v)this.children=[]}});
const letra=n=>!n?'':typeof n==='string'?n:[n.textContent,...n.children.map(letra)].join(' ');
const real={propietario:'Ana',contacto:'Cid',creado_en:new Date().toISOString(),cobertura_individual:true,respuesta:'me_encargo',renunciadas:[]};
const LUA={id:'a',nombre:'Lua',especie:'perro',aceptada:true,dieta:'DIETA-LUA'},MILO={id:'b',nombre:'Milo',especie:'gato',aceptada:true,dieta:'DIETA-MILO'};
const CARTAS=[{id:'a',nombre:'Lua',texto:'CARTA-LUA',de:'Ana'},{id:'b',nombre:'Milo',texto:'CARTA-MILO',de:'Ana'}],LLAVES=[{id:'a',nombre:'Lua',texto:'LLAVE-LUA'},{id:'b',nombre:'Milo',texto:'LLAVE-MILO'}];
async function abrir(data={...real,mascotas:[LUA,MILO]}){
  const n=new Map(),get=id=>{if(!n.has(id))n.set(id,crear());return n.get(id)},ev={},doc={getElementById:get,createElement:crear,querySelector:crear,querySelectorAll:s=>s.startsWith('#lista-renunciar')?(r.marcadas||[]):[],createTextNode:t=>t,addEventListener:(k,f)=>{ev[k]=f},hidden:false};
  const r={ver_alerta:data,leer_cartas_v2:CARTAS,leer_recogidas_v2:LLAVES,falla:{},retener:{},pdf:[]},nav={onLine:true};
  for(const id of ['alerta-antigua','error-consulta','no-existe'])get(id).hidden=true;
  const c=vm.createContext({document:doc,URLSearchParams,location:{search:'?c=T'},navigator:nav,setInterval:f=>{ev.minuto=f},window:{scrollTo(){},addEventListener:(k,f)=>{ev[k]=f}},nombreDeEspecie:x=>x,Node:class{},confirm:()=>true,estadoPublico(){},
    mostrarErrorConsultaPublica(){get('contenido').hidden=true;get('no-existe').hidden=true;get('error-consulta').hidden=false},
    cargarLibrerias(){},pdfCarta:async(x)=>{await r.generando?.();if(x.sigue&&!await x.sigue())throw Error('ya no');r.pdf.push(x.texto)},
    bd:{auth:{getSession:async()=>({data:{session:null}})},rpc:async(nombre)=>{
      const dato=r.falla[nombre]?{error:{message:'503'}}:{data:structuredClone(nombre in r?r[nombre]:true)};
      if(r.retener[nombre]){const cola=r.retener[nombre];await new Promise(ok=>cola.push(ok))}
      if(dato.error==='red')throw Error('red');return dato}}});
  get('cartas').hidden=true;vm.runInContext(src('alerta.js'),c);await esperar();
  const ver=()=>['cartas','ahora-recoger','lista-cuidados'].map(id=>letra(get(id))).join(' ');
  return {get,r,nav,doc,ver,memoria:()=>vm.runInContext('JSON.stringify([alerta,typeof privado==="undefined"?[document.getElementById("cartas").datos,document.getElementById("ahora-recoger").datos]:privado])',c),vuelve:async(k='visibilitychange')=>{ev[k]({persisted:true});await esperar()},
    boton:nombre=>{const art=get('cartas').children.find(x=>letra(x).includes('CARTA-'+nombre));return art.children.at(-1).children.find(x=>x.textContent==='Descargar la carta')},renunciar:()=>get('boton-renunciar-ayuda').events.click()};
}
const fallos=[];let hechas=0;
const caso=async(que,f)=>{hechas++;try{await f()}catch(e){fallos.push(que+' → '+String(e.message).split('\n')[0])}};
const nada=(p,x=['LUA','MILO'])=>x.forEach(m=>{assert.ok(!p.ver().includes(m),'en pantalla: '+m);assert.ok(!p.memoria().includes('CARTA-'+m)&&!p.memoria().includes('LLAVE-'+m),'en memoria: '+m)});
const todo=['ver_alerta','leer_cartas_v2','leer_recogidas_v2'],lecturas={leer_cartas_v2:true,leer_recogidas_v2:true};
const total={...real,mascotas:[],respuesta:'me_encargo'},soloLua={...real,mascotas:[LUA]};
for(const evento of ['visibilitychange','pageshow','online','minuto']){
  await caso('retirada total + 503 ('+evento+')',async()=>{const p=await abrir();p.r.ver_alerta=total;p.r.falla=lecturas;await p.vuelve(evento);nada(p)});
  await caso('retirada parcial + 503 ('+evento+')',async()=>{const p=await abrir();p.r.ver_alerta=soloLua;p.r.falla=lecturas;await p.vuelve(evento);nada(p,['MILO']);assert.match(p.ver(),/CARTA-LUA/,'la autorizada sigue');assert.match(p.ver(),/LLAVE-LUA/)});
  await caso('la alerta ya no se ve + 503 ('+evento+')',async()=>{const p=await abrir();p.r.ver_alerta=null;p.r.falla=lecturas;await p.vuelve(evento);nada(p);assert.equal(p.get('error-consulta').hidden,false,'no se afirma que no exista')});
}
await caso('retirada total y parcial sin fallos',async()=>{let p=await abrir();p.r.ver_alerta=total;p.r.leer_cartas_v2=[];p.r.leer_recogidas_v2=[];await p.vuelve();nada(p);
  p=await abrir();const lua=p.get('cartas').children[0];p.r.ver_alerta=soloLua;p.r.leer_cartas_v2=CARTAS.slice(0,1);p.r.leer_recogidas_v2=LLAVES.slice(0,1);await p.vuelve();nada(p,['MILO']);assert.match(p.ver(),/CARTA-LUA/);assert.equal(p.get('cartas').children[0],lua,'quien está leyendo la otra carta no la pierde')});
await caso('mientras se vuelve a pedir ya no se ve',async()=>{const p=await abrir();p.r.ver_alerta=soloLua;p.r.retener={leer_cartas_v2:[],leer_recogidas_v2:[]};await p.vuelve();nada(p,['MILO'])});
await caso('una carta atrasada no vuelve',async()=>{const p=await abrir();const cola=[];p.r.retener={leer_cartas_v2:cola,leer_recogidas_v2:cola};await p.vuelve('minuto');
  p.r.retener={};p.r.ver_alerta=total;p.r.falla=lecturas;await p.vuelve();cola.forEach(f=>f());await esperar();nada(p)});
await caso('una alerta atrasada no vuelve',async()=>{const p=await abrir();const cola=[];p.r.retener={ver_alerta:cola};p.r.marcadas=[{value:'a'},{value:'b'}];p.r.renunciar_ayuda_v2=true;
  const v=p.vuelve('minuto');await v;p.r.retener={};p.r.ver_alerta={...total,renunciadas:['a','b']};p.r.leer_cartas_v2=[];p.r.leer_recogidas_v2=[];p.get('renunciar-ayuda').hidden=false;await p.renunciar();await esperar();nada(p);cola.forEach(f=>f());await esperar();nada(p)});
await caso('renuncia a una y la página no se puede comprobar',async()=>{const p=await abrir();p.r.marcadas=[{value:'b'}];p.r.falla=Object.fromEntries(todo.map(x=>[x,true]));await p.renunciar();await esperar();nada(p);assert.equal(p.get('error-consulta').hidden,false);
  p.r.falla={};p.r.ver_alerta={...soloLua,renunciadas:['b']};p.r.leer_cartas_v2=CARTAS.slice(0,1);p.r.leer_recogidas_v2=LLAVES.slice(0,1);await p.vuelve('online');assert.match(p.ver(),/CARTA-LUA/);nada(p,['MILO']);assert.equal(p.get('contenido').hidden,false)});
await caso('emergencia terminada + 503',async()=>{const p=await abrir();p.r.ver_alerta={...real,terminado_en:'x',mascotas:[]};p.r.falla=lecturas;await p.vuelve();nada(p)});
await caso('tras un fallo, al recuperarse vuelve lo autorizado',async()=>{const p=await abrir();p.r.ver_alerta=soloLua;p.r.falla=lecturas;await p.vuelve();p.r.falla={};p.r.leer_cartas_v2=CARTAS.slice(0,1);p.r.leer_recogidas_v2=LLAVES.slice(0,1);await p.vuelve('online');assert.match(p.ver(),/CARTA-LUA/);nada(p,['MILO'])});
await caso('sin conexión y sin cambios se sigue leyendo',async()=>{const p=await abrir();p.r.falla=Object.fromEntries(todo.map(x=>[x,true]));await p.vuelve('minuto');assert.match(p.ver(),/CARTA-MILO/);p.nav.onLine=false;await p.vuelve();assert.match(p.ver(),/CARTA-MILO/);assert.match(p.ver(),/LLAVE-LUA/);
  p.r.falla=lecturas;p.nav.onLine=true;await p.vuelve();assert.match(p.ver(),/CARTA-MILO/,'el servidor ha confirmado que sigue cuidando')});
await caso('no se ha podido comprobar al volver: tampoco queda en memoria',async()=>{const p=await abrir();p.r.falla={ver_alerta:true};await p.vuelve();nada(p);assert.ok(!p.memoria().includes('DIETA'))});
// Pasados tres días solo queda la carta
await caso('solo la carta: se retira, y sin conexión se conserva',async()=>{const p=await abrir(null);assert.match(p.ver(),/CARTA-LUA/);p.r.falla=Object.fromEntries(todo.map(x=>[x,true]));await p.vuelve('minuto');assert.match(p.ver(),/CARTA-LUA/);assert.equal(p.get('error-consulta').hidden,true);
  p.r.falla={leer_cartas_v2:true};await p.vuelve();nada(p);assert.equal(p.get('error-consulta').hidden,false);p.r.falla={};await p.vuelve('online');assert.match(p.ver(),/CARTA-LUA/);p.r.leer_cartas_v2=[];await p.vuelve();nada(p);assert.equal(p.get('no-existe').hidden,false)});
// El PDF
await caso('se retira mientras se prepara el PDF',async()=>{const p=await abrir();let seguir;p.r.generando=()=>new Promise(r=>seguir=r);p.boton('MILO').events.click();await esperar();p.r.ver_alerta=soloLua;p.r.falla=lecturas;await p.vuelve();seguir();await esperar();assert.deepEqual(p.r.pdf,[])});
const amedias=async()=>{const p=await abrir();let seguir;p.r.generando=()=>new Promise(r=>seguir=r);p.boton('MILO').events.click();await esperar();return {p,seguir:async()=>{seguir();await esperar()}}};
await caso('se retira mientras se prepara y la página aún no lo sabe',async()=>{const {p,seguir}=await amedias();p.r.leer_cartas_v2=CARTAS.slice(0,1);await seguir();assert.deepEqual(p.r.pdf,[]);assert.ok(!p.ver().includes('CARTA-MILO'),'y desaparece de la pantalla');assert.match(p.ver(),/CARTA-LUA/)});
await caso('cambia el texto mientras se prepara: no se guarda el antiguo',async()=>{const {p,seguir}=await amedias();p.r.leer_cartas_v2=[CARTAS[0],{...CARTAS[1],texto:'OTRA'}];await seguir();assert.deepEqual(p.r.pdf,[])});
await caso('la última comprobación la adelanta otra lectura: se espera a saberlo',async()=>{const {p,seguir}=await amedias();const cola=[];p.r.retener={leer_cartas_v2:cola};await seguir();p.r.retener={};p.r.leer_cartas_v2=CARTAS.slice(0,1);
  await p.vuelve();cola.forEach(f=>f());await esperar();assert.deepEqual(p.r.pdf,[])});
await caso('se queda sin conexión mientras se prepara: se guarda la que estaba leyendo',async()=>{const {p,seguir}=await amedias();p.nav.onLine=false;p.r.falla=Object.fromEntries(todo.map(x=>[x,true]));await seguir();assert.deepEqual(p.r.pdf,['CARTA-MILO'])});
await caso('solo la carta: se retira mientras se prepara',async()=>{const p=await abrir(null);let seguir;p.r.generando=()=>new Promise(r=>seguir=r);p.boton('LUA').events.click();await esperar();p.r.leer_cartas_v2=[];seguir();await esperar();assert.deepEqual(p.r.pdf,[])});
await caso('se había retirado antes de pulsar',async()=>{const p=await abrir();p.r.leer_cartas_v2=CARTAS.slice(0,1);const b=p.boton('MILO');b.events.click();await esperar();assert.deepEqual(p.r.pdf,[]);assert.ok(!p.ver().includes('CARTA-MILO'))});
await caso('el PDF de siempre, también sin conexión',async()=>{const p=await abrir();p.boton('LUA').events.click();await esperar();p.r.falla=lecturas;p.boton('MILO').events.click();await esperar();assert.deepEqual(p.r.pdf,['CARTA-LUA','CARTA-MILO'])});
await caso('simulacro: ni carta ni recogida',async()=>{const p=await abrir({...real,es_prueba:true,mascotas:[LUA]});assert.ok(!p.ver().includes('CARTA')&&!p.ver().includes('LLAVE'))});
await caso('una comprobación colgada no impide la siguiente',async()=>{const p=await abrir();const cola=[];p.r.retener={ver_alerta:cola};await p.vuelve('minuto');p.r.retener={};p.r.ver_alerta=total;p.r.falla=lecturas;await p.vuelve();nada(p);cola.forEach(f=>f());await esperar();nada(p)});
if(fallos.length){console.error(fallos.length+' de '+hechas+' casos mal:\n'+fallos.join('\n'));process.exit(1)}
console.log('Datos retirados: '+hechas+' casos: retirada total y parcial, fallos del servidor, respuestas atrasadas, renuncia, sin conexión y PDF.');
