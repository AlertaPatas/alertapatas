import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const leer = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const idioma = leer('js/idioma.js');
const trozo = idioma.slice(idioma.indexOf('const PERSONA ='), idioma.indexOf('  ponerBoton();\n  ponerIconoCuenta();'));
assert.ok(trozo.includes('function ponerIconoCuenta'));

// Devuelve qué queda en la cabecera: el icono, si sustituye a «Entrar» y si Ayuda enseña la vuelta
function abrir(ruta, sesion, { portada = false, salir = false } = {}) {
  const [pathname, busqueda = ''] = ruta.split('?');
  const r = { icono: null, sustituye: false, volver: { hidden: true } };
  let cierre;
  const caja = { querySelector: () => portada ? { replaceWith(e) { r.icono = e; r.sustituye = true; } } : null, append(e) { r.icono = e; } };
  vm.runInNewContext(trozo + ';ponerIconoCuenta()', {
    location: { pathname, search: busqueda && '?' + busqueda }, URLSearchParams, idioma: 'es',
    localStorage: sesion ? { 'sb-proyecto-auth-token': '{}' } : { 'alertapatas-tema': 'oscuro' },
    bd: { auth: { onAuthStateChange(f) { cierre = f; } } },
    document: { querySelector: () => caja, getElementById: () => r.volver,
      createElement: () => ({ dataset: {}, setAttribute(k, v) { this[k] = v; }, remove() { r.icono = null; } }) },
  });
  if (salir) cierre('SIGNED_OUT');
  return r;
}
for (const p of ['/', '/ayuda', '/ayuda.html', '/preguntas', '/privacidad', '/perdida', '/activar?c=X', '/invitacion', '/propietario', '/admin', '/p/ABC?desde=mapa']) {
  const { icono } = abrir(p, true);
  assert.equal(icono?.href, '/mi-cuenta.html', p + ' con sesión');
  assert.equal(icono['aria-label'], 'Mi cuenta');
  assert.equal(abrir(p, false).icono, null, p + ' sin sesión');
}
for (const p of ['/p/ABC', '/p/ABC?desde=enlace', '/t/ABC', '/c/ABC', '/mi-cuenta', '/entrar']) assert.equal(abrir(p, true).icono, null, p);
assert.equal(abrir('/', true, { portada: true }).sustituye, true);
assert.equal(abrir('/', false, { portada: true }).sustituye, false);
assert.equal(abrir('/ayuda', true).volver.hidden, false);
assert.equal(abrir('/ayuda', false).volver.hidden, true);
assert.equal(abrir('/perdida', true, { salir: true }).icono, null, 'desaparece al cerrar sesión');
console.log('Icono de Mi cuenta: con sesión en las páginas de la web, nunca al escanear un QR ni sin sesión.');
