// La Comunidad de principio a fin: base de datos, función alertar-comunidad y sw.js de verdad; correo y notificaciones imitados.
//   Uso: PGDATABASE=<base con las migraciones> [PARTE=1/3] node .github/pruebas-sql/comunidad-completa.mjs
import assert from 'node:assert/strict';
import {createECDH,randomUUID} from 'node:crypto';
import {sql,filas,lit,caso,freno,correo,push,bd,cargarFuncion} from './funcion.mjs';
const f=await cargarFuncion();
const e=createECDH('prime256v1');e.generateKeys();const p256dh=e.getPublicKey('base64url'),auth=Buffer.alloc(16,1).toString('base64url');
async function escena({emails=0,moviles=0,mascotas=1}={}){
  correo.limpiar();push.limpiar();bd.limpiar();bd.fallan.clear();
  await sql('delete from public.alertas_comunidad;delete from public.comunidad_zonas;delete from public.suscripciones_push;delete from public.comunidad_miembros;');
  const x=randomUUID().slice(0,8),nueva=async(n,m)=>(await sql(`select prueba.usuario(${lit(n)},${lit(m)})`));
  const dueno=await nueva('Ana','ana'+x+'@prueba.test'),pets=[];
  for(let i=0;i<mascotas;i++)pets.push(await sql(`select prueba.mascota('${dueno}','Lua${i||''}')`));
  const gente=JSON.parse(await sql(`with u as (select prueba.usuario('V'||i,'v'||lpad(i::text,3,'0')||'${x}@prueba.test') id,i from generate_series(1,${emails+moviles}) i) select coalesce(json_agg(json_build_object('id',id,'email','v'||lpad(i::text,3,'0')||'${x}@prueba.test') order by i),'[]') from u`));
  if(gente.length)await sql(`insert into public.comunidad_miembros(usuario_id,por_email,por_movil) select x,n<=${emails},n>${emails} from unnest(${lit(gente.map(g=>g.id))}::uuid[]) with ordinality t(x,n);
    insert into public.comunidad_zonas(usuario_id,nombre,latitud,longitud,radio_km) select x,'Casa',40,-3-n*0.0001,10 from unnest(${lit(gente.map(g=>g.id))}::uuid[]) with ordinality t(x,n);
    insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) select x,'https://fcm.googleapis.com/'||x,'${p256dh}','${auth}' from unnest(${lit(gente.map(g=>g.id))}::uuid[]) with ordinality t(x,n) where n>${emails};`);
  const m=pets[0];
  return {dueno,m,pets,gente,
    perder:async(id=m)=>sql(`update public.mascotas set modo_perdida=true,avisar_comunidad=true,busqueda_latitud=40,busqueda_longitud=-3 where id='${id}' returning perdida_desde`),
    enCasa:async(id=m)=>{const [r]=await filas(`select perdida_desde from public.mascotas where id='${id}'`);await sql(`update public.mascotas set modo_perdida=false where id='${id}'`);return {mascota_id:id,tipo:'en_casa',perdida_desde:r.perdida_desde}},
    abrir:(id=m)=>f({mascota_id:id,tipo:'busqueda'}),cerrar:c=>f(c),
    vencer:()=>sql(`update public.alertas_comunidad set envio_siguiente=case when envio='pendiente' then now()-interval '1 second' end,cierre_siguiente=case when cierre='pendiente' then now()-interval '1 second' end`),
    async repetir(){await this.vencer();return f({tipo:'reintentos'})},
    estados:async()=>(await sql(`select string_agg(envio||':'||n,',' order by envio) from (select envio,count(*) n from public.alertas_comunidad group by envio) x`)),
    de:async i=>(await sql(`select envio from public.alertas_comunidad where usuario_id='${gente[i].id}' order by perdida_desde desc limit 1`)),
    ve:i=>push.movil(gente[i].id).sw.vistas.at(-1)?.titulo,vistas:i=>push.movil(gente[i].id).sw.vistas};
}
const SE_BUSCA=/Se busca a Lua/,EN_CASA=/ya está en casa/;

