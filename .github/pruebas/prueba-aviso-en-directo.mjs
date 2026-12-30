// Una alerta que llega en directo a una pestaña que no se está mirando no tapa a otra más nueva. Código real, sin red.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {trabajador} from './trabajador-notificaciones.mjs';
const s=readFileSync(new URL('../../js/avisos.js',import.meta.url),'utf8');
const trozo=s.match(/^const DE_BUSQUEDA.*$/m)[0]+'\n'+s.slice(s.indexOf('// Ha terminado, o ya hay otra'),s.indexOf('// Un "ding" corto'));
const hora=n=>new Date(Date.UTC(2026,0,1,10,n)).toISOString(),turno=()=>new Promise(r=>setTimeout(r));
const aviso=(id,tipo,min,mas={})=>({id,tipo,mascota_id:tipo==='accidente'?null:'luna',creado_en:hora(min),...mas});
function pagina(){
  const p={puestas:[],cargas:[]};
  const Notification=function(){};Notification.permission='granted';
  p.ctx=vm.createContext({avisosConocidos:new Set(),avisos:[],avisosSinVer:0,tituloOriginal:'x',aviso:{},TEXTO_AVISO:{},Notification,window:{Notification},
    document:{visibilityState:'hidden',title:'x',querySelectorAll:()=>[]},mostrarAviso(){},sonarDing(){},MessageChannel,setTimeout:(f,ms)=>setTimeout(f,p.prisa?ms/100:ms),
    navigator:{serviceWorker:{getRegistration:async()=>{const f=p.frenos?.shift();if(f)await f;return p.registro}}},
    cargarAvisos:()=>new Promise(r=>p.cargas.push(lista=>{if(lista)p.ctx.avisos=lista;r()}))});
  p.registro={showNotification:(_t,o)=>p.puestas.push(o.tag)};
  p.llega=a=>{p.ctx.nuevo={new:a};return vm.runInContext('avisoNuevo(nuevo)',p.ctx)};
  vm.runInContext(trozo,p.ctx);return p;
}
const abre=aviso('a','perdida',0),cierra=aviso('b','en_casa',5),otra=aviso('c','perdida',9);
{
  const p=pagina(),una=p.llega(abre),dos=p.llega(cierra);
  p.cargas[1]([cierra,abre]);await turno();p.cargas[0]();await Promise.all([una,dos]);
  assert.deepEqual(p.puestas,['busqueda-luna'],'solo se enseña el cierre: la apertura llegó después');
}
{ const p=pagina(),una=p.llega(abre);p.cargas[0]([abre]);await una;assert.equal(p.puestas.length,1,'una búsqueda normal sí se enseña'); }
{ const p=pagina(),tres=p.llega(otra);p.cargas[0]([otra,cierra,abre]);await tres;assert.equal(p.puestas.length,1,'una búsqueda nueva tras un cierre sí se enseña'); }
{ const p=pagina(),e=p.llega(aviso('e','accidente',0));p.cargas[0]([aviso('e','accidente',0,{terminado_en:hora(1)})]);await e;assert.equal(p.puestas.length,0,'una emergencia ya terminada no se anuncia'); }
{ const p=pagina(),e=p.llega(aviso('e','accidente',0));p.cargas[0]([aviso('e','accidente',0),aviso('f','accidente',3)]);await e;assert.deepEqual(p.puestas,['aviso-e'],'otra emergencia no la esconde'); }
{ const p=pagina(),e=p.llega(abre);p.cargas[0]();await e;assert.equal(p.puestas.length,1,'sin conexión para comprobarlo, nunca se esconde'); }
// La carrera puede estar en cualquier espera: también al pedir el registro, con las dos ya cargadas
{
  const p=pagina();let soltar;p.frenos=[new Promise(r=>soltar=r)];
  const una=p.llega(abre);p.cargas[0]([abre]);await turno();
  const dos=p.llega(cierra);p.cargas[1]([cierra,abre]);await dos;soltar();await una;
  assert.equal(p.puestas.length,1,'la apertura retenida ya no se enseña');
}
// Con sw.js de verdad: ordena las de la web, las de otra pestaña y las del servidor
const conTrabajador=(p,sw)=>{p.registro={active:sw,showNotification:()=>assert.fail('las enseña sw.js, no la página')}};
{
  const sw=trabajador(),vieja=pagina(),nueva=pagina();conTrabajador(vieja,sw);conTrabajador(nueva,sw);let soltar;vieja.frenos=[new Promise(r=>soltar=r)];
  const una=vieja.llega(abre);vieja.cargas[0]([abre]);await turno();   // esta pestaña no llega a saber del cierre
  const dos=nueva.llega(cierra);nueva.cargas[0]([cierra,abre]);await dos;soltar();await una;
  assert.deepEqual(sw.vistas.map(v=>v.silent),[false,true]);assert.equal(sw.vistas[1].body,sw.vistas[0].body);assert.equal(sw.version('busqueda-luna'),Date.parse(cierra.creado_en),'dos pestañas: queda el cierre');
}
{
  const sw=trabajador(),p=pagina();conTrabajador(p,sw);
  await sw.push({titulo:'Luna ya está en casa',cuerpo:'c',etiqueta:'busqueda-luna',version:Date.parse(cierra.creado_en)+40});
  const una=p.llega(abre);p.cargas[0]([abre]);await una;assert.equal(sw.vistas.at(-1).titulo,'Luna ya está en casa','el cierre del servidor no lo tapa la página');
}
{ const p=pagina();p.prisa=true;p.registro.active={postMessage(){}};const una=p.llega(abre);p.cargas[0]([abre]);await una;assert.deepEqual(p.puestas,['busqueda-luna'],'si sw.js no contesta, se enseña igual'); }
{
  const p=pagina();p.prisa=true;p.registro.active={postMessage(){p.ctx.avisos=[cierra,abre]}};
  const una=p.llega(abre);p.cargas[0]([abre]);await una;assert.equal(p.puestas.length,0,'y mientras se esperaba ha cambiado: no se enseña');
}
console.log('Alertas en directo: 11 casos, ninguna antigua tapa a la última.');
