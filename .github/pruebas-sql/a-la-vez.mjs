// Dos operaciones a la vez, cada una en su propia conexión a PostgreSQL. Cada pareja se prueba con todos los órdenes:
// empieza A y termina A · empieza B y termina B · empieza una, se arrepiente (deshace) y sigue la otra · las dos de golpe.
//   Uso: PGDATABASE=<base con las migraciones> [PARTE=1/3] node .github/pruebas-sql/a-la-vez.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {sql,lit,caso} from './funcion.mjs';
class Conexion{
  constructor(){this.p=spawn('psql',['-qAtX','-d',process.env.PGDATABASE]);this.o='';this.p.stdout.on('data',d=>{this.o+=d;this.mirar?.()});this.p.stderr.on('data',d=>{this.o+=d;this.mirar?.()});this.p.stdin.write('\\set VERBOSITY verbose\nset lock_timeout=0;set deadlock_timeout=\'200ms\';\n')}
  hacer(q){const fin='FIN'+randomUUID();return new Promise(ok=>{this.mirar=()=>{const i=this.o.indexOf(fin);if(i<0)return;const t=this.o.slice(0,i).trim();this.o='';this.mirar=null;ok(t)};this.p.stdin.write(q+'\n\\echo '+fin+'\n')})}
  async cerrar(){this.p.stdin.end();await new Promise(r=>this.p.on('close',r))}
}
const pid=c=>c.hacer('select pg_backend_pid();');
const quieta=async id=>{for(let i=0;i<40;i++){const e=await sql(`select coalesce(wait_event_type,'')||'/'||state from pg_stat_activity where pid=${id}`);if(e.startsWith('Lock/'))return 'espera';if(/idle/.test(e))return 'hecha';await new Promise(r=>setTimeout(r,10))}return 'sigue'};
const esperas={total:0};
const error=t=>/ERROR:\s+(\w+): (.*)/.exec(t);
const resumen=t=>{const e=error(t);if(!e)return t.split('\n').at(-1);if(e[1]!=='P0001')throw Error('error inesperado: '+e[1]+' '+e[2]);return 'ERROR '+e[2]};
// op: {como: usuario|'servidor', q: consulta}
const poner=o=>o.como==='servidor'?'select prueba.servidor();':`select prueba.como(${lit(o.como)});`;
export async function orden(cual,a,b){
  const [x,y]=[new Conexion(),new Conexion()];
  try{
    if(cual==='de golpe'){await x.hacer(poner(a));await y.hacer(poner(b));const r=await Promise.all([x.hacer(a.q),y.hacer(b.q)]);return r.map(resumen)}
    const alReves=cual.startsWith('B'),[p,s,op,os]=alReves?[y,x,b,a]:[x,y,a,b],ids=await pid(s);
    await p.hacer(poner(op));await s.hacer(poner(os));
    const r1=await p.hacer('begin;'+op.q),r2p=s.hacer(os.q);
    if(await quieta(ids)==='espera')esperas.total++;
    await p.hacer(cual.endsWith('deshace')?'rollback;':'commit;');const r2=await r2p;
    const r=[cual.endsWith('deshace')?'deshecha':resumen(r1),resumen(r2)];return alReves?r.reverse():r;
  }finally{await Promise.all([x.cerrar(),y.cerrar()])}
}
const ORDENES=['A primero','B primero','A deshace','B deshace','de golpe','de golpe','de golpe'];
const pareja=(que,montar,ver)=>caso(que,async()=>{for(const o of ORDENES){const s=await montar();const r=await orden(o,s.a,s.b);try{await ver(s,r,o)}catch(e){throw Error(o+' ['+r.join(' | ')+']: '+e.message.split('\n').slice(0,3).join(' '))}}});
const uno=q=>sql(q),cuantos=async(q,n,que)=>assert.equal(await uno(q),String(n),que);

