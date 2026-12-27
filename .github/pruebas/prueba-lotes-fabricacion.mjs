import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../../js/admin.js',import.meta.url),'utf8');
const nodos=new Map(), almacenamiento=new Map(), avisos=[], peticiones=[], descargas=[];
const boton={disabled:false}, form={tipo:{value:'placa'},cantidad:{value:'3'},lote:{value:'QA'},querySelector:()=>boton};
function ele(){return {children:[],textContent:'',hidden:false,disabled:false,
  append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},
  addEventListener(k,f){this[k]=f},click(){descargas.push(this.download)}};}
nodos.set('form-codigos',Object.assign(ele(),form));
nodos.set('form-unidad',Object.assign(ele(),{accion:Object.assign(ele(),{value:'entregar'}),codigo:{value:''},nuevo:{value:''},referencia:{value:''},querySelector:()=>boton,reset(){}}));
const get=id=>{if(!nodos.has(id))nodos.set(id,ele());return nodos.get(id)};
let cae=true, ids=0;
const ctx=vm.createContext({
  document:{getElementById:get,createElement:ele},
  crypto:{randomUUID:()=>String(++ids)}, localStorage:{getItem:k=>almacenamiento.get(k),setItem:(k,v)=>almacenamiento.set(k,v),removeItem:k=>almacenamiento.delete(k)},
  URL:{createObjectURL:()=> 'blob:qa',revokeObjectURL(){}},Blob,AP_CONFIG:{web:'https://test.invalid'},setTimeout:()=>{},
  mostrarAviso:(_e,m)=>avisos.push(m),traducirError:e=>e.message,
  bd:{rpc:async(r,p)=>{
    if(r==='admin_listar_lotes_v2')return {data:[]};
    assert.equal(r,'admin_generar_lote_v2');peticiones.push(JSON.parse(JSON.stringify(p)));
    if(cae)return {error:new Error('Sin conexión')};
    return {data:{id:p.p_id,tipo:p.p_tipo,nombre:p.p_nombre,codigos:['A','B','C']}};
  }}
});
vm.runInContext(s.slice(s.indexOf('const RUTA_QR =')),ctx);
const submit=()=>get('form-codigos').submit({preventDefault(){},currentTarget:get('form-codigos')});
await submit();assert.equal(ids,1);assert.equal(descargas.length,0);assert.equal(almacenamiento.size,1);
get('form-codigos').cantidad.value='4';await submit();assert.equal(peticiones.length,1);assert.equal(get('form-codigos').cantidad.value,3);
cae=false;await submit();assert.deepEqual(peticiones[0],peticiones[1]);assert.equal(descargas.length,1);assert.equal(almacenamiento.size,0);
assert.equal(vm.runInContext('csvCelda("=1+1")',ctx),'"\'=1+1"');
assert.equal(vm.runInContext('csvCelda("Pedido normal")',ctx),'"Pedido normal"');
console.log('Lotes: reintento sin duplicados, recuperación de datos, descarga y protección CSV.');
