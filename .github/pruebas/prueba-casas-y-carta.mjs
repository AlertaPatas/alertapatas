// Un cartel por casa: activar un cartel físico, y el nombre de la casa en la alerta (SQL 81). La carta en la alerta (SQL 82).
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const esperar=()=>new Promise(r=>setTimeout(r));
const crear=()=>({hidden:false,disabled:false,textContent:'',value:'',checked:false,children:[],events:{},focus(){},after(){},querySelector:()=>crear(),setAttribute(){},scrollIntoView(){},classList:{toggle(){},add(){}},
  append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},addEventListener(k,f){this.events[k]=f}});
const documento=()=>{const n=new Map(),get=id=>{if(!n.has(id))n.set(id,crear());return n.get(id)};return {get,doc:{getElementById:get,createElement:crear,querySelector:crear,querySelectorAll:()=>[],createTextNode:t=>t}}};

async function activar({perfil={},casas=[],carteles=[],falla={},vinculo=null}={}){
  const {get,doc}=documento(),llamadas=[],form=get('form-activar');
  const campos=id=>get(id).children.map(l=>l.children[0]);
  Object.assign(form,{clave:get('clave-activacion'),casa:{value:''},primera:{value:''}});
  form.querySelector=s=>s.includes('destino')?campos('lista-casas-cartel').find(x=>x.checked):undefined;
  form.querySelectorAll=()=>campos('lista-mascotas-casa').filter(x=>x.checked);
  get('elegir-casa-cartel').hidden=true;
  const tablas={propietarios:{cartel_nombre:null,cartel_mascotas:null,...perfil},casas_v2:casas,codigos_fisicos:carteles,mascota_propietarios:[],mascotas:[{id:'a',nombre:'Lua',especie:'gato'}]};
  const consulta=t=>{let uno;const q={then:(ok,no)=>Promise.resolve({data:uno?vinculo:tablas[t]}).then(ok,no)};for(const k of ['select','eq','is','not','or','order','single','maybeSingle'])q[k]=()=>{if(k==='maybeSingle'&&t==='codigos_fisicos')uno=1;return q};return q};
  const c=vm.createContext({celebrar(){},document:doc,URLSearchParams,crypto:{randomUUID:()=>'nueva-id'},location:{search:'?c=CARTEL01'},emojiDeEspecie:()=>'🐾',cambiosGuardados(){},traducirError:e=>e.message,
    mostrarAviso:(a,m)=>{a.textContent=m;a.hidden=false},
    bd:{from:consulta,auth:{getSession:async()=>({data:{session:{user:{id:'u'}}}})},rpc:async(r,p)=>{
      if(r==='estado_codigo')return {data:{tipo:'cartel',activado:false}};if(r==='pendientes_caja_v2')return {data:{}};
      if(r==='clave_de_kit_nuevo_v2')return {data:false};   // solo lee: pregunta aparte (SQL 97)
      llamadas.push([r,JSON.parse(JSON.stringify(p))]);if(falla[r])return {error:{message:falla[r],code:falla[r]==='red'?'':'P0001'}};
      return {data:r==='anadir_casa_v2'?p.p_id:r==='activar_cartel_v2'?'activado':null}}}});
  vm.runInContext(src('activar.js').replace(/\nempezar\(\);\s*$/,''),c);await c.empezar();
  return {get,form,llamadas,campos,enviar:async()=>{await form.events.submit({preventDefault(){}});await esperar()}};
}
const FALLO={p_codigo:'CARTEL01',p_clave:'K'};
let a=await activar();a.form.clave.value='K';assert.equal(a.get('elegir-casa-cartel').hidden,true);await a.enviar();
assert.deepEqual(a.llamadas,[['activar_cartel_v2',{...FALLO,p_destino:'unica'}]],'con el primer cartel no se pregunta nada');assert.equal(a.get('titulo').textContent,'Producto vinculado');
a=await activar({perfil:{cartel_mascotas:['a']}});a.form.clave.value='K';assert.equal(a.get('elegir-casa-cartel').hidden,false);await a.enviar();
assert.equal(a.llamadas.length,0,'con otro cartel hay que elegir');
a.campos('lista-casas-cartel')[0].checked=true;await a.enviar();assert.deepEqual(a.llamadas,[['activar_cartel_v2',{...FALLO,p_destino:'primera'}]],'la misma casa');
// Otra casa: una sola llamada con todo (SQL 86). Si falla, no se dice que está listo; al repetir lleva el mismo identificador.
a=await activar({carteles:[{codigo:'X'}],falla:{activar_cartel_v2:'CASA_SIN_NOMBRE'}});a.form.clave.value='K';a.campos('lista-casas-cartel').at(-1).checked=true;a.campos('lista-mascotas-casa')[0].checked=true;a.form.casa.value='Pueblo';a.form.primera.value='Madrid';await a.enviar();await a.enviar();
assert.deepEqual(a.llamadas[0],['activar_cartel_v2',{...FALLO,p_destino:'nueva',p_casa:'nueva-id',p_nombre:'Pueblo',p_nombre_primera:'Madrid',p_mascotas:['a']}]);assert.deepEqual(a.llamadas[1],a.llamadas[0]);
assert.notEqual(a.get('titulo').textContent,'Producto vinculado');assert.match(a.get('aviso').textContent,/CASA_SIN_NOMBRE/);
// Respuesta perdida: solo está hecho si el cartel tiene la casa elegida
for(const [casa_id,listo] of [['h',true],[null,false]]){
  a=await activar({perfil:{cartel_nombre:'Madrid'},casas:[{id:'h',nombre:'Pueblo'}],falla:{activar_cartel_v2:'red'},vinculo:{tipo:'cartel',usuario_id:'u',activado_en:'x',revocado_en:null,casa_id}});a.form.clave.value='K';a.campos('lista-casas-cartel')[1].checked=true;await a.enviar();
  assert.equal(a.get('titulo').textContent==='Producto vinculado',listo);
}