// ============ Orden de las notificaciones ============
await caso('orden normal',async()=>{const s=await escena({moviles:1});await s.perder();await s.abrir();assert.match(s.ve(0),SE_BUSCA);await s.cerrar(await s.enCasa());assert.match(s.ve(0),EN_CASA)});
await caso('apertura preparada antes del cierre y enviada después',async()=>{const s=await escena({moviles:2});await s.perder();const g=freno();
  push.plan=[undefined,()=>g.parar()];const a=s.abrir();await g.llegada;   // un móvil la recibe y el otro se queda a medias
  await sql(`update public.alertas_comunidad set envio='enviada'`);await s.cerrar(await s.enCasa());g.abrir();await a;await s.repetir();
  assert.match(s.ve(0),EN_CASA);assert.match(s.ve(1),EN_CASA)});
await caso('la función se retrasa y termina después del cierre',async()=>{const s=await escena({moviles:1});await s.perder();const g=freno();bd.frenos.suscripciones_push=g;const a=s.abrir();await g.llegada;
  await sql(`update public.alertas_comunidad set envio='enviada'`);await s.cerrar(await s.enCasa());g.abrir();await a;assert.match(s.ve(0),EN_CASA);await s.repetir();assert.match(s.ve(0),EN_CASA)});
await caso('apagado durante horas: el cierre no se pierde aunque la apertura entre después',async()=>{const s=await escena({moviles:1});await s.perder();const id=s.gente[0].id;push.movil(id).encendido=false;const g=freno();push.plan=[()=>g.parar()];const a=s.abrir();await g.llegada;
  await sql(`update public.alertas_comunidad set envio='enviada'`);await s.cerrar(await s.enCasa());g.abrir();await a;assert.match(await push.encender(id),EN_CASA)});
await caso('apertura repetida después del cierre: ya no sale',async()=>{const s=await escena({moviles:1});await s.perder();push.plan=[503];await s.abrir();assert.equal(await s.de(0),'pendiente');await s.enCasa();await s.repetir();assert.equal(s.vistas(0).length,0);assert.equal(await s.de(0),'fallida')});
for(const x of [{moviles:1},{emails:1}])await caso('la búsqueda termina entre preparar y enviar '+Object.keys(x),async()=>{const s=await escena(x);await s.perder();const g=freno();bd.frenos.vigentes_comunidad_v2=g;const a=s.abrir();await g.llegada;await s.enCasa();g.abrir();await a;
  assert.equal(correo.enviados.length+s.vistas(0).length,0);assert.equal(await s.de(0),'fallida')});
await caso('no se puede comprobar si sigue vigente: no se envía y se repite',async()=>{const s=await escena({emails:1});await s.perder();bd.fallos=['vigentes_comunidad_v2'];await s.abrir();assert.equal(correo.enviados.length,0);await s.repetir();assert.equal(correo.enviados.length,1)});
await caso('cierre antiguo durante una búsqueda nueva',async()=>{const s=await escena({moviles:1});await s.perder();await s.abrir();const g=freno();push.plan=[()=>g.parar()];const c=s.cerrar(await s.enCasa());await g.llegada;await s.perder();await s.abrir();g.abrir();await c;assert.match(s.ve(0),SE_BUSCA)});
await caso('cierre antiguo repetido durante una búsqueda nueva: no sale',async()=>{const s=await escena({moviles:1});await s.perder();await s.abrir();push.plan=[503];await s.cerrar(await s.enCasa());await s.perder();await s.abrir();await s.repetir();assert.match(s.ve(0),SE_BUSCA);assert.equal(s.vistas(0).filter(v=>EN_CASA.test(v.titulo)).length,0)});
await caso('tres búsquedas seguidas, entregadas al revés',async()=>{const s=await escena({moviles:1});const id=s.gente[0].id,m=push.movil(id);m.encendido=false;const temas=new Set();
  for(let i=0;i<3;i++){await s.perder();await s.abrir();if(i<2)await s.cerrar(await s.enCasa())}
  assert.equal(m.cola.length,5,'ninguna reemplaza a otra por el camino');m.cola.forEach(x=>temas.add(x.datos.version));assert.equal(temas.size,5);assert.deepEqual([...temas],[...temas].sort((a,b)=>a-b));m.cola.reverse();assert.match(await push.encender(id),SE_BUSCA)});