// ============ Casas, carteles y cajas ============
const jefa=await uno(`select prueba.usuario('Jefa','jefa${randomUUID()}@prueba.test')`);await uno(`insert into public.administradores values('${jefa}')`);
async function kit({carteles=2,huecos=1}={}){
  const x=randomUUID().slice(0,8),lote=randomUUID();
  const t=await uno(`create temp table r(k text,v text);
    do $$ declare a uuid;b uuid;j jsonb; begin a:=prueba.usuario('Ana','ana${x}@prueba.test');b:=prueba.usuario('Ben','ben${x}@prueba.test');
      insert into r values('ana',a),('ben',b),('lua',prueba.mascota(a,'Lua')),('rex',prueba.mascota(b,'Rex'));grant all on r to public;
      perform prueba.como('${jefa}');perform public.admin_generar_lote_v2('${lote}','cartel',${carteles},'Lote');j:=public.admin_crear_cajas_v2(1,0,0,${huecos},null,true);
      perform prueba.servidor();insert into r values('clave',j->0->>'clave');insert into r select 'caja',id::text from public.cajas_v2 where huella=public.huella_clave_v2(j->0->>'clave');
      insert into r select 'c'||row_number() over(order by codigo),codigo from public.codigos_fisicos where lote_id='${lote}'; end $$;
    select json_object_agg(k,v) from r;`);
  return JSON.parse(t);
}
const activar=(k,quien,cartel,extra="'unica'")=>({como:k[quien],q:`select public.activar_cartel_v2('${k[cartel]}','${k.clave}',${extra});`});
const nueva=(k,id,n='Pueblo')=>`'nueva','${id}','${n}','Madrid',array['${k.lua}']::uuid[]`;
const coherente=async k=>{
  await cuantos(`select count(*) from public.piezas_caja_v2 p join public.codigos_fisicos f using(codigo) where p.caja_id='${k.caja}' and f.usuario_id is distinct from p.usuario_id`,0,'pieza y cartel, de la misma cuenta');
  await cuantos(`select count(*) from public.codigos_fisicos f where f.codigo in ('${k.c1}','${k.c2}') and f.activado_en is not null and f.revocado_en is null and not exists(select 1 from public.piezas_caja_v2 p where p.codigo=f.codigo)`,0,'ninguna activa sin caja');
  await cuantos(`select count(*) from public.codigos_fisicos f where f.casa_id is not null and not exists(select 1 from public.casas_v2 h where h.id=f.casa_id and h.propietario_id=f.usuario_id)`,0,'ninguna en una casa ajena');
  assert.ok(+await uno(`select public.huecos_caja_v2('${k.caja}','cartel')`)>=0,'no se pasa de la caja')};
const activos=k=>uno(`select count(*) from public.codigos_fisicos where codigo in ('${k.c1}','${k.c2}') and activado_en is not null and revocado_en is null`);
await pareja('dos cuentas, el mismo cartel',async()=>{const k=await kit({huecos:2});return {k,a:activar(k,'ana','c1'),b:activar(k,'ben','c1')}},async({k},r)=>{assert.equal(r.filter(x=>x==='activado').length,1);assert.equal(await activos(k),'1');await coherente(k)});
await pareja('misma clave, dos carteles, un solo hueco',async()=>{const k=await kit();return {k,a:activar(k,'ana','c1'),b:activar(k,'ben','c2')}},async({k},r)=>{assert.equal(r.filter(x=>x==='activado').length,1);assert.equal(await activos(k),'1');await coherente(k)});
await pareja('misma clave, dos carteles, dos huecos',async()=>{const k=await kit({huecos:2});return {k,a:activar(k,'ana','c1'),b:activar(k,'ana','c2',"'primera'")}},async({k},r)=>{assert.equal(r.filter(x=>x==='activado').length,r.includes('deshecha')?1:2);await coherente(k)});
await pareja('dos carteles para la misma casa nueva',async()=>{const k=await kit({huecos:2}),h=randomUUID();return {k,h,a:activar(k,'ana','c1',nueva(k,h)),b:activar(k,'ana','c2',nueva(k,h))}},async({k,h},r)=>{assert.ok(r.every(x=>['activado','deshecha'].includes(x)));await cuantos(`select count(*) from public.casas_v2 where propietario_id='${k.ana}'`,1);await coherente(k)});
const conCasa=async(o={})=>{const k=await kit({huecos:2,...o});k.h=randomUUID();await uno(`select prueba.como('${k.ana}');select public.anadir_casa_v2('${k.h}','Pueblo',array['${k.lua}']::uuid[],'Madrid')`);return k};
await pareja('activar en una casa mientras se elimina',async()=>{const k=await conCasa();return {k,a:activar(k,'ana','c1',`'casa','${k.h}'`),b:{como:k.ana,q:`select public.eliminar_casa_v2('${k.h}');`}}},async({k},r)=>{await coherente(k);
  const hay=await uno(`select count(*) from public.casas_v2 where id='${k.h}'`);if(r[0]==='activado')assert.equal(hay,'1','no se elimina con cartel');else await cuantos(`select count(*) from public.codigos_fisicos where codigo='${k.c1}' and activado_en is null`,1,'nada a medias')});
