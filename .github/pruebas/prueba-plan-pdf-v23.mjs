import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm'; import path from 'node:path'; import os from 'node:os';
import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../',import.meta.url));
const require=createRequire(import.meta.url), jspdf=require(path.join(root,'js/jspdf.umd.min.js')),qrcode=require(path.join(root,'js/qrcode.js'));
const salida=fs.mkdtempSync(path.join(os.tmpdir(),'ap-plan-qa-'));
const ctx=vm.createContext({window:{jspdf,qrcode},AP_CONFIG:{web:'https://redesign-v2.alertapatas.pages.dev',modoPruebas:true},console});
vm.runInContext(fs.readFileSync(path.join(root,'js/pdfs.js'),'utf8'),ctx);
vm.runInContext(fs.readFileSync(path.join(root,'js/pdf-plan.js'),'utf8'),ctx);
const svg=fs.readFileSync(path.join(root,'img/logo.svg'),'utf8');
const get=id=>svg.match(new RegExp('id="'+id+'"[^>]* d="([^"]+)"'))?.[1] || svg.match(new RegExp('d="([^"]+)"[^>]* id="'+id+'"'))?.[1];
ctx.logo={simbolo:get('logo-simbolo'),nombre:get('logo-nombre')};vm.runInContext('trazosLogo=logo',ctx);
ctx.nuevoPDF=()=>{const doc=new jspdf.jsPDF({unit:'mm',format:'a4'});doc.save=n=>fs.writeFileSync(path.join(salida,n),Buffer.from(doc.output('arraybuffer')));return doc};
vm.runInContext(fs.readFileSync(path.join(root,'js/especies.js'),'utf8'),ctx);
ctx.fetch=async url=>{const b=fs.readFileSync(path.join(root,url));return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}};
ctx.nombreDeEspecie=()=> 'Perro';ctx.fotoDePerfil=()=>null;
const larga={id:'a',nombre:'Nube prueba',especie:'perro',fotos:[],dieta:'Pienso y agua',medicacion:'Dato ficticio de prueba. '.repeat(50),cuidados:'Texto de ensayo muy largo. '.repeat(180)+' FIN_DE_CUIDADOS',campos_extra:[{nombre:'Etiqueta personalizada de ejemplo '.repeat(3),valor:'Valor ficticio'}]};
const corta=(id,nombre)=>({id,nombre,especie:'perro',fotos:[],dieta:'Pienso',medicacion:'Una pastilla',veterinario_nombre:'Clínica',veterinario_telefono:'910000000'});
const comun={nombre:'Usuario de prueba',telefono:'600 111 222',codigoTarjeta:'TESTABC1',enlacesFotos:{}};
const paginas=n=>(fs.readFileSync(path.join(salida,n),'latin1').match(/\/Type \/Page\b(?!s)/g)||[]).length;
// Varias mascotas con pocos datos caben en una sola página
await ctx.pdfHojaDeCuidados({...comun,mascotas:[corta('b','Toby'),corta('c','Luna')],reserva:{nombre:'Contacto de prueba',telefono:'600000000',email:'qa@example.com'}});
assert.equal(paginas('hoja-de-cuidados.pdf'),1);
// Un texto muy largo sigue en otras páginas, y funciona sin contacto de reserva ni tarjeta
await ctx.pdfHojaDeCuidados({...comun,codigoTarjeta:null,mascotas:[larga],reserva:null});
assert.ok(paginas('hoja-de-cuidados-nube-prueba.pdf')>1);
// La de quien ha aceptado cuidar, desde la alerta: si al final ya no está a su cargo, no se guarda
const deContacto=sigue=>ctx.pdfHojaDeCuidados({mascotas:[{...corta('d','Coco'),sinDatos:'x'}],nombre:'Ana',telefono:'600111222',cuida:'Marta',sigue});
await assert.rejects(deContacto(async()=>false));assert.equal(fs.existsSync(path.join(salida,'hoja-de-cuidados-coco.pdf')),false);
await deContacto(async()=>true);assert.equal(paginas('hoja-de-cuidados-coco.pdf'),1);
// La autorización cabe siempre en una página, con todos los datos muy largos o sin ninguno
await ctx.pdfAutorizacion({mascota:{...larga,nombre:'Maximiliano de los Montes Altos y del Río Grande Tercero',microchip:'941000012345678',veterinario_nombre:'Clínica veterinaria de nombre larguísimo del centro'},nombre:'Nombre y apellidos muy largos que no caben en la caja',telefono:'600111222',contacto:{nombre:'Otra persona con nombre muy largo de verdad',telefono:'600222333'}});
await ctx.pdfAutorizacion({mascota:{nombre:'Sol',especie:'gato'},nombre:'',telefono:'',contacto:null});
for(const n of fs.readdirSync(salida).filter(n=>n.startsWith('borrador-')))assert.equal(paginas(n),1,n);
assert.equal(fs.readdirSync(salida).filter(n=>n.startsWith('borrador-')).length,2);
// La carta: con el PDF hecho se pregunta por última vez si sigue autorizada, y se espera la respuesta
const carta=sigue=>ctx.pdfCarta({mascota:{nombre:'Milo',especie:'gato',fotos:[]},texto:'Hola',fecha:'2026-12-01',firma:'Ana',sigue});
const hay=()=>fs.existsSync(path.join(salida,'carta-milo.pdf'));
await assert.rejects(carta(async()=>undefined));assert.equal(hay(),false,'retirada: no se guarda');
await carta(async()=>({texto:'Hola'}));assert.equal(hay(),true);
console.log(salida);
