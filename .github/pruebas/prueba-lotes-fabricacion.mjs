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
const campo=value=>({value,min:0,max:0,disabled:false,checked:false});
nodos.set('form-cajas',Object.assign(ele(),{producto:campo('kit'),placas:campo('1'),carteles:campo('1'),tarjetas:campo('2'),cuantas:campo('1'),referencia:campo(''),preparar:campo(''),reset(){},querySelector:()=>ele()}));
nodos.set('form-buscar-cajas',Object.assign(ele(),{buscar:campo('')}));
const ventas=[];
const get=id=>{if(!nodos.has(id))nodos.set(id,ele());return nodos.get(id)};
let cae=true, ids=0;
const ctx=vm.createContext({
  document:{getElementById:get,createElement:ele},
  crypto:{randomUUID:()=>String(++ids)}, localStorage:{getItem:k=>almacenamiento.get(k),setItem:(k,v)=>almacenamiento.set(k,v),removeItem:k=>almacenamiento.delete(k)},
  URL:{createObjectURL:()=> 'blob:qa',revokeObjectURL(){}},Blob,AP_CONFIG:{web:'https://test.invalid'},setTimeout:()=>{},
  mostrarAviso:(_e,m)=>avisos.push(m),traducirError:e=>e.message,
  bd:{rpc:async(r,p)=>{
    if(r==='admin_listar_lotes_v2')return {data:[]};
    if(r==='admin_cajas_v2')return {data:null};
    if(r==='admin_vender_v2'){ventas.push(JSON.parse(JSON.stringify(p)));return {error:new Error('Sin conexión')};}
    if(r==='admin_generar_tanda_v2'){peticiones.push(JSON.parse(JSON.stringify(p)));return {data:[['placa',1],['cartel',1],['tarjeta',1],['llavero',1]].map(([tipo,n])=>({id:p.p_id+tipo+'0000000',tipo,nombre:p.p_nombre,codigos:Array(n*p.p_kits).fill('X')}))};}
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
// Kits completos: una sola petición, una sola lista y ningún pedido pendiente
Object.assign(get('form-codigos').tipo,{value:'kit'});get('form-codigos').cantidad.value='5';get('form-codigos').change();
assert.equal(get('resumen-fabricar').textContent,'Son 5 placas, 5 carteles, 5 tarjetas y 5 llaveros.');
await submit();assert.deepEqual(peticiones.at(-1),{p_id:'2',p_kits:5,p_nombre:'QA'});assert.equal(descargas.length,2);assert.match(descargas[1],/^codigos-kits-/);assert.equal(almacenamiento.size,0);
// Vender: sin pedido no se envía; las cajas preparadas van sin pedido
const venta=get('form-cajas'),vender=()=>venta.submit({preventDefault(){}});
await vender();assert.equal(ventas.length,0);
venta.referencia.value='Pedido 1';await vender();assert.deepEqual(ventas[0],{p_kit:true,p_placas:1,p_tarjetas:2,p_carteles:1,p_pedido:'Pedido 1',p_cuantas:1});
venta.preparar.checked=true;venta.cuantas.value='3';venta.producto.value='suelta';venta.change({target:venta.producto});await vender();
assert.deepEqual(ventas[1],{p_kit:false,p_placas:1,p_tarjetas:0,p_carteles:0,p_pedido:'',p_cuantas:3});
console.log('Lotes y ventas: reintento sin duplicados, recuperación de datos, descarga y protección CSV.');
