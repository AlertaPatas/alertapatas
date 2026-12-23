import assert from 'node:assert/strict';
import {prepararNotificacion} from '../../supabase/functions/procesar-avisos/notificacion.ts';
import {prepararCorreo} from '../../supabase/functions/procesar-avisos/correo.ts';
const aviso={id:'qa',tipo:'traspaso_mascota',mensaje:null,lugar:null,telefono:null,latitud:null,longitud:null,creado_en:'2026-12-22T01:00:00Z'};
for(const paraPropietario of [true,false]){
 const datos={aviso,mascota:'Lua <prueba>',propietario:'Ana',paraPropietario};
 const push=prepararNotificacion(datos),correo=prepararCorreo(datos);
 assert.match(push.titulo,/titularidad/);
 assert.match(correo.asunto,/titularidad/);
 assert.match(correo.texto,/contactos de confianza/);
 assert.ok(correo.html.includes('Lua &lt;prueba&gt;'));
 assert.ok(!correo.html.includes('Lua <prueba>'));
 assert.doesNotMatch(correo.asunto,/encontrado|urgente/);
}
console.log('Traspaso: correo y notificación distinguen el cambio de titularidad de una emergencia.');