await caso('dos mascotas a la vez: cada una con lo suyo',async()=>{const s=await escena({moviles:1,mascotas:2});const [a,b]=s.pets;await s.perder(a);await s.perder(b);await Promise.all([s.abrir(a),s.abrir(b)]);await s.cerrar(await s.enCasa(a));
  const ultimas=new Map(s.vistas(0).map(v=>[v.tag,v.titulo]));assert.equal(ultimas.size,2);assert.deepEqual([...ultimas.values()].map(t=>EN_CASA.test(t)).sort(),[false,true])});
await caso('repetir por una respuesta perdida no vuelve a sonar',async()=>{const s=await escena({moviles:1});await s.perder();push.plan=['respuesta perdida'];await s.abrir();await s.repetir();assert.equal(s.vistas(0).length,2);assert.equal(s.vistas(0)[1].renotify,false);assert.equal(s.vistas(0)[1].silent,true)});

// ============ Emails sin duplicar ============
const unaVez=(s,lista=s.gente)=>assert.deepEqual(lista.map(g=>correo.a(g.email)),lista.map(()=>1),'una vez a cada persona');
await caso('sin fallos, dos lotes',async()=>{const s=await escena({emails:130});await s.perder();await s.abrir();unaVez(s);assert.equal(correo.claves.size,2);assert.equal(await s.estados(),'enviada:130')});
await caso('respuesta perdida, mismo lote',async()=>{const s=await escena({emails:5});await s.perder();correo.plan=['respuesta perdida'];await s.abrir();assert.equal(await s.estados(),'pendiente:5');await s.repetir();unaVez(s);assert.equal(await s.estados(),'enviada:5')});
await caso('respuesta perdida y alguien retira el permiso',async()=>{const s=await escena({emails:5});await s.perder();correo.plan=['respuesta perdida'];await s.abrir();await sql(`update public.comunidad_miembros set por_email=false where usuario_id='${s.gente[2].id}'`);await s.repetir();unaVez(s);assert.equal(await s.de(0),'enviada')});
await caso('no salió y alguien retira el permiso: a los demás sí, a esa persona no',async()=>{const s=await escena({emails:5});await s.perder();correo.plan=[503];await s.abrir();await sql(`update public.comunidad_miembros set activo=false where usuario_id='${s.gente[2].id}'`);await s.repetir();assert.deepEqual(s.gente.map(g=>correo.a(g.email)),[1,1,0,1,1])});
await caso('retira el permiso entre preparar y enviar',async()=>{const s=await escena({emails:2});await s.perder();const g=freno();bd.frenos.vigentes_comunidad_v2=g;const a=s.abrir();await Promise.race([g.llegada,a]);await sql(`update public.comunidad_miembros set por_email=false where usuario_id='${s.gente[1].id}'`);g.abrir();await a;assert.equal(correo.a(s.gente[1].email),0);assert.equal(correo.a(s.gente[0].email),1)});
await caso('respuesta perdida y alguien cambia de correo',async()=>{const s=await escena({emails:3});await s.perder();correo.plan=['respuesta perdida'];await s.abrir();await sql(`update auth.users set email='nuevo'||email where id='${s.gente[1].id}'`);await s.repetir();unaVez(s);assert.equal(correo.a('nuevo'+s.gente[1].email),0)});
await caso('respuesta perdida y cambia el nombre de la mascota',async()=>{const s=await escena({emails:3});await s.perder();correo.plan=['respuesta perdida'];await s.abrir();await sql(`update public.mascotas set nombre='Lúa' where id='${s.m}'`);await s.repetir();unaVez(s)});
await caso('una dirección que no se puede consultar un momento',async()=>{const s=await escena({emails:4});await s.perder();bd.fallan.add(s.gente[1].id);await s.abrir();assert.equal(correo.a(s.gente[0].email),1);assert.equal(await s.de(1),'pendiente');bd.fallan.clear();await s.repetir();unaVez(s);assert.equal(await s.estados(),'enviada:4')});
await caso('respuesta perdida y al repetir no se puede consultar una dirección',async()=>{const s=await escena({emails:4});await s.perder();correo.plan=['respuesta perdida'];await s.abrir();bd.fallan.add(s.gente[1].id);await s.repetir();bd.fallan.clear();await s.repetir();await s.repetir();unaVez(s);assert.equal(await s.estados(),'enviada:4')});
for(const n of [2,3])await caso('respuesta perdida, '+(n-1)+' vez sin dirección y sin poder apuntar',async()=>{const s=await escena({emails:n});await s.perder();correo.plan=['respuesta perdida'];await s.abrir();
  bd.fallan.add(s.gente[1].id);bd.fallos=['resultado_alerta_comunidad_v2'];for(let i=1;i<n;i++)await s.repetir();bd.fallan.clear();await s.repetir();await s.repetir();unaVez(s);assert.equal(await s.estados(),'enviada:'+n)});
