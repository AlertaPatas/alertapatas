// Ejecuta la función alertar-comunidad de verdad contra un PostgreSQL local, con el correo y las notificaciones imitados.
// Nada sale del ordenador. RAIZ: otra copia del proyecto (para comprobar versiones anteriores).
import {spawn} from 'node:child_process';
import {registerHooks} from 'node:module';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';

export const RAIZ=resolve(process.env.RAIZ||new URL('../..',import.meta.url).pathname);
let BASE=process.env.PGDATABASE;
export const usarBase=b=>BASE=b;
// Cada llamada es una conexión distinta
export const sql=(texto,{base=BASE,antes=''}={})=>new Promise((ok,no)=>{
  const p=spawn('psql',['-qAtX','-v','ON_ERROR_STOP=1','-d',base]);let o='',e='';
  p.stdout.on('data',d=>o+=d);p.stderr.on('data',d=>e+=d);p.on('close',c=>c?no(Object.assign(Error(e.trim().split('\n')[0]),{todo:e})):ok(o.trim()));
  p.stdin.end(antes+texto+'\n');
});
export const lit=v=>v===null||v===undefined?'null':Array.isArray(v)?"'{"+v.join(',')+"}'":typeof v==='object'?"'"+JSON.stringify(v).replace(/'/g,"''")+"'":typeof v==='string'?"'"+v.replace(/'/g,"''")+"'":String(v);
export const filas=async(q,o)=>JSON.parse(await sql(`select coalesce(jsonb_agg(to_jsonb(x)),'[]') from (${q}) x`,o));
// PARTE=2/3: solo la segunda de tres partes, para repartirlas entre varias bases a la vez
const [parte,partes]=(process.env.PARTE||'1/1').split('/').map(Number);let numero=0;
export const caso=(()=>{const f=async(que,hacer)=>{if(numero++%partes!==parte-1)return;f.hechas++;try{await hacer();}catch(e){f.mal.push(que+' → '+String(e.message).split('\n').slice(0,2).join(' '));}};f.hechas=0;f.mal=[];
  f.fin=que=>{if(f.mal.length){console.error('MAL   '+que+' · '+f.mal.length+' de '+f.hechas+' casos\n'+f.mal.map(x=>'      '+x).join('\n'));process.exit(1);}console.log('bien  '+que+' · '+f.hechas+' casos');};return f})();

// Un puesto donde retener una llamada hasta que se diga
export function freno(){let abrir,llego;const paso=new Promise(r=>abrir=r),llegada=new Promise((r,no)=>{llego=r;setTimeout(no,5000,Error('no ha llegado al freno'))});llegada.catch(()=>{});return {llegada,abrir,async parar(){llego();await paso}};}

// ---- Proveedor de correo: reconoce la clave como el de verdad (misma clave y contenido: no repite; con otro contenido: 409) ----
export const correo={enviados:[],claves:new Map(),plan:[],malas:new Set(),
  limpiar(){this.enviados=[];this.claves.clear();this.plan=[];this.malas.clear();},
  a(quien){return this.enviados.filter(x=>x===quien).length},
  async recibir(clave,lista){
    const que=this.plan.shift();if(typeof que==='function')await que(lista,clave);
    if(typeof que==='number')return [que,''];
    const cuerpo=JSON.stringify(lista),antes=this.claves.get(clave);
    if(antes!==undefined)return antes===cuerpo?[200,'']:[409,'{"name":"invalid_idempotent_request"}'];
    if(lista.some(c=>this.malas.has(c.to[0])))return [422,''];
    this.claves.set(clave,cuerpo);lista.forEach(c=>this.enviados.push(c.to[0]));
    if(que==='respuesta perdida')throw new TypeError('red');
    return [200,'{}'];
  }};
globalThis.fetch=async(url,o)=>{const [status,texto]=await correo.recibir(o.headers['Idempotency-Key'],JSON.parse(o.body));return {ok:status<300,status,text:async()=>texto}};

// ---- Notificaciones: cada móvil con su cola. Apagado: del mismo tema solo se guarda la última que entra ----
export const push={moviles:new Map(),plan:[],limpiar(){this.moviles.clear();this.plan=[]},
  movil(id){if(!this.moviles.has(id))this.moviles.set(id,{encendido:true,cola:[],sw:trabajador()});return this.moviles.get(id)},
  async encender(id){const m=this.movil(id);m.encendido=true;for(const x of m.cola.splice(0))await m.sw.llega(x.datos);return m.sw.vistas.at(-1)?.titulo}};