await pareja('asignar una casa mientras se elimina',async()=>{const k=await conCasa();await uno(`select prueba.como('${k.ana}');${activar(k,'ana','c1',"'primera'").q}`);return {k,a:{como:k.ana,q:`select public.asignar_cartel_casa_v2('${k.c1}','${k.h}');`},b:{como:k.ana,q:`select public.eliminar_casa_v2('${k.h}');`}}},async({k},r)=>{await coherente(k);assert.ok(r.every(x=>!x.startsWith('ERROR')||/CASA_CON_CARTEL|CASA_NO_VALIDA/.test(x)));assert.equal(await activos(k),'1')});
await pareja('retirar la caja mientras se activa',async()=>{const k=await kit({huecos:2});return {k,a:{como:jefa,q:`select public.admin_caja_v2('${k.caja}','retirar');`},b:activar(k,'ana','c1',nueva(k,randomUUID()))}},async({k},r,o)=>{if(o!=='A deshace')assert.equal(await activos(k),'0','ninguna funciona con la caja retirada');
  if(r[1]!=='activado')await cuantos(`select count(*) from public.casas_v2 where propietario_id='${k.ana}'`,0,'nada a medias')});
await pareja('volver a activar una pieza mientras otra ocupa su hueco',async()=>{const k=await kit();await uno(`select prueba.como('${k.ana}');${activar(k,'ana','c1').q}select prueba.como('${jefa}');select public.admin_cambiar_pieza_v2('${k.c1}','desactivar');`);return {k,a:{como:jefa,q:`select public.admin_cambiar_pieza_v2('${k.c1}','reactivar');`},b:activar(k,'ana','c2')}},async({k})=>{assert.equal(await activos(k),'1');await coherente(k)});
await pareja('volver a activar una pieza y cambiarla de casa',async()=>{const k=await conCasa();await uno(`select prueba.como('${k.ana}');${activar(k,'ana','c1',`'casa','${k.h}'`).q}select prueba.como('${jefa}');select public.admin_cambiar_pieza_v2('${k.c1}','desactivar');`);return {k,a:{como:jefa,q:`select public.admin_cambiar_pieza_v2('${k.c1}','reactivar');`},b:{como:k.ana,q:`select public.asignar_cartel_casa_v2('${k.c1}',null);`}}},async({k})=>{await coherente(k)});
await pareja('volver a activar una pieza y eliminar su casa',async()=>{const k=await conCasa();await uno(`select prueba.como('${k.ana}');${activar(k,'ana','c1',`'casa','${k.h}'`).q}select prueba.como('${jefa}');select public.admin_cambiar_pieza_v2('${k.c1}','desactivar');`);return {k,a:{como:jefa,q:`select public.admin_cambiar_pieza_v2('${k.c1}','reactivar');`},b:{como:k.ana,q:`select public.eliminar_casa_v2('${k.h}');`}}},async({k},r,o)=>{await coherente(k);
  await cuantos(`select count(*) from public.codigos_fisicos where codigo='${k.c1}' and casa_id is null and not casa_pendiente`,0,'si se quedó sin casa, lo dice')});