await caso('reserva: respuesta perdida, sin dirección y sin poder apuntar',async()=>{const s=await escena({moviles:2});await sql('update public.comunidad_miembros set por_email=true');await s.perder();push.plan=[503,503];await s.abrir();push.plan=[503,503];await s.repetir();
  push.plan=[410,410];correo.plan=['respuesta perdida'];await s.repetir();bd.fallan.add(s.gente[1].id);bd.fallos=['resultado_alerta_comunidad_v2'];await s.repetir();bd.fallan.clear();await s.repetir();await s.repetir();unaVez(s);assert.equal(await s.estados(),'enviada:2')});
await caso('una dirección que nunca se puede consultar no deja sin alerta a las demás',async()=>{const s=await escena({emails:4});await s.perder();correo.plan=[503];await s.abrir();bd.fallan.add(s.gente[1].id);for(let i=0;i<4;i++)await s.repetir();assert.deepEqual(s.gente.map(g=>correo.a(g.email)),[1,0,1,1])});
await caso('no salió y al repetir no se puede consultar una dirección',async()=>{const s=await escena({emails:4});await s.perder();correo.plan=[503];await s.abrir();bd.fallan.add(s.gente[1].id);await s.repetir();bd.fallan.clear();await s.repetir();unaVez(s)});
await caso('una dirección mala no deja sin alerta a las demás, tampoco si se pierde una respuesta',async()=>{const s=await escena({emails:9});await s.perder();correo.malas.add(s.gente[4].email);correo.plan=[undefined,'respuesta perdida'];await s.abrir();await s.repetir();await s.repetir();
  assert.deepEqual(s.gente.map(g=>correo.a(g.email)),[1,1,1,1,0,1,1,1,1]);assert.equal(await s.estados(),'enviada:8,fallida:1')});
for(const n of [429,503,403])await caso('el proveedor dice '+n,async()=>{const s=await escena({emails:3});await s.perder();correo.plan=[n];await s.abrir();assert.equal(await s.estados(),'pendiente:3');await s.repetir();unaVez(s)});
await caso('no se puede apuntar el resultado',async()=>{const s=await escena({emails:3});await s.perder();bd.fallos=['resultado_alerta_comunidad_v2'];await s.abrir();assert.equal(await s.estados(),'pendiente:3');await s.repetir();unaVez(s);assert.equal(await s.estados(),'enviada:3')});
await caso('no se puede apuntar el reparto en dos: no se envía a ciegas',async()=>{const s=await escena({emails:4});await s.perder();correo.malas.add(s.gente[0].email);bd.fallos=['separar_lote_comunidad_v2'];await s.abrir();await s.repetir();assert.deepEqual(s.gente.map(g=>correo.a(g.email)),[0,1,1,1])});
await caso('dos procesos con el mismo envío',async()=>{const s=await escena({emails:6});await s.perder();correo.malas.add(s.gente[5].email);const g=freno();correo.plan=[()=>g.parar()];const a=s.abrir();await g.llegada;await s.repetir();g.abrir();await a;await s.repetir();assert.deepEqual(s.gente.map(x=>correo.a(x.email)),[1,1,1,1,1,0])});
await caso('más de 400 por repetir: ningún lote a medias',async()=>{const s=await escena({emails:390,moviles:60});push.plan=Array(60).fill(503);await sql(`update public.ajustes set valor=390 where clave='comunidad_emails_por_busqueda'`);await s.perder();correo.plan=[503,503,503,'respuesta perdida'];await s.abrir();for(let i=0;i<3;i++)await s.repetir();
  await sql(`update public.ajustes set valor=200 where clave='comunidad_emails_por_busqueda'`);unaVez(s,s.gente.slice(0,390));assert.ok(s.gente.slice(390).every((g,i)=>s.vistas(390+i).length===1));assert.equal(await s.estados(),'enviada:450')});
