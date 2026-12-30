import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
const raiz=new URL('../../',import.meta.url);
const leer=p=>readFileSync(new URL(p,raiz),'utf8');
const version=leer('sw.js').match(/const VERSION = "([^"]+)"/)?.[1];
assert.ok(version);
// La web real usa la base real; cualquier otra dirección, la de ensayo y con franja.
import vm from 'node:vm';
const configuracion=hostname=>vm.runInNewContext(leer('js/config.js')+';AP_CONFIG',{location:{hostname,origin:'https://'+hostname},document:{addEventListener(){}}});
for(const sitio of ['alertapatas.es','www.alertapatas.es']){
  const c=configuracion(sitio);
  assert.match(c.url,/upioadobazfwtvhiyegp/);assert.equal(c.web,'https://alertapatas.es');assert.equal(c.copia,false);assert.ok(c.vapid);
}
for(const sitio of ['v2.alertapatas.es','redesign-v2.alertapatas.pages.dev','abc123.alertapatas.pages.dev','alertapatas.es.ejemplo.com']){
  const c=configuracion(sitio);
  assert.doesNotMatch(c.url,/upioadobazfwtvhiyegp/);assert.equal(c.copia,true);
}
assert.doesNotMatch(leer('_headers'),/^\/\*\n\s+X-Robots-Tag: noindex/m);
assert.doesNotMatch(leer('robots.txt'),/^Disallow: \/$/m);
const propios=new Set(['admin.js','alerta.js','activar.js','app.js','asistente.js','avisos.js','buscar-direccion.js','carta.js','casas.js','comunidad.js','conexion.js','config.js','confianza.js','encargos.js','estoy-bien.js','idioma.js','mi-cuenta.js','movil.js','pdf-plan.js','pdfs.js','perdida.js','placa.js','plan.js','probar-plan.js','propietarios.js','publica.js','resumen-entregas.js','tarjeta.js','visor-fotos.js','vista-cartel.js']);
for(const archivo of readdirSync(raiz).filter(x=>x.endsWith('.html'))){
  const html=leer(archivo);
  for(const [,ruta] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
    const [path,query]=ruta.split('?');
    if(!['estilos.css','/estilos.css'].includes(path)&&!(/^\/?js\//.test(path)&&propios.has(path.split('/').at(-1))))continue;
    assert.equal(query,'v='+version,archivo+': '+ruta);
  }
  assert.doesNotMatch(html,/modoPruebas|Simulacro V2|\bV2\b|entorno de pruebas/i);
}
console.log('Publicación: versión coherente, base de datos según la dirección y sin textos de pruebas.');
