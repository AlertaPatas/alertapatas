import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../../js/vista-cartel.js',import.meta.url),'utf8');
const nodos=new Map(),consultas=[],avisos=[];
const el=()=>({children:[],textContent:'',hidden:false,open:true,eventos:{},className:'',append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},addEventListener(k,f){this.eventos[k]=f},showModal(){this.open=true},close(){this.open=false;this.eventos.close?.()}});
const get=id=>{if(!nodos.has(id))nodos.set(id,el());return nodos.get(id)};
const fichas=[{id:'a',nombre:'Lua',especie:'perro',visibilidad:{dieta:'todos',medicacion:'busqueda',alergias:'todos',cuidados:'confianza',microchip:'todos'},
 dieta:'Pienso',medicacion:'PRIVADO',alergias:'',cuidados:'NO MOSTRAR',microchip:'123'}];
let data={mostrar:'cuidados',mascotas:[{nombre:'Lua',especie:'perro',datos:[{campo:'dieta',valor:'Pienso'}]}]},rows=fichas;
const c=vm.createContext({document:{getElementById:get,createElement:el},emojiDeEspecie:()=> '🐾',usuarioId:'u',cuentaBloqueada:false,
 pestanaActual:'kit',planDatos:{perfil:true,mascotas:true},mascotas:fichas,estadoCartelConfirmado:true,guardandoCartel:false,cartelQr:'cuidados',casaActual:{codigo:'CODIGO'},
 botonCartelPdf:{disabled:false},aviso:{},mostrarAviso:(_a,m)=>avisos.push(m),abrirFicha(){},enElCartel:m=>m.id!=='fuera',enAlgunCartel:m=>m.id!=='fuera',idsCompartidas:async()=>['b'],
 bd:{rpc:async (n,p)=>{consultas.push([n,p]);return{data}},from:()=>({select:()=>({or:f=>{assert.equal(f,'propietario_id.eq.u,id.in.(b)');return{order:async()=>({data:rows})}}})})}});
vm.runInContext(src,c);
const proyeccion=JSON.parse(JSON.stringify(c.proyectarCuidadosCartel(fichas)));
assert.deepEqual(proyeccion,[{nombre:'Lua',especie:'perro',datos:[{campo:'dieta',valor:'Pienso'}]}]);
await c.actualizarVistaCartel();assert.equal(consultas.length,1);assert.equal(consultas[0][0],'ver_cartel');assert.match(get('vista-cartel-estado').textContent,/devuelve actualmente/);
c.cartelQr='ninguno';await c.actualizarVistaCartel();assert.equal(consultas.length,1);assert.equal(get('vista-cartel-lista').children.length,0);
c.cartelQr='avisar';data={mostrar:'avisar',mascotas:[]};await c.actualizarVistaCartel();assert.match(get('vista-cartel-estado').textContent,/no muestra cuidados/);
async function confirmar(valor){const p=c.confirmarCuidadosCartel();for(let i=0;i<8;i++)await Promise.resolve();const d=get('ventana-cuidados-cartel');d.returnValue=valor;d.close();return p;}
assert.equal(await confirmar('cancelar'),false);
assert.equal(await confirmar('activar'),true);
const pendiente=c.confirmarCuidadosCartel();for(let i=0;i<8;i++)await Promise.resolve();rows=[{...fichas[0],dieta:'Cambió'}];get('ventana-cuidados-cartel').returnValue='activar';get('ventana-cuidados-cartel').close();assert.equal(await pendiente,false);assert.match(avisos.at(-1),/han cambiado/);
rows=[...fichas,{...fichas[0],id:'fuera',nombre:'Fuera'}];assert.deepEqual([...await c.consultarProyeccionCartel()].map(m=>m.nombre),['Lua']);
console.log('Cartel: sin datos privados, consulta sin aviso, sin QR, solo aviso, cancelación, confirmación y cambio concurrente.');