async function enviarPush(s,carga,op){
  const que=push.plan.shift();if(typeof que==='function')await que(JSON.parse(carga));
  if(typeof que==='number')throw Object.assign(Error('push'),{statusCode:que});
  const m=push.movil(s.endpoint.split('/').at(-1)),datos=JSON.parse(carga);
  if(m.encendido)await m.sw.llega(datos);
  else{m.cola=m.cola.filter(x=>!op.topic||x.tema!==op.topic);m.cola.push({tema:op.topic,datos});}
  if(que==='respuesta perdida')throw Error('red');
  return {statusCode:201};
}
// sw.js de verdad, con la memoria del navegador imitada
export function trabajador({falla=false,codigo=readFileSync(RAIZ+'/sw.js','utf8'),filas:guardadas=new Map()}={}){
  let cola=Promise.resolve();const vistas=[],escuchas={},pedir=h=>{const p={};queueMicrotask(()=>{p.result=h();p.onsuccess?.({target:p})});return p};
  const indexedDB=falla==='no existe'?undefined:{open(){const p={};queueMicrotask(()=>{if(falla)return p.onerror?.();p.result={close(){},transaction(){
    const op={objectStore:()=>({get:k=>pedir(()=>structuredClone(guardadas.get(k))),put:v=>{guardadas.set(v.etiqueta,structuredClone(v))},openCursor:()=>pedir(()=>null)})};
    cola=cola.then(()=>new Promise(r=>setTimeout(()=>{op.oncomplete?.();r()},1)));return op}};p.onsuccess()});return p}};
  const self={addEventListener:(t,f)=>escuchas[t]=f,skipWaiting(){},clients:{claim(){}},location:{origin:'https://x.test'},registration:{showNotification:async(titulo,o)=>{vistas.push({titulo,...o})}}};
  vm.runInNewContext(codigo,{self,indexedDB,structuredClone,queueMicrotask,setTimeout,Date,URL});
  return {vistas,guardadas,llega:d=>{let e;escuchas.push({data:{json:()=>d,text:()=>''},waitUntil:p=>e=p});return e}};
}

// ---- Base de datos, como la usa la función ----
export const bd={fallos:[],frenos:{},limpiar(){this.fallos=[];this.frenos={};},fallan:new Set()};   // fallos: nombres que fallan una vez; fallan: correos que no se pueden consultar
const intentar=async(nombre,hacer)=>{
  if(bd.frenos[nombre]){const f=bd.frenos[nombre];delete bd.frenos[nombre];await f.parar();}
  const i=bd.fallos.indexOf(nombre);if(i>=0){bd.fallos.splice(i,1);return {data:null,error:{message:'sin conexión'}};}
  try{return {data:await hacer(),error:null}}catch(e){return {data:null,error:{message:e.message}}}};
const tabla=t=>{const c={que:'select',donde:[],cual:'*'};const q={
  select(x){c.cual=x;return q},delete(){c.que='delete';return q},eq(k,v){c.donde.push(`${k}=${lit(v)}`);return q},in(k,v){c.donde.push(`${k}=any(${lit(v)})`);return q},
  not(k){c.donde.push(`${k} is not null`);return q},order(){return q},limit(){return q},maybeSingle(){c.uno=true;return q},
  then(ok,no){return intentar(t,async()=>{const d=c.donde.join(' and ');if(c.que==='delete'){await sql(`delete from public.${t} where ${d}`);return null}
    const r=await filas(`select ${c.cual} from public.${t} where ${d}`);return c.uno?r[0]??null:r}).then(ok,no)}};return q};
const cliente={from:tabla,rpc:(n,a={})=>intentar(n,async()=>(await filas(`select * from public.${n}(${Object.entries(a).map(([k,v])=>k+'=>'+lit(v)).join(',')})`,{antes:'set role service_role;'}))
    .map(r=>n in r?r[n]:r)),   // si devuelve un solo valor, la API lo da suelto
  auth:{admin:{getUserById:async id=>{if(bd.fallan.has(id))return {data:null,error:{status:500}};const [u]=await filas(`select id,email from auth.users where id=${lit(id)}`);return u?{data:{user:u}}:{data:null,error:{status:404}}}}}};

registerHooks({resolve(e,c,sig){
  if(e.startsWith('npm:@supabase'))return {url:'data:text/javascript,export const createClient=()=>globalThis.__cliente',shortCircuit:true};
  if(e.startsWith('npm:web-push'))return {url:'data:text/javascript,export default {setVapidDetails(){},sendNotification:(...a)=>globalThis.__push(...a)}',shortCircuit:true};
  return sig(e,c)}});
globalThis.__cliente=cliente;globalThis.__push=enviarPush;
const silencio=console.error;
export async function cargarFuncion(){
  let atender;globalThis.Deno={env:{get:k=>({SUPABASE_URL:'https://x.test',VAPID_PUBLIC_KEY:'p',VAPID_PRIVATE_KEY:'k'}[k]||'x')},serve:f=>atender=f};
  // Las claves de los dispositivos de prueba son inventadas
  await import(pathToFileURL(RAIZ+'/supabase/functions/alertar-comunidad/index.ts').href+'?'+Math.random());
  return async cuerpo=>{console.error=()=>{};try{const r=await atender(new Request('https://x.test/',{method:'POST',body:JSON.stringify(cuerpo)}));return r.status+' '+await r.text()}finally{console.error=silencio}};
}
