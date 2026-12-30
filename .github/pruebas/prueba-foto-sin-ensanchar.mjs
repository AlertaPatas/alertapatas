import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// El selector de foto oculto no puede ocupar todo el ancho (.formulario input): ensancharía la página en el móvil
const css=readFileSync(new URL('../../estilos.css',import.meta.url),'utf8');
assert.match(css,/\.boton input\.solo-lectores \{ width: 1px !important;/);
console.log('Selector de foto oculto: no ensancha la página.');
