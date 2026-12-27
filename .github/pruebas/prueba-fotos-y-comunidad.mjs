// Enlaces de fotos cortos y renovables, y mensajes de la Comunidad sin enlaces a las fotos guardadas.
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync,readdirSync} from "node:fs";
import {prepararCorreo,prepararNotificacion} from "../../supabase/functions/alertar-comunidad/correo.ts";
const leer=n=>readFileSync(new URL("../../"+n,import.meta.url),"utf8");
const s=leer("js/conexion.js");
class HTMLImageElement{constructor(src){this.src=src;this.dataset={};this.errores=0}dispatchEvent(){this.errores++}}
let alFallar,firmas=[],permitidas=["a/b/uno.jpg"];
const ctx=vm.createContext({HTMLImageElement,URL,Event:class{},document:{addEventListener:(t,f,c)=>{assert.equal(c,true);alFallar=f}},
  bd:{storage:{from:()=>({createSignedUrls:async(rutas,segundos)=>{firmas.push(segundos);
    return {data:rutas.map(r=>permitidas.includes(r)?{path:r,signedUrl:"https://x.test/object/sign/fotos-mascotas/"+r+"?token="+firmas.length}:{path:r,error:"no"})}}})}}});
vm.runInContext(s.slice(s.indexOf("const FOTO_VALE_SEGUNDOS"),s.indexOf("// Nombre (y teléfono")),ctx);
assert.deepEqual(Object.keys(await ctx.enlacesDeFotos(["a/b/uno.jpg","a/b/ajena.jpg"])),["a/b/uno.jpg"]);
assert.deepEqual([...firmas],[300]);
let parado=0;const fallar=img=>alFallar({target:img,stopImmediatePropagation(){parado++}});
const foto=new HTMLImageElement("https://x.test/object/sign/fotos-mascotas/a/b/uno.jpg?token=viejo");
await fallar(foto);assert.match(foto.src,/token=2$/);assert.equal(parado,1);
await fallar(foto);assert.equal(parado,1,"si la nueva también falla, no se insiste");assert.equal(firmas.length,2);
const ajena=new HTMLImageElement("https://x.test/object/sign/fotos-mascotas/a/b/ajena.jpg?token=viejo");
await fallar(ajena);assert.equal(ajena.errores,1,"sin permiso ya no se renueva");assert.match(ajena.src,/viejo$/);
await fallar(new HTMLImageElement("https://x.test/img/logo.png"));assert.equal(firmas.length,3);
// Ningún otro sitio firma fotos por más tiempo
for(const f of readdirSync(new URL("../../js",import.meta.url)).filter(f=>f.endsWith(".js")&&f!=="supabase.js"))
  for(const [,t] of leer("js/"+f).matchAll(/(?:expiresIn: |createSignedUrls?\([^)]*, )(\w+)/g)) assert.ok(t==="FOTO_VALE_SEGUNDOS"||t==="300",f+": "+t);
assert.doesNotMatch(leer("supabase/functions/alertar-comunidad/index.ts"),/createSignedUrl/);
const mascota={nombre:"Luna",especie:"perro",codigo_placa:"ABCD2345"};
const m=prepararCorreo({tipo:"busqueda",mascota,distanciaKm:2});
assert.match(m.html,/\/p\/ABCD2345\?desde=alerta/);assert.doesNotMatch(m.html+JSON.stringify(prepararNotificacion({tipo:"busqueda",mascota,distanciaKm:2})),/fotos-mascotas|storage/);
assert.doesNotMatch(prepararCorreo({tipo:"en_casa",mascota,distanciaKm:null}).html,/ABCD2345/);
console.log("Fotos: 5 minutos, renovación solo con permiso y Comunidad sin enlaces directos a las fotos.");
