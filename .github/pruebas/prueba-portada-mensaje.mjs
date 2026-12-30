// La portada: qué promete, que Google lea lo mismo que se ve y que la lista del kit está a la vista
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
const raiz=new URL('../../',import.meta.url), lee=f=>readFileSync(new URL(f,raiz),'utf8');
const plano=t=>t.replace(/<[^>]+>/g,'').replace(/&nbsp;|\s/g,' ').replace(/ +/g,' ').trim();
const portada=lee('index.html');
assert.equal(plano(portada.match(/<h1>(.*?)<\/h1>/s)[1].replace('<br>',' ')),'Si te pasa algo, tu mascota no se queda sola');
assert.ok(portada.includes('Crear plan de emergencia')&&portada.includes('perdida.html'));
// Las preguntas para buscadores son las mismas, palabra por palabra
const datos=JSON.parse(portada.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
const seo=datos['@graph'].find(x=>x['@type']==='FAQPage').mainEntity.map(q=>[q.name,q.acceptedAnswer.text]);
const vistas=[...portada.matchAll(/<details class="pregunta">\s*<summary>(.*?)<\/summary>\s*<p>(.*?)<\/p>/gs)].map(x=>[plano(x[1]),plano(x[2])]);
assert.deepEqual(seo,vistas);
// Ninguna promesa sin decidir o sin demostrar en lo que ve la gente
for(const f of readdirSync(raiz).filter(f=>/\.html$/.test(f)&&f!=='admin.html')){
  const texto=plano(lee(f).replace(/<!--.*?-->/gs,'').replace(/<script.*?<\/script>/gs,''));
  // Los días de la prueba no se prometen. El plazo de las cuentas sin confirmar sí se dice (prueba-cuenta-provisional.mjs)
  const sinPlazo=texto.replace(/tras 90 días sin usarla|pasa 90 días sin usarse/g,'');
  for(const no of [/suscripci[oó]n con más/i,/\b(60|90) días/,/preventa/i,/muy pronto/i,/en 5 minutos/i,/cualquier móvil\. Y ninguno/i,/\d+(,\d+)? ?€(?<!\b0 €)/]) assert.doesNotMatch(sinPlazo,no,f+' '+no);
}
assert.doesNotMatch(lee('js/idioma.js')+lee('js/invitar.js'),/gratis de suscripción|habrá una suscripción/);
// La lista del kit: un solo formulario, visible, el de siempre
assert.equal(portada.match(/id="form-lista-espera"/g).length,1);
const zona=portada.slice(portada.indexOf('id="lista-espera"')); const antes=portada.slice(0,portada.indexOf('id="lista-espera"'));
assert.equal((antes.match(/<details/g)||[]).length,(antes.match(/<\/details>/g)||[]).length,'no puede ir dentro de un desplegable');
for(const algo of ['bot-field','name="email"','acepta-privacidad','Avísame cuando salga el kit','El kit AlertaPatas, listo para usar','En desarrollo']) assert.ok(zona.includes(algo),algo);
assert.ok(!zona.includes('name="nombre"'),'la lista solo pide el email');
assert.ok(portada.indexOf('id="precio"')<portada.indexOf('id="lista-espera"'));
// Envío: correcto, repetido, robot, rechazo y sin conexión
async function enviar(estado,robot=''){
  let accion,destino=null,peticiones=[];const caja={hidden:true},boton={disabled:false};
  const form={'bot-field':{value:robot},email:{value:' ana@prueba.test '},servicio:{value:'todos'},'acepta-privacidad':{checked:true},
    querySelector:()=>boton,addEventListener:(_,f)=>accion=f};
  const ctx=vm.createContext({AP_CONFIG:{url:'http://prueba',clave:'x'},cambiosGuardados(){},document:{getElementById:i=>i==='form-lista-espera'?form:caja},
    location:{set href(v){destino=v}},fetch:async(u,o)=>{peticiones.push([u,JSON.parse(o.body)]);if(!estado)throw Error();return {ok:estado===201,status:estado}}});
  vm.runInContext(lee('js/lista-espera.js'),ctx);await accion({preventDefault(){}});return {destino,peticiones,caja,boton};
}
let r=await enviar(201);assert.equal(r.destino,'/gracias.html');assert.deepEqual(r.peticiones[0],['http://prueba/rest/v1/lista_espera',{nombre:'(sin nombre)',email:'ana@prueba.test',servicio:'todos',acepta_privacidad:true}]);
assert.equal((await enviar(409)).destino,'/gracias.html');
r=await enviar(201,'soy un robot');assert.equal(r.peticiones.length,0);
for(const mal of [400,0]){r=await enviar(mal);assert.equal(r.destino,null);assert.equal(r.caja.hidden,false);assert.equal(r.boton.disabled,false)}
console.log('Portada: mensaje, preguntas para buscadores y lista del kit, correctos.');