await caso('seis intentos y se deja',async()=>{const s=await escena({emails:2});await s.perder();correo.plan=Array(20).fill(503);await s.abrir();for(let i=0;i<7;i++)await s.repetir();assert.equal(await s.estados(),'fallida:2');assert.equal(correo.plan.length,14)});
await caso('termina la búsqueda con emails por repetir',async()=>{const s=await escena({emails:3});await s.perder();correo.plan=[503];await s.abrir();await s.cerrar(await s.enCasa());await s.repetir();assert.equal(correo.enviados.length,0)});
await caso('retirada por administración con emails por repetir',async()=>{const s=await escena({emails:3});await s.perder();correo.plan=[503];await s.abrir();await sql(`update public.mascotas set difusion_bloqueada_en=now() where id='${s.m}'`);await s.repetir();assert.equal(correo.enviados.length,0)});
await caso('búsqueda nueva de la misma mascota: sí se avisa otra vez',async()=>{const s=await escena({emails:3});await s.perder();await s.abrir();await s.cerrar(await s.enCasa());await s.perder();await s.abrir();assert.deepEqual(s.gente.map(g=>correo.a(g.email)),[2,2,2])});
await caso('la notificación no llega: email de reserva, una sola vez',async()=>{const s=await escena({moviles:2});await sql('update public.comunidad_miembros set por_email=true');await s.perder();push.plan=[410,410];correo.plan=['respuesta perdida'];await s.abrir();await s.repetir();unaVez(s);assert.equal(await s.estados(),'enviada:2')});
await caso('la notificación no llega y no se puede preparar el email de reserva: se repite',async()=>{const s=await escena({moviles:3});await sql('update public.comunidad_miembros set por_email=true');await s.perder();push.plan=[410,410,410];bd.fallos=['reserva_comunidad_v2'];
  const dicho=await s.abrir();assert.match(dicho,/se repetirán: 3 · fallidas: 0/);assert.equal(await s.estados(),'pendiente:3');await s.repetir();unaVez(s);assert.equal(await s.estados(),'enviada:3')});
await caso('sin reserva porque no quiere emails: ahí sí termina',async()=>{const s=await escena({moviles:1});await s.perder();push.plan=[410];await s.abrir();assert.equal(await s.de(0),'fallida');assert.equal(correo.enviados.length,0)});
await caso('la reserva falla y mientras termina la búsqueda: no sale nada',async()=>{const s=await escena({moviles:1});await sql('update public.comunidad_miembros set por_email=true');await s.perder();push.plan=[410];bd.fallos=['reserva_comunidad_v2'];await s.abrir();await s.enCasa();await s.repetir();assert.equal(correo.enviados.length,0);assert.equal(await s.de(0),'fallida')});
await caso('el email de reserva no se mezcla con otra búsqueda',async()=>{const s=await escena({moviles:1});await sql('update public.comunidad_miembros set por_email=true');await s.perder();const g=freno();push.plan=[async()=>{await g.parar();throw Object.assign(Error(),{statusCode:410})}];const a=s.abrir();await g.llegada;await s.enCasa();await s.perder();await sql(`select * from public.preparar_alerta_comunidad_v2('${s.m}')`);g.abrir();await a;assert.equal(correo.enviados.length,0,'la primera búsqueda ya terminó')});
// Revisión pendiente: un correo por persona que administra, y otro si es otra búsqueda
await caso('aviso de revisión, uno por búsqueda',async()=>{const s=await escena();const jefa=await sql(`select prueba.usuario('Jefa','jefa'||gen_random_uuid()||'@prueba.test')`);await sql(`delete from public.administradores;insert into public.administradores values('${jefa}')`);
  for(let i=0;i<2;i++){const d=await s.perder();await sql(`insert into public.solicitudes_comunidad_v2(mascota_id,perdida_desde,titular_id,actor_id) values('${s.m}','${d}','${s.dueno}','${s.dueno}')`);await s.abrir();await s.abrir();await s.enCasa()}
  assert.equal(correo.enviados.length,2);await sql('delete from public.administradores')});
caso.fin('comunidad-completa');
process.exit(0);
