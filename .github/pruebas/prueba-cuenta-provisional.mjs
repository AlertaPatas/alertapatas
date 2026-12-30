import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Los plazos de las cuentas provisionales son los mismos en la base de datos, en la web, en inglés y en Privacidad
const leer=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const plano=s=>s.replace(/\s+/g,' ');
const sql=leer('supabase/92-borrar-cuentas-provisionales.sql'),cuenta=leer('js/mi-cuenta.js'),idioma=leer('js/idioma.js');
const [,vacia,meses,conMascota]=sql.match(/when x\.vacia then interval '(\d+) days' when x\.buscando then interval '(\d+) months' else interval '(\d+) days'/);
const larga=`Si no lo confirmas, eliminaremos tu cuenta tras ${conMascota} días sin usarla, o tras ${meses} meses si la búsqueda sigue activa.`;
const corta=`Si no lo confirmas, eliminaremos tu cuenta tras ${vacia} días sin usarla.`;
assert.ok(cuenta.includes(`"${larga}"`)&&cuenta.includes(`"${corta}"`));
assert.ok(plano(leer('perdida.html')).includes(larga));
assert.ok(idioma.includes(`"${larga}": "`)&&idioma.includes(`"${corta}": "`));
assert.match(plano(leer('privacidad.html')),new RegExp(`pasa ${conMascota} días sin usarse, o ${vacia} días si está vacía\\. Si la búsqueda sigue activa, esperamos ${meses} meses`));
// Elige el texto según haya mascota o no
const fuente=cuenta.match(/function pintarPlazoProvisional\(\) \{[\s\S]*?\n\}/)[0];
for(const [mascotas,texto] of [[[{}],larga],[[],corta]]){
  const p={};new Function('document','mascotas',fuente+';pintarPlazoProvisional()')({getElementById:()=>p},mascotas);
  assert.equal(p.textContent,texto);
}
console.log('Cuenta provisional: mismos plazos en la base de datos, la web, el inglés y Privacidad.');
