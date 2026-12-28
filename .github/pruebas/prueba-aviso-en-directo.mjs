// Una alerta que llega en directo a una pestaña que no se está mirando no tapa a otra más nueva. Código real, sin red.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../../js/avisos.js',import.meta.url),'utf8');
const trozo=s.slice(s.indexOf('const DE_BUSQUEDA'),s.indexOf('// Un "ding" corto'));
const hora=n=>new Date(Date.UTC(2026,0,1,10,n)).toISOString(),turno=()=>new Promise(r=>setTimeout(r));
const aviso=(id,tipo,min,mas={})=>({id,tipo,mascota_id:tipo==='accidente'?null:'luna',creado_en:hora(min),...mas});
function pagina(){
  const p={puestas:[],cargas:[]};
  const Notification=function(){};Notification.permission='granted';
  p.ctx=vm.createContext({avisosConocidos:new Set(),avisos:[],avisosSinVer:0,tituloOriginal:'x',aviso:{},TEXTO_AVISO:{},Notification,window:{Notification},
    document:{visibilityState:'hidden',title:'x',querySelectorAll:()=>[]},mostrarAviso(){},sonarDing(){},
    navigator:{serviceWorker:{getRegistration:async()=>({showNotification:(_t,o)=>p.puestas.push(o.tag)})}},
    cargarAvisos:()=>new Promise(r=>p.cargas.push(lista=>{if(lista)p.ctx.avisos=lista;r()}))});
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
console.log('Alertas en directo: 6 casos, ninguna antigua tapa a la última.');