const casa=(k,n,id=randomUUID())=>({como:k.ana,q:`select public.anadir_casa_v2('${id}','${n}',array['${k.lua}']::uuid[],'Madrid');`});
await pareja('dos casas con el mismo nombre',async()=>{const k=await kit();return {k,a:casa(k,'Playa'),b:casa(k,'playa ')}},async({k},r)=>{await cuantos(`select count(*) from public.casas_v2 where propietario_id='${k.ana}'`,1);assert.ok(r.includes('deshecha')||r.includes('ERROR CASA_REPETIDA'))});
await pareja('cambiar el nombre de una casa por el de otra que se añade',async()=>{const k=await conCasa();return {k,a:{como:k.ana,q:`update public.casas_v2 set nombre='Playa' where id='${k.h}';`},b:casa(k,'Playa')}},async({k})=>{await cuantos(`select count(*)-count(distinct lower(nombre)) from public.casas_v2 where propietario_id='${k.ana}'`,0)});
await pareja('la primera casa y otra con el mismo nombre',async()=>{const k=await conCasa();return {k,a:{como:k.ana,q:`update public.propietarios set cartel_nombre='Playa' where id='${k.ana}';`},b:casa(k,'Playa')}},async({k})=>{await cuantos(`select count(*) from public.casas_v2 h join public.propietarios p on p.id=h.propietario_id and lower(p.cartel_nombre)=lower(h.nombre) where p.id='${k.ana}'`,0)});
await pareja('la quinta y la sexta casa',async()=>{const k=await conCasa();await uno(`select prueba.como('${k.ana}');${casa(k,'Dos').q}${casa(k,'Tres').q}`);return {k,a:casa(k,'Playa'),b:casa(k,'Monte')}},async({k},r)=>{await cuantos(`select count(*) from public.casas_v2 where propietario_id='${k.ana}'`,4);assert.ok(r.includes('deshecha')||r.includes('ERROR DEMASIADAS_CASAS'))});