// La carta: se pide solo tras aceptar en una emergencia real, o cuando la alerta ya ha caducado
async function alerta(data,cartas=[{nombre:'Lua',texto:'Hola',de:'Ana'}],recogidas=[]){
  const {get,doc}=documento(),pedidas=[],ev={},cerradas=[],r={data,cartas,recogidas,error:null};
  doc.addEventListener=(k,f)=>{ev[k]=f};for(const id of ['alerta-antigua','error-consulta'])get(id).hidden=true;
  const c=vm.createContext({document:doc,URLSearchParams,location:{search:'?c=T'},navigator:{onLine:true},setInterval:f=>{ev.minuto=f},window:{scrollTo(){},addEventListener:(k,f)=>{ev[k]=f}},nombreDeEspecie:x=>x,Node:class{},
    quitarNotificaciones:f=>cerradas.push(f({data:{url:'/alerta.html?c=T'}}),f({data:{url:'/alerta.html?c=X9'}})),
    mostrarErrorConsultaPublica(){get('contenido').hidden=true;get('error-consulta').hidden=false},
    bd:{rpc:async n=>{pedidas.push(n);return r.error?{error:r.error}:{data:n==='ver_alerta'?r.data:n==='leer_recogidas_v2'?r.recogidas:r.cartas}}}});
  get('cartas').hidden=true;vm.runInContext(src('alerta.js'),c);const pasar=async()=>{for(let i=0;i<4;i++)await esperar()};await pasar();
  return {get,pedidas,r,cerradas,volver:async(k='visibilitychange')=>{ev[k]({persisted:true});await pasar()}};
}
const real={propietario:'Ana',contacto:'Cid',creado_en:new Date().toISOString(),cobertura_individual:true,mascotas:[{id:'a',nombre:'Lua',especie:'perro',aceptada:true}],renunciadas:[]};
let p=await alerta({...real,respuesta:'me_encargo'});assert.equal(p.get('cartas').hidden,false);
p=await alerta({...real,respuesta:null});assert.equal(p.pedidas.includes('leer_cartas_v2'),false);assert.equal(p.get('cartas').hidden,true);
p=await alerta({...real,respuesta:'me_encargo',es_prueba:true});assert.equal(p.pedidas.includes('leer_cartas_v2'),false);
p=await alerta(null);assert.equal(p.get('no-existe').hidden,true);assert.equal(p.get('alerta-antigua').hidden,false);
p=await alerta(null,[]);assert.equal(p.get('no-existe').hidden,false);assert.equal(p.get('alerta-antigua').hidden,true);
// Cómo recogerla (SQL 84): solo cuidando de verdad, y una sola vez si es lo mismo para varias
const dos=[{nombre:'Lua',texto:'Llaves: Pablo'},{nombre:'Milo',texto:'Llaves: Pablo'}],recoger=p=>p.get('ahora-recoger').children.map(x=>x.textContent).join('|');
p=await alerta({...real,respuesta:'me_encargo'},[],dos);assert.equal(recoger(p),'Cómo recoger a Lua y Milo|Llaves: Pablo');assert.equal(p.get('ahora').hidden,false);assert.equal(p.get('que-ha-pasado').open,false);
for(const otra of [{respuesta:null},{respuesta:'me_encargo',es_prueba:true},{respuesta:'me_encargo',terminado_en:'x'}]){p=await alerta({...real,...otra},[],dos);assert.equal(p.pedidas.includes('leer_recogidas_v2'),false);assert.equal(recoger(p),'')}
// «Iba con alguna mascota»: recordar que la suya puede ser otra y seguir en casa, y no plegar dónde está
const varias=[real.mascotas[0],{id:'b',nombre:'Milo',especie:'gato',aceptada:true}],iba='Iba con alguna mascota. Un perro. Ha tenido un accidente';
for(const [cambio,frase,abierto] of [[{mensaje:iba,mascotas:varias},'Comprueba cuáles son. Las demás puede que te esperen en casa de Ana.',true],[{mensaje:iba},'Comprueba que es Lua. Si no lo es, puede que te espere en casa de Ana.',true],[{mensaje:iba,propietario:null},'Comprueba que es Lua. Si no lo es, puede que te espere en su casa.',true],[{mensaje:'Ha tenido un accidente',mascotas:varias},'',false],
  [{mensaje:'Otra cosa',aportaciones:[{mensaje:iba,creado_en:real.creado_en}],mascotas:varias},'Comprueba cuáles son. Las demás puede que te esperen en casa de Ana.',true],[{mensaje:iba,mascotas:varias,es_prueba:true},'',false]]){
  p=await alerta({...real,respuesta:'me_encargo',...cambio});assert.equal(p.get('queda-en-casa').hidden,!frase);assert.equal(p.get('queda-en-casa').textContent,frase);assert.equal(p.get('que-ha-pasado').open,abierto);
}
// Al volver a la página se pregunta otra vez: si ya no cuida, lo privado desaparece
for(const evento of ['visibilitychange','pageshow','online','minuto']){
  p=await alerta({...real,respuesta:'me_encargo'},undefined,dos);assert.equal(p.get('cartas').hidden,false);const carta=p.get('cartas').children[0];
  await p.volver(evento);assert.equal(p.get('cartas').children[0],carta,'sin cambios no se repinta: se puede seguir leyendo');
  p.r.data={...real,respuesta:'me_encargo',terminado_en:'x',mascotas:[]};await p.volver(evento);
  assert.equal(p.get('cartas').hidden,true);assert.equal(p.get('cartas').children.length,0);assert.equal(recoger(p),'');assert.deepEqual(p.cerradas,[true,false],'solo se cierran sus notificaciones');
}
// Si no se puede comprobar al volver, no se enseña; con la página delante, un corte de red no quita nada
p=await alerta({...real,respuesta:'me_encargo'},undefined,dos);p.r.error={message:'x'};await p.volver('minuto');assert.equal(p.get('cartas').hidden,false);
await p.volver();assert.equal(p.get('cartas').children.length,0);assert.equal(recoger(p),'');assert.equal(p.get('contenido').hidden,true);
p.r.error=null;await p.volver('online');assert.equal(p.get('contenido').hidden,false);assert.equal(p.get('cartas').children.length,1,'al recuperar la conexión vuelve');
// La carta que queda pasados tres días también se vuelve a comprobar
p=await alerta(null);p.r.cartas=[];await p.volver();assert.equal(p.get('cartas').hidden,true);assert.equal(p.get('no-existe').hidden,false);
console.log('Casas y carta: activar un cartel (primero, misma casa, otra casa, fallos) y carta y cómo recogerla solo al aceptar en una emergencia real.');
