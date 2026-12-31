import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src = n => readFileSync(new URL('../../js/'+n,import.meta.url),'utf8');
const cuenta=src('mi-cuenta.js'), plan=src('plan.js');
const nodes=new Map();
const get=id=>{if(!nodes.has(id))nodes.set(id,{events:{},hidden:false,open:false,disabled:false,
  addEventListener(k,f){this.events[k]=f},showModal(){this.open=true},close(){this.open=false;this.events.close?.()}});return nodes.get(id)};
const m={id:'m',propietario_id:'a',codigo_placa:'OLDPL123',nombre:'Lua'};
let impresos=[], calls=[], result={data:'NEWQR123'}, updates=0, messages=[];
const ctx=vm.createContext({document:{getElementById:get},usuarioId:'a',productosFisicos:[],mascotas:[m],fichaAbierta:{...m},
  codigoTarjeta:'OLDCAR12',casas:[{id:null,nombre:'Casa',codigo:'OLDHOM12'},{id:'h',nombre:'Pueblo',codigo:'OLDPUE12'}],casaDelCartel:()=>ctx.casas[1],turnoCargarMascotas:0,planDatos:{perfil:true},perfilCargando:false,
  descargarTarjetaEmergencia:(f='tarjeta')=>impresos.push(f),botonCartelPdf:{click(){impresos.push('cartel')}},pintarBotonesPlacas(){},actualizarPlan(){updates++},mostrarAviso:(_a,b,c)=>messages.push([b,c]),
  bd:{rpc:async(r,p)=>{calls.push(JSON.parse(JSON.stringify(p)));assert.equal(r,p.p_casa?'rotar_qr_casa_v2':'rotar_qr_digital_v2');return result}}});
ctx.casaActual=ctx.casas[0];
vm.runInContext(cuenta.slice(cuenta.indexOf('// Una sustitución invalida'),cuenta.indexOf('// ---------- SESIÓN CADUCADA')),ctx);
vm.runInContext(plan.match(/const claveTarjetaLista = .*?;/)[0],ctx);
const confirm=()=>get('rotar-qr-confirmar').events.click();
const dialog=get('ventana-rotar-qr');
ctx.abrirRotacionQr('placa',{...m,propietario_id:'b'});assert.equal(dialog.open,false);
const key=vm.runInContext('claveTarjetaLista()',ctx);
ctx.abrirRotacionQr('tarjeta');assert.equal(dialog.open,true);assert.match(get('rotar-qr-explicacion').textContent,/tarjeta del móvil/);assert.equal(get('rotar-qr-imprimir-llavero').hidden,false);
result={error:Error()};await confirm();assert.equal(dialog.open,true);assert.equal(ctx.codigoTarjeta,'OLDCAR12');assert.equal(messages.at(-1)[1],'error');
result={data:'NEWQR123'};await confirm();assert.deepEqual(calls[0],calls[1]);assert.equal(dialog.open,false);assert.equal(ctx.codigoTarjeta,'NEWQR123');assert.notEqual(vm.runInContext('claveTarjetaLista()',ctx),key);
// La frase de las piezas activadas solo sale si hay una en uso, de ese tipo y de esa mascota
for(const [pieza,oculta] of [[{},false],[{mascota_id:'z'},true],[{usuario_id:'b'},true],[{revocado_en:'x'},true],[{liberado_en:'x'},true],[{tipo:'cartel'},true]]){
  ctx.productosFisicos=[{tipo:'placa',mascota_id:'m',usuario_id:'a',...pieza}];ctx.abrirRotacionQr('placa',m);assert.equal(get('rotar-qr-activadas').hidden,oculta);dialog.close();
}
ctx.productosFisicos=[];ctx.abrirRotacionQr('placa',m);assert.equal(get('rotar-qr-activadas').hidden,true);result={data:'NEWPL123'};await confirm();assert.equal(m.codigo_placa,'NEWPL123');assert.equal(ctx.fichaAbierta.codigo_placa,'NEWPL123');assert.equal(ctx.turnoCargarMascotas,1);
ctx.abrirRotacionQr('cartel');result={data:'NEWHOM12'};await confirm();assert.equal(ctx.casas[0].codigo,'NEWHOM12');assert.equal(ctx.casas[1].codigo,'OLDPUE12');assert.equal(updates,3);
// Otra casa: solo cambia la suya, y avisa de los carteles físicos que son de ella
ctx.productosFisicos=[{tipo:'cartel',codigo:'F',usuario_id:'a'}];ctx.abrirRotacionQr('cartel');assert.equal(get('rotar-qr-activadas').hidden,true);dialog.close();
ctx.casaActual=ctx.casas[1];ctx.abrirRotacionQr('cartel');assert.equal(get('rotar-qr-activadas').hidden,false);assert.match(get('rotar-qr-explicacion').textContent,/Solo cambia el cartel de «Pueblo»/);
result={data:'NEWPUE12'};await confirm();assert.deepEqual(calls.at(-1),{p_casa:'h',p_anterior:'OLDPUE12'});assert.equal(ctx.casas[1].codigo,'NEWPUE12');assert.equal(ctx.casas[0].codigo,'NEWHOM12');
// «Imprimir otra igual» descarga y no anula nada
dialog.close();const antes=calls.length,otra=(id,...a)=>{ctx.abrirRotacionQr(...a);get(id).events.click();assert.equal(dialog.open,false)};
otra('rotar-qr-imprimir','tarjeta');otra('rotar-qr-imprimir-llavero','tarjeta');otra('rotar-qr-imprimir','cartel');otra('rotar-qr-imprimir','placa',m,()=>impresos.push('placa'));
assert.deepEqual(impresos,['tarjeta','llavero','cartel','placa']);assert.equal(calls.length,antes);
console.log('Rotación QR: permisos de interfaz, aviso explícito, fallo y reintento idéntico, copias de tarjeta, placa y cartel.');
