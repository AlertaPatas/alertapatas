// Mi cuenta por líneas: nada se queda sin su control al agrupar la ficha, los ajustes y las alertas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src=n=>readFileSync(new URL('../../'+n,import.meta.url),'utf8');
const html=src('mi-cuenta.html'), cuenta=src('js/mi-cuenta.js'), avisos=src('js/avisos.js');
const entre=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));

// Cada dato con visibilidad propia tiene un solo botón, dentro de la ficha, y su valor de siempre
const defecto=cuenta.slice(cuenta.indexOf('const VISIBILIDAD_POR_DEFECTO'),cuenta.indexOf('};',cuenta.indexOf('const VISIBILIDAD_POR_DEFECTO')));
const campos=[...defecto.matchAll(/(\w+): "(todos|busqueda|confianza)"/g)].map(m=>m[1]);
const ficha=entre('<form id="form-mascota"','</form>');
assert.equal(campos.length,11);
for(const c of campos){
  assert.equal(html.split('data-campo="'+c+'"').length-1,1,c);
  assert.ok(ficha.includes('data-fila="'+c+'"')&&ficha.includes('name="'+c+'"'),c);
  assert.equal([...ficha.matchAll(/data-ve="([^"]+)"/g)].filter(m=>m[1].split(' ').includes(c)).length,1,c+' sale en una sola frase');
}
assert.ok(["todos","busqueda","confianza"].every(v=>cuenta.includes('{ valor: "'+v+'"')));

// Los pasos del iPhone, en un solo sitio, y los enlaces llevan a ajustes que existen
assert.equal(html.split('<span>En Safari, pulsa Compartir</span>').length-1,1);
const destinos=[...html.matchAll(/data-ajuste="([^"]+)"/g)].map(m=>m[1]);
assert.equal(destinos.length,2);
for(const d of destinos) assert.ok(html.includes('<details class="ficha-seccion ajuste" id="'+d+'"'),d);
assert.equal(entre('id="apartado-ajustes"','id="asistente"').split('<details class="ficha-seccion ajuste"').length-1,5);

// El aviso del cartel de casa lleva al 112
assert.match(avisos,/tel:112/);
console.log('Mi cuenta por líneas: visibilidad de 11 datos, pasos del iPhone, ajustes y 112 correctos.');