// ============ Comunidad: topes y envíos ============
async function gente(n,{emails=true,mascotas=2}={}){
  await uno(`delete from public.alertas_comunidad;delete from public.comunidad_zonas;delete from public.comunidad_miembros;delete from public.suscripciones_push;`);
  const x=randomUUID().slice(0,8),k=JSON.parse(await uno(`create temp table r(k text,v text);do $$ declare u uuid; begin for i in 1..${mascotas} loop u:=prueba.usuario('D'||i,'d'||i||'${x}@prueba.test');insert into r values('d'||i,u),('m'||i,prueba.mascota(u,'Lua'||i));end loop;
    for i in 1..${n} loop u:=prueba.usuario('V'||i,'v'||i||'${x}@prueba.test');insert into r values('v'||i,u);insert into public.comunidad_miembros(usuario_id,por_email,por_movil) values(u,${emails},${!emails});insert into public.comunidad_zonas(usuario_id,nombre,latitud,longitud,radio_km) values(u,'Casa',40,-3-i*0.0001,10);
      if ${!emails} then insert into public.suscripciones_push(usuario_id,endpoint,p256dh,auth) values(u,'https://fcm.googleapis.com/'||u,'p','a');end if;end loop;
    update public.mascotas set modo_perdida=true,avisar_comunidad=true,busqueda_latitud=40,busqueda_longitud=-3 where id in (select v::uuid from r where k like 'm%');end $$;select json_object_agg(k,v) from r`));
  k.desde=await uno(`select perdida_desde from public.mascotas where id='${k.m1}'`);return k;
}
const ajuste=(c,v)=>uno(`update public.ajustes set valor=${v} where clave='${c}'`);
const srv=q=>({como:'servidor',q}),preparar=m=>srv(`select count(*) from public.preparar_alerta_comunidad_v2('${m}');`),apuntar=(ids,r)=>srv(`select public.resultado_alerta_comunidad_v2('{${ids}}','busqueda','${r}');`);
const ids=()=>uno(`select string_agg(id::text,',' order by id) from public.alertas_comunidad`);
const suma=r=>r.filter(x=>x!=='deshecha').reduce((a,x)=>a+ +x,0);
await pareja('última alerta del día de un miembro, dos búsquedas',async()=>{const k=await gente(1);await uno(`update public.comunidad_miembros set max_al_dia=1`);return {k,a:preparar(k.m1),b:preparar(k.m2)}},async(s,r)=>{assert.equal(suma(r),1);await cuantos('select count(*) from public.alertas_comunidad',1)});
await ajuste('comunidad_personas_por_busqueda',2);
await pareja('últimos sitios de una búsqueda, dos peticiones',async()=>{const k=await gente(5);return {k,a:preparar(k.m1),b:preparar(k.m1)}},async(s,r)=>{assert.equal(suma(r),2);await cuantos('select count(*) from public.alertas_comunidad',2)});
await ajuste('comunidad_personas_por_busqueda',1000);await ajuste('comunidad_emails_por_busqueda',1);
await pareja('último email permitido',async()=>{const k=await gente(3);return {k,a:preparar(k.m1),b:preparar(k.m1)}},async(s,r)=>{assert.equal(suma(r),1)});
await pareja('último email permitido, como reserva',async()=>{const k=await gente(2,{emails:false});await uno(`update public.comunidad_miembros set por_email=true;select public.preparar_alerta_comunidad_v2('${k.m1}')`);const [x,y]=(await ids()).split(',');return {k,a:srv(`select count(*) from public.reserva_comunidad_v2('{${x}}');`),b:srv(`select count(*) from public.reserva_comunidad_v2('{${y}}');`)}},async(s,r)=>{assert.equal(suma(r),1);await cuantos('select count(*) from public.alertas_comunidad where por_email',1)});
await ajuste('comunidad_emails_por_busqueda',200);
const pendientes=async n=>{const k=await gente(n);await uno(`select public.preparar_alerta_comunidad_v2('${k.m1}');update public.alertas_comunidad set envio_siguiente=now()-interval '1 second'`);return k};
const repetir=srv('select count(*) from public.reintentar_alerta_comunidad_v2();');
await pareja('dos procesos cogen lo mismo por repetir',async()=>({k:await pendientes(5),a:repetir,b:repetir}),async(s,r)=>{assert.equal(suma(r),5,'una vez cada una');await cuantos('select max(envio_intentos) from public.alertas_comunidad',2)});
await pareja('repetir mientras se apunta el resultado',async()=>{const k=await pendientes(5);return {k,a:apuntar(await ids(),'enviada'),b:repetir}},async(s,r)=>{await cuantos(`select count(*) from public.alertas_comunidad where envio=${r[0]==='deshecha'?"'pendiente'":"'enviada'"}`,5)});
await pareja('dos procesos separan el mismo lote',async()=>{const k=await pendientes(4);const l=(await ids()).split(',');const q=(x)=>srv(`select count(*) from public.separar_lote_comunidad_v2('{${x}}',0);`);return {k,a:q(l.slice(0,2)),b:q(l.slice(1,4))}},async(s,r)=>{assert.equal(suma(r),1,'solo uno');await cuantos('select count(distinct envio_lote) from public.alertas_comunidad',2)});
const terminar=k=>srv(`update public.mascotas set modo_perdida=false where id='${k.m1}';`),cerrar=k=>srv(`select count(*) from public.preparar_alerta_en_casa_v2('${k.m1}','${k.desde}');`);
const nadaVigente=async()=>cuantos(`select count(*) from public.alertas_comunidad where public.alerta_comunidad_vigente_v2(id,'busqueda')`,0,'nada que enviar');
await pareja('termina la búsqueda mientras se prepara',async()=>{const k=await gente(3);return {k,a:terminar(k),b:preparar(k.m1)}},async(s,r)=>{if(r[0]!=='deshecha')await nadaVigente()});
await pareja('cierre mientras se prepara la apertura',async()=>{const k=await gente(3);return {k,a:srv(`${terminar(k).q}${cerrar(k).q}`),b:preparar(k.m1)}},async({k},r)=>{if(r[0]!=='deshecha')await nadaVigente()});
await pareja('cierre mientras se apunta que salió',async()=>{const k=await gente(3,{emails:false});await uno(`select public.preparar_alerta_comunidad_v2('${k.m1}');${terminar(k).q}`);return {k,a:cerrar(k),b:apuntar(await ids(),'enviada')}},async(s,r)=>{if(!r.includes('deshecha'))await cuantos(`select count(*) from public.alertas_comunidad where envio='enviada' and cierre='pendiente'`,3,'quien la recibió, recibe también el cierre')});
await pareja('administración retira con envíos pendientes',async()=>{const k=await pendientes(3);return {k,a:{como:jefa,q:`select public.admin_moderar_busqueda_v2('${k.m1}','retirar');`},b:repetir}},async(s,r)=>{if(r[0]!=='deshecha')await nadaVigente()});
await pareja('retirar y restaurar a la vez',async()=>{const k=await gente(0);await uno(`update public.mascotas set difusion_bloqueada_en=now() where id='${k.m1}'`);const q=x=>({como:jefa,q:`select public.admin_moderar_busqueda_v2('${k.m1}','${x}','${k.desde}');`});return {k,a:q('retirar'),b:q('restaurar')}},async({k})=>{await cuantos(`select count(*) from public.mascotas where id='${k.m1}' and (difusion_bloqueada_en is null)<>(difusion_bloqueada_desde is null)`,0)});
await pareja('el punto se mueve durante el cálculo',async()=>{const k=await gente(4);return {k,a:srv(`update public.mascotas set busqueda_latitud=41 where id='${k.m1}';`),b:preparar(k.m1)}},async(s,r)=>{assert.ok(['0','4','deshecha'].includes(r[1]),'todas o ninguna, con un solo punto')});
await pareja('búsqueda nueva mientras se cierra la anterior',async()=>{const k=await gente(3,{emails:false});await uno(`select public.preparar_alerta_comunidad_v2('${k.m1}');update public.alertas_comunidad set envio='enviada';${terminar(k).q}`);return {k,a:cerrar(k),b:srv(`update public.mascotas set modo_perdida=true,avisar_comunidad=true,busqueda_latitud=40,busqueda_longitud=-3 where id='${k.m1}';`)}},async(s,r)=>{if(r[1]!=='deshecha')await cuantos(`select count(*) from public.alertas_comunidad where public.alerta_comunidad_vigente_v2(id,'en_casa')`,0,'el cierre antiguo ya no sale')});
await pareja('dos personas finalizan la misma búsqueda',async()=>{const k=await gente(0);await uno(`insert into public.mascota_propietarios(mascota_id,usuario_id) values('${k.m1}','${k.d2}');delete from public.avisos where mascota_id='${k.m1}';insert into public.avisos(propietario_id,mascota_id,tipo,creado_en) values('${k.d1}','${k.m1}','perdida',now()-interval '1 hour')`);const q=u=>({como:u,q:`select public.finalizar_busqueda_v2('${k.m1}',true,'${k.desde}');`});return {k,a:q(k.d1),b:q(k.d2)}},async({k},r)=>{assert.equal(r.filter(x=>x==='finalizada').length,1,'solo una la finaliza');await cuantos(`select count(*) from public.avisos where mascota_id='${k.m1}' and tipo='en_casa'`,1,'un solo aviso')});
// ============ Emergencias ============
async function emergencia({empezada=true}={}){
  const x=randomUUID().slice(0,8);
  return JSON.parse(await uno(`create temp table r(k text,v text);do $$ declare a uuid;l uuid;av uuid;p uuid;t text; begin a:=prueba.usuario('Ana','ea${x}@prueba.test');l:=prueba.mascota(a,'Lua');select codigo_tarjeta into t from public.propietarios where id=a;
      insert into r values('ana',a),('lua',l),('tarjeta',t);
      for i in 1..2 loop insert into public.personas_confianza(propietario_id,nombre,email,estado,aceptada_en,orden) values(a,'C'||i,'c'||i||'${x}@prueba.test','aceptada',now(),i) returning id into p;insert into r values('p'||i,p);insert into public.confianza_mascotas(persona_id,mascota_id) values(p,l) on conflict do nothing;end loop;
      insert into public.cartas_v2(mascota_id,texto,autor_id) values(l,'Carta',a);
      if ${empezada} then perform public.registrar_aviso_v2('accidente',t,gen_random_uuid(),'Caída');select id into av from public.avisos where propietario_id=a and tipo='accidente';
        update public.avisos_cadena set avisado_en=now()-interval '2 hours' where aviso_id=av;perform public.avanzar_cadena(av);insert into r values('aviso',av);insert into r select 't'||case persona_id when (select v::uuid from r where k='p1') then 1 else 2 end,token from public.avisos_cadena where aviso_id=av;end if;end $$;select json_object_agg(k,v) from r`));
}
const acepta=(k,i)=>({como:null,q:`select public.responder_alerta_mascotas('${k['t'+i]}','me_encargo',array['${k.lua}']::uuid[]);`});
const bien=k=>({como:k.ana,q:`select public.estoy_bien('${k.aviso}');`});
const carta=(k,i)=>uno(`select jsonb_array_length(public.leer_cartas_v2('${k['t'+i]}'))`);
await pareja('dos contactos aceptan a la vez la misma mascota',async()=>{const k=await emergencia();return {k,a:acepta(k,1),b:acepta(k,2)}},async({k})=>{assert.equal(+await carta(k,1)+ +await carta(k,2),1,'la carta la ve solo quien la cuida');await cuantos(`select count(*) from public.avisos where id='${k.aviso}' and resuelto_en is not null`,1)});
await pareja('aceptar mientras la emergencia termina',async()=>{const k=await emergencia();return {k,a:bien(k),b:acepta(k,1)}},async({k},r)=>{if(r[0]!=='deshecha'){assert.equal(await carta(k,1),'0');await cuantos(`select count(*) from public.avisos where id='${k.aviso}' and terminado_en is null`,0)}});
await pareja('aceptar mientras se retira el permiso',async()=>{const k=await emergencia();return {k,a:{como:'servidor',q:`delete from public.confianza_mascotas where persona_id='${k.p1}' and mascota_id='${k.lua}';`},b:acepta(k,1)}},async({k},r)=>{if(r[0]!=='deshecha')assert.equal(await carta(k,1),'0','sin permiso no hay carta')});
await pareja('uno renuncia y otro acepta',async()=>{const k=await emergencia();await uno(`select prueba.como(null);${acepta(k,1).q}`);return {k,a:{como:null,q:`select public.renunciar_ayuda_v2('${k.t1}',array['${k.lua}']::uuid[]);`},b:acepta(k,2)}},async({k},r)=>{if(r[0]!=='deshecha'&&!r[0].startsWith('ERROR'))assert.equal(await carta(k,1),'0');assert.ok(+await carta(k,1)+ +await carta(k,2)<=1)});
await pareja('dos personas escanean la tarjeta a la vez',async()=>{const k=await emergencia({empezada:false}),q=n=>({como:null,q:`select 1 from public.registrar_aviso_v2('accidente','${k.tarjeta}','${randomUUID()}','${n}');`});return {k,a:q('uno'),b:q('dos')}},async({k},r)=>{await cuantos(`select count(*) from public.avisos where propietario_id='${k.ana}' and tipo='accidente' and terminado_en is null`,1,'una sola emergencia');
  await cuantos(`select (select count(*) from public.avisos where propietario_id='${k.ana}')+(select count(*) from public.aportaciones_emergencia_v2 x join public.avisos a on a.id=x.aviso_id where a.propietario_id='${k.ana}')`,r.includes('deshecha')?1:2,'lo que dice cada persona queda guardado')});
await pareja('dos procesos reservan los mismos avisos',async()=>{const k=await emergencia();await uno('select public.planificar_pendientes_v2(200)');const q={como:'servidor',q:`select count(*) from public.reservar_entregas_v2(200) r join public.eventos_aviso_v2 e on e.id=r.evento_id where e.aviso_id='${k.aviso}';`};return {k,a:q,b:q,n:await uno(`select count(*) from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id where e.aviso_id='${k.aviso}' and t.estado='pendiente'`)}},async({k,n},r)=>{assert.ok(+n>0);if(r.includes('deshecha')&&suma(r)===0)await cuantos(`select count(*) from public.reservar_entregas_v2(200) r join public.eventos_aviso_v2 e on e.id=r.evento_id where e.aviso_id='${k.aviso}'`,n,'lo que se deshizo lo coge el siguiente');else assert.equal(suma(r),+n,'cada aviso, un solo proceso')});
console.log('      órdenes por pareja: '+ORDENES.length+' · veces que una conexión tuvo que esperar a la otra: '+esperas.total);
caso.fin('a-la-vez');process.exit(0);
