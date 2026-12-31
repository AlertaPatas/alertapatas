/* QA local: genera los PDF vectoriales con datos inventados. */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const require=createRequire(import.meta.url);
const jspdf=require(path.join(root,'js/jspdf.umd.min.js')),qrcode=require(path.join(root,'js/qrcode.js'));
const salida=fs.mkdtempSync(path.join(os.tmpdir(),'ap-kit-qa-'));
const ctx=vm.createContext({window:{jspdf,qrcode},AP_CONFIG:{web:'https://alertapatas.es'},console});
vm.runInContext(fs.readFileSync(path.join(root,'js/pdfs.js'),'utf8'),ctx);
const svg=fs.readFileSync(path.join(root,'img/logo.svg'),'utf8');
const get=id=>svg.match(new RegExp('id="'+id+'"[^>]* d="([^"]+)"'))?.[1] || svg.match(new RegExp('d="([^"]+)"[^>]* id="'+id+'"'))?.[1];
ctx.logo={simbolo:get('logo-simbolo'),nombre:get('logo-nombre')};
vm.runInContext('trazosLogo=logo',ctx);
vm.runInContext(fs.readFileSync(path.join(root,"js/especies.js"),"utf8"),ctx);
ctx.nuevoPDF=()=>{
  const doc=new jspdf.jsPDF({unit:'mm',format:'a4'});
  // La letra va incrustada y en el archivo no se lee: se apunta aparte lo que se escribe
  const escribir=doc.text,textos=[];doc.text=function(t,...r){textos.push([t].flat().join(' '));return escribir.call(this,t,...r)};
  doc.save=n=>{fs.writeFileSync(path.join(salida,n),Buffer.from(doc.output('arraybuffer')));fs.writeFileSync(path.join(salida,n+'.txt'),textos.join('\n'))};return doc};
