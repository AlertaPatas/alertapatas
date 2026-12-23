// Dos archivos de la misma página no pueden declarar el mismo nombre: el segundo dejaría de funcionar entero.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const raiz=new URL('../../',import.meta.url);
const leer=p=>readFileSync(new URL(p,raiz),'utf8');
for(const pagina of readdirSync(raiz).filter(x=>x.endsWith('.html'))){
  const vistos=new Map();
  for(const [,ruta] of leer(pagina).matchAll(/<script src="\/?(js\/[^"?]+)/g)){
    if(/\.min\.js$|supabase\.js$|qrcode\.js$|leaflet/.test(ruta)) continue;
    for(const [,nombre] of leer(ruta).matchAll(/^(?:async )?(?:function|const|let|class) +([\w$]+)/gm)){
      assert.ok(!vistos.has(nombre)||vistos.get(nombre)===ruta,`${pagina}: «${nombre}» está en ${vistos.get(nombre)} y en ${ruta}`);
      vistos.set(nombre,ruta);
    }
  }
}
console.log('Ningún nombre repetido entre los archivos de una misma página.');
