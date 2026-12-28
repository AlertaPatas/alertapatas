// «Tienes cambios sin guardar» solo cuando los hay: abrir un menú o dejarlo como estaba no cuenta (js/app.js).
import vm from 'node:vm';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../../js/app.js',import.meta.url),'utf8');const ev={};
const campo=(x={})=>({nodeName:'INPUT',type:'text',value:'',closest:()=>null,...x});
const nombre=campo({value:'Lua'}),casilla=campo({type:'checkbox',checked:true}),foto=campo({type:'file'});
const form={nodeName:'FORM',elements:[nombre,casilla,foto],closest:()=>null,classList:{add(){},remove(){}}};form.elements.forEach(c=>c.form=form);
const boton=c=>({form,type:'button',closest(q){return q==='button'?this:null},matches:q=>q.split(', ').includes(c)});
const c=vm.createContext({document:{addEventListener:(k,f)=>(ev[k]||=[]).push(f)}});
vm.runInContext(s.slice(s.indexOf('const formulariosConCambios'),s.indexOf('// 3. Antes de perder los cambios')),c);
const pasa=(k,target)=>ev[k].forEach(f=>f({isTrusted:true,target})),sucio=()=>vm.runInContext('formulariosConCambios.size',c)>0;
pasa('focusin',nombre);nombre.value='Luna';pasa('input',nombre);assert.ok(sucio());nombre.value='Lua';pasa('input',nombre);assert.ok(!sucio(),'vuelve a estar igual');
casilla.checked=false;pasa('change',casilla);assert.ok(sucio());casilla.checked=true;c.revisarCambios(form);assert.ok(!sucio(),'cancelar «dejar la Comunidad»');
pasa('click',boton('.quien'));assert.ok(!sucio(),'abrir «quién lo ve»');
c.marcarCambios(form);pasa('input',nombre);assert.ok(sucio(),'una foto o un punto del mapa no se deshacen con las casillas');
c.cambiosGuardados(form);assert.ok(!sucio());pasa('change',foto);assert.ok(sucio(),'elegir una foto');
c.cambiosGuardados(form);pasa('click',boton('.otro'));assert.ok(sucio(),'los demás botones, sí');
console.log('Cambios sin guardar: menús, volver atrás, cancelar, fotos y botones.');
