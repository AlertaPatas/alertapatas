import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const s=readFileSync(new URL('../../js/perdida.js',import.meta.url),'utf8');
const ctx=vm.createContext({});
vm.runInContext(s.slice(s.indexOf('const FINALES_EMAIL'),s.indexOf('let emailAceptado')),ctx);
for(const [mal,bien] of [['a@gmial.com','a@gmail.com'],['a@gmail.con','a@gmail.com'],['a@gmai.com','a@gmail.com'],['a@hotmial.es','a@hotmail.es'],['a@iclod.com','a@icloud.com'],['a@miempresa.con','a@miempresa.com']])
  assert.equal(ctx.emailCorregido(mal),bien,mal);
for(const bueno of ['a@gmail.com','a@mail.com','a@gmx.es','a@alertapatas.es','a@miempresa.com','a@uam.es','a@me.com','a@live.es','a@telefonica.net'])
  assert.equal(ctx.emailCorregido(bueno),null,bueno);
// Quien ya tiene cuenta vuelve al formulario y no pierde lo escrito
assert.match(s,/if \(emailRegistrado\) guardarBorrador\(\);/);
assert.match(s,/entrar\.html\?volver=perdida\.html/);
assert.match(s,/function mostrarHecho[^\n]*\n\s*olvidarBorrador\(\);/);
// Los errores del cartel salen junto al cartel, no en el formulario escondido
assert.match(s,/mostrarAviso\(el\("cartel-aviso"\)/);
// La foto que se envía es la que había al pulsar, aunque la cambie mientras sube; al repetir no se sube otra vez
const subidas=[];let soltar;const F=vm.createContext({foto:{archivo:'A'},crypto:{randomUUID:()=>'x'},bd:{storage:{from:()=>({upload:(r,a)=>{subidas.push(a);return new Promise(ok=>{soltar=()=>ok({})})}})}}});
vm.runInContext('const fotoActual = () => foto;'+s.slice(s.indexOf('async function subirFoto'),s.indexOf('// Con su cuenta abierta: la mascota nueva')),F);
const primera=F.foto,envio=F.subirFoto('u','m');F.foto={archivo:'B'};soltar();assert.equal((await envio)[0].ruta,'u/m/x.jpg');assert.equal(primera.ruta,'u/m/x.jpg');assert.equal(F.foto.ruta,undefined);
F.foto=primera;await F.subirFoto('u','m');assert.deepEqual(subidas,['A']);
// Confirmó su email entre dos intentos: se sigue con la misma solicitud, sin recargar ni perder lo escrito
assert.match(s,/if \(!usuario\.is_anonymous\) \{[^}]*return empezarEnMiCuenta\(p, avisarComunidad, telefono\);/);
console.log('Pedir ayuda sin cuenta: email mal escrito, borrador al entrar y errores a la vista.');
