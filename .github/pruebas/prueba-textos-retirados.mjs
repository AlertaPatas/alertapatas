// Que no vuelvan a colarse promesas o nombres que ya no usamos, ni enlaces a imágenes que no existen.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const raiz=new URL('../../',import.meta.url);
const leer=p=>readFileSync(new URL(p,raiz),'utf8');
const retirado=/listo en \d+ minutos|en un minuto|muy pronto|modo búsqueda|modo perdida|personas? de confianza|placa para puerta|medalla|colección alertapatas|suscripción|lista de espera|contacta(?:r)? con soporte|plan de protección|pase lo que pase/i;
const sinComentarios=t=>t.replace(/<!--[\s\S]*?-->/g,'').replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*(?:\/\/|\*).*$/gm,'').replace(/\s\/\/ .*$/gm,'');
const paginas=readdirSync(raiz).filter(x=>x.endsWith('.html'));
const guiones=readdirSync(new URL('js/',raiz)).filter(x=>x.endsWith('.js')&&!/\.min\.js$|^(?:qrcode|supabase)\.js$/.test(x)).map(x=>'js/'+x);
const servidor=readdirSync(new URL('supabase/functions/',raiz)).flatMap(d=>readdirSync(new URL('supabase/functions/'+d+'/',raiz)).filter(x=>x.endsWith('.ts')).map(x=>'supabase/functions/'+d+'/'+x));
const correos=readdirSync(new URL('supabase/emails/',raiz)).map(x=>'supabase/emails/'+x);
for(const archivo of [...paginas,...guiones,...servidor,...correos,'manifest.webmanifest']){
  sinComentarios(leer(archivo)).split('\n').forEach((linea,n)=>assert.doesNotMatch(linea,retirado,archivo+':'+(n+1)));
}
for(const archivo of paginas){
  for(const [,ruta] of leer(archivo).matchAll(/https:\/\/alertapatas\.es\/((?:img|iconos)\/[^"?]+)/g))
    assert.ok(existsSync(new URL(ruta,raiz)),archivo+' enlaza una imagen que no existe: '+ruta);
}
console.log('Textos: sin promesas ni nombres retirados, y las imágenes al compartir existen.');