ctx.fetch=async url=>{
  const bytes=fs.readFileSync(path.join(root,url));
  return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
};
await ctx.pdfPlaca({nombre:'Nube prueba',codigo_placa:'PRUEBA01'});
await ctx.pdfPlaca({nombre:'Łucja 🐶',codigo_placa:'PRUEBA01'},'600 111 222');
for (const n of ['placa-nube-prueba.pdf','placa-ucja.pdf']) if(!fs.existsSync(path.join(salida,n))) throw Error('Falta '+n);
await ctx.pdfCartelPuerta([{especie:'perro'}],null,'A5');
let tamanoMalo=false;try{await ctx.pdfCartelPuerta([{especie:'perro'}],null,'A3')}catch{tamanoMalo=true}
if(!tamanoMalo) throw Error('Tamaño de cartel no comprobado');
for (const [forma,titulo,otra] of [['tarjeta','Tarjeta de Usuario','Llavero'],['llavero','Llavero de Usuario','Tarjeta']]) {
  await ctx.pdfTarjetaOLlavero(forma,'PRUEBA02','Usuario ficticio de prueba');
  const t=fs.readFileSync(path.join(salida,forma+'-alertapatas.pdf.txt'),'utf8');
  if(!t.includes(titulo)||t.includes(otra)) throw Error('Cada PDF lleva solo su pieza: '+forma);
}
await ctx.pdfCartelPuerta([{especie:'perro'},{especie:'perro'}],'https://alertapatas.es/c/PRUEBA03');
const cartel=path.join(salida,'cartel-emergencia-casa-alertapatas.pdf');
const copiarCartel=n=>{for(const f of ['','.txt']) fs.copyFileSync(cartel+f,path.join(salida,n+f))};
copiarCartel('cartel-dos-perros.pdf');
await ctx.pdfCartelPuerta([{especie:'gato'}],null);
copiarCartel('cartel-un-gato-sin-qr.pdf');
await ctx.pdfCartelPuerta(['perro','perro','gato'].map(especie=>({especie})),null);
copiarCartel('cartel-ejemplo-web.pdf');
await ctx.pdfCartelPuerta(['perro','perro','gato','petauro','tortuga-terrestre','conejo'].map(especie=>({especie})),'https://alertapatas.es/c/PRUEBA03');
copiarCartel('cartel-varias-especies.pdf');
// Regresión: composición por especie, plural, pictogramas y límite de la rejilla.
const carteles = [
  ['cartel-dos-especies.pdf',['perro','gato']],
  ['cartel-tres-especies.pdf',['perro','perro','gato','canario','canario']],
  ['cartel-seis-especies.pdf',['perro','gato','conejo','hamster','serpiente','pez']],
  ['cartel-mas-de-seis-especies.pdf',['perro','gato','conejo','hamster','serpiente','pez','caballo','periquito']],
];
for (const [nombre,especies] of carteles) {
  await ctx.pdfCartelPuerta(especies.map(especie=>({especie})), 'https://alertapatas.es/c/PRUEBA03');
  copiarCartel(nombre);
}
const leerCartel=n=>fs.readFileSync(path.join(salida,n+'.txt'),'utf8');
for (const [archivo,frases] of [
  ['cartel-dos-perros.pdf',['AVISA A LOS BOMBEROS','EN ESTA CASA VIVEN','PERROS\n2','Escanea el QR']],
  ['cartel-un-gato-sin-qr.pdf',['AVISA A LOS BOMBEROS','EN ESTA CASA VIVE\n','GATO\n1','112']],
  ['cartel-tres-especies.pdf',['PERROS\n2','GATO\n1','CANARIOS\n2']],
  // Los nombres largos, en dos líneas y enteros
  ['cartel-varias-especies.pdf',['PETAURO\nDEL AZÚCAR\n1','TORTUGA\nDE TIERRA\n1']],
  ['cartel-seis-especies.pdf',['PERRO','GATO','CONEJO','HÁMSTER','SERPIENTE','PEZ']],
  ['cartel-mas-de-seis-especies.pdf',['OTRAS\n3']],
]) {
  const contenido=leerCartel(archivo);
  for (const frase of frases) if(!contenido.includes(frase)) throw Error(archivo+': falta '+frase);
  if(/PRUEBA V2|NO USAR EN EMERGENCIAS/.test(contenido)) throw Error('Texto de pruebas en '+archivo);
  if(contenido.includes('salir por patas')||contenido.includes('QUE NECESITA')) throw Error('Texto antiguo en '+archivo);
}
const pictogramas=vm.runInContext('Object.keys(PICTOGRAMAS_CARTEL)',ctx);
for (const [esp,icono] of Object.entries({perro:'perro',gato:'gato',conejo:'conejo',hamster:'hamster',raton:'roedor',canario:'ave','tortuga-acuatica':'tortuga',gecko:'reptil',serpiente:'serpiente',pez:'pez',caballo:'caballo',ajolote:'otros'})) {
  if(ctx.pictogramaDeEspecie(esp)!==icono || !pictogramas.includes(icono)) throw Error('Pictograma incorrecto: '+esp);
}
const todos=vm.runInContext('Object.values(ESPECIES).flat().map(e=>e[0])',ctx);
for (const esp of todos) if(!pictogramas.includes(ctx.pictogramaDeEspecie(esp))) throw Error('Especie sin pictograma: '+esp);
let vacio=false;try{await ctx.pdfCartelPuerta([],null)}catch{vacio=true}
if(!vacio)throw Error('El cartel no debe permitir cero mascotas');

console.log(salida);
ctx.nombreDeEspecie=()=> 'Gato';
const base={nombre:'Луна 🐾',especie:'gato',codigo_compartir:'PRUEBA03',perdida_desde:'2026-12-01',mensaje_perdida:'Necesita medicación cada 12 horas',visibilidad:{}};
await ctx.pdfCartelBusqueda({mascota:base,telefono:null,foto:null,lugar:'Parque del Retiro'});
if(!fs.existsSync(path.join(salida,'cartel-busqueda--.pdf'))) throw Error('Cartel Unicode ausente');
let rechazado=false;
try { await ctx.pdfCartelBusqueda({mascota:{...base,mensaje_perdida:'Necesita medicación. '.repeat(60)},telefono:null,foto:null}); } catch(e) { rechazado=e.message==='CARTEL_TEXTO_LARGO'; }
if(!rechazado) throw Error('No detectó texto desbordado');
