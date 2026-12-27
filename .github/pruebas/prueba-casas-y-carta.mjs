// Un cartel por casa: activar un cartel físico, y el nombre de la casa en la alerta (SQL 81). La carta en la alerta (SQL 82).
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=n=>readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const esperar=()=>new Promise(r=>setTimeout(r));
const crear=()=>({hidden:false,disabled:false,textContent:'',value:'',checked:false,children:[],events:{},focus(){},after(){},querySelector:()=>crear(),setAttribute(){},scrollIntoView(){},classList:{toggle(){},add(){}},
  append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},addEventListener(k,f){this.events[k]=f}});
const documento=()=>{const n=new Map(),get=id=>{if(!n.has(id))n.set(id,crear());return n.get(id)};return {get,doc:{getElementById:get,createElement:crear,querySelector:crear,querySelectorAll:()=>[],createTextNode:t=>t}}};

async function activar({perfil={},casas=[],carteles=[],falla={}}={}){
  const {get,doc}=documento(),llamadas=[],form=get('form-activar');
  const campos=id=>get(id).children.map(l=>l.children[0]);
  Object.assign(form,{clave:get('clave-activacion'),casa:{value:''},primera:{value:''}});
  form.querySelector=s=>s.includes('destino')?campos('lista-casas-cartel').find(x=>x.checked):undefined;
  form.querySelectorAll=()=>campos('lista-mascotas-casa').filter(x=>x.checked);
  get('elegir-casa-cartel').hidden=true;
  const tablas={propietarios:{cartel_nombre:null,cartel_mascotas:null,...perfil},casas_v2:casas,codigos_fisicos:carteles,mascota_propietarios:[],mascotas:[{id:'a',nombre:'Lua',especie:'gato'}]};
  const consulta=t=>{const q={then:(ok,no)=>Promise.resolve({data:tablas[t]}).then(ok,no)};for(const k of ['select','eq','is','not','or','order','single','maybeSingle'])q[k]=()=>q;return q};
  const c=vm.createContext({document:doc,URLSearchParams,crypto:{randomUUID:()=>'nueva-id'},location:{search:'?c=CARTEL01'},emojiDeEspecie:()=>'🐾',cambiosGuardados(){},traducirError:e=>e.message,
    mostrarAviso:(a,m)=>{a.textContent=m;a.hidden=false},
    bd:{from:consulta,auth:{getSession:async()=>({data:{session:{user:{id:'u'}}}})},rpc:async(r,p)=>{
      if(r==='estado_codigo')return {data:{tipo:'cartel',activado:false}};if(r==='pendientes_caja_v2')return {data:{}};
      llamadas.push([r,JSON.parse(JSON.stringify(p))]);if(falla[r])return {error:{message:falla[r]}};
      return {data:r==='anadir_casa_v2'?p.p_id:r==='activar_producto_v2'?'activado':null}}}});
  vm.runInContext(src('activar.js').replace(/\nempezar\(\);\s*$/,''),c);await c.empezar();
  return {get,form,llamadas,campos,enviar:async()=>{await form.events.submit({preventDefault(){}});await esperar()}};
}
let a=await activar();assert.equal(a.get('elegir-casa-cartel').hidden,true);await a.enviar();
assert.deepEqual(a.llamadas.map(x=>x[0]),['activar_producto_v2'],'con el primer cartel no se pregunta nada');
a=await activar({perfil:{cartel_mascotas:['a']}});assert.equal(a.get('elegir-casa-cartel').hidden,false);await a.enviar();
assert.equal(a.llamadas.length,0,'con otro cartel hay que elegir');
a.campos('lista-casas-cartel')[0].checked=true;await a.enviar();assert.deepEqual(a.llamadas.map(x=>x[0]),['activar_producto_v2'],'la misma casa');
a=await activar({carteles:[{codigo:'X'}]});a.campos('lista-casas-cartel').at(-1).checked=true;a.campos('lista-mascotas-casa')[0].checked=true;a.form.casa.value='Pueblo';a.form.primera.value='Madrid';await a.enviar();
assert.deepEqual(a.llamadas.map(x=>x[0]),['anadir_casa_v2','activar_producto_v2','asignar_cartel_casa_v2']);
assert.deepEqual(a.llamadas[0][1],{p_id:'nueva-id',p_nombre:'Pueblo',p_nombre_primera:'Madrid',p_mascotas:['a']});assert.deepEqual(a.llamadas[2][1],{p_codigo:'CARTEL01',p_casa:'nueva-id'});
a=await activar({carteles:[{codigo:'X'}],falla:{anadir_casa_v2:'CASA_SIN_NOMBRE'}});a.campos('lista-casas-cartel').at(-1).checked=true;await a.enviar();
assert.deepEqual(a.llamadas.map(x=>x[0]),['anadir_casa_v2'],'si falta algo no se gasta la clave');assert.match(a.get('aviso').textContent,/CASA_SIN_NOMBRE/);
a=await activar({perfil:{cartel_nombre:'Madrid'},casas:[{id:'h',nombre:'Pueblo'}],falla:{asignar_cartel_casa_v2:'x'}});a.campos('lista-casas-cartel')[1].checked=true;await a.enviar();
assert.equal(a.llamadas.filter(x=>x[0]==='asignar_cartel_casa_v2').length,2);assert.equal(a.get('titulo').textContent,'Producto vinculado');assert.match(a.get('aviso').textContent,/no hemos podido guardar su casa/);

// La carta: se pide solo tras aceptar en una emergencia real, o cuando la alerta ya ha caducado
async function alerta(data,cartas=[{nombre:'Lua',texto:'Hola',de:'Ana'}],recogidas=[]){
  const {get,doc}=documento(),pedidas=[];
  const c=vm.createContext({document:doc,URLSearchParams,location:{search:'?c=T'},window:{scrollTo(){}},nombreDeEspecie:x=>x,Node:class{},mostrarErrorConsultaPublica(){throw Error('no debería fallar')},
    bd:{rpc:async r=>{pedidas.push(r);return {data:r==='ver_alerta'?data:r==='leer_recogidas_v2'?recogidas:cartas}}}});
  get('cartas').hidden=true;vm.runInContext(src('alerta.js'),c);await esperar();await esperar();
  return {get,pedidas};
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
console.log('Casas y carta: activar un cartel (primero, misma casa, otra casa, fallos) y carta y cómo recogerla solo al aceptar en una emergencia real.');
