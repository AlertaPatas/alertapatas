import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const raiz=new URL('../../',import.meta.url);
const leer=p=>readFileSync(new URL(p,raiz),'utf8');
const version=leer('sw.js').match(/const VERSION = "([^"]+)"/)?.[1];
assert.ok(version);
assert.ok(leer('js/config.js').includes('V'+version+' · Entorno de pruebas.'));
const propios=new Set(['admin.js','alerta.js','activar.js','app.js','asistente.js','avisos.js','comunidad.js','conexion.js','config.js','confianza.js','estoy-bien.js','idioma.js','mi-cuenta.js','movil.js','pdf-plan.js','pdfs.js','perdida.js','placa.js','plan.js','probar-plan.js','propietarios.js','publica.js','resumen-entregas.js','tarjeta.js','vista-cartel.js']);
for(const archivo of readdirSync(raiz).filter(x=>x.endsWith('.html'))){
  const html=leer(archivo);
  for(const [,ruta] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
    const [path,query]=ruta.split('?');
    if(!['estilos.css','/estilos.css'].includes(path)&&!(/^\/?js\//.test(path)&&propios.has(path.split('/').at(-1))))continue;
    assert.equal(query,'v='+version,archivo+': '+ruta);
  }
  assert.doesNotMatch(html,/\?v=2\.3/);
}
console.log('Publicación: versión coherente de recursos propios y aviso de pruebas.');
