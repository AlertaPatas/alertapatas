-- 85: cada correo con su aviso, notificaciones que no retroceden y saber a quién no hemos podido avisar.
--   · Cada correo enviado guarda el número que le da el servicio de envío. Un rechazo solo afecta a ESE envío:
--     antes podía dar por fallido otro aviso para la misma dirección.
--   · La salud de una dirección no retrocede: un rechazo antiguo que llega tarde ya no pisa una entrega posterior.
--   · Cada notificación lleva su versión: la apertura de una alerta que llega tarde no tapa su cierre.
--   · El resumen de envíos dice a qué persona no hemos podido avisar por ninguna vía.
--   · Finalizar una búsqueda y avisar de que ha terminado van juntos: si se corta la conexión, o las dos cosas o ninguna.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 84 y ANTES de redesplegar «procesar-avisos» y «estado-correos». Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.rechazar_invitacion_v2(text)') is null or to_regclass('public.correos_rotos_v2') is null then raise exception 'Aplica primero los SQL 80 a 84'; end if;
end $$;

-- ============ 1. Cada correo, con su entrega ============
-- Sin entrega: el aviso del servicio ha llegado antes de que se anotara el envío, o es otro correo (cuentas, Comunidad).
create table if not exists public.correos_envios_v2(
  proveedor text primary key check(char_length(proveedor) between 1 and 100),
  entrega_id uuid references public.entregas_aviso_v2(id) on delete cascade,
  estado text check(estado in ('entregado','rechazado')), estado_en timestamptz,
  creado_en timestamptz not null default now()
);
create index if not exists correos_envios_entrega_idx on public.correos_envios_v2(entrega_id) where entrega_id is not null;
create index if not exists correos_envios_creado_idx on public.correos_envios_v2(creado_en);
-- Lo último que se sabe de cada dirección (solo su huella). «correos_rotos_v2» sale de aquí.
create table if not exists public.correos_salud_v2(huella text primary key, tipo text not null check(tipo in ('entregado','rechazado','no_deseado')), cuando timestamptz not null);
alter table public.correos_envios_v2 enable row level security; alter table public.correos_salud_v2 enable row level security;
revoke all on public.correos_envios_v2,public.correos_salud_v2 from public,anon,authenticated;
insert into public.correos_salud_v2(huella,tipo,cuando) select huella,motivo,desde from public.correos_rotos_v2 on conflict do nothing;

-- Un correo rechazado: su entrega falla y, si a esa persona no le queda otra vía, la emergencia sigue con la siguiente.
create or replace function public.aplicar_rechazo_envio_v2(p_proveedor text) returns void
language plpgsql security definer set search_path='' as $$
declare t public.entregas_aviso_v2; c public.avisos_cadena;
begin
  select x.* into t from public.correos_envios_v2 s join public.entregas_aviso_v2 x on x.id=s.entrega_id
    where s.proveedor=p_proveedor and s.estado='rechazado' and x.estado='aceptada' and x.canal='email' for update of x;
  if not found then return; end if;
  -- El mismo aviso salió dos veces y el otro correo puede haber llegado
  if exists(select 1 from public.correos_envios_v2 s where s.entrega_id=t.id and s.proveedor<>p_proveedor and s.estado is distinct from 'rechazado') then return; end if;
  update public.entregas_aviso_v2 set estado='fallida',motivo='rechazo',actualizado_en=now() where id=t.id;
  select x.* into c from public.eventos_aviso_v2 e join public.avisos_cadena x on x.id=e.cadena_id join public.avisos a on a.id=x.aviso_id
    where e.id=t.evento_id and a.tipo='accidente' and a.terminado_en is null and a.resuelto_en is null and a.creado_en>now()-interval '72 hours'
      and x.respuesta is null and x.sin_entrega_en is null;
  if not found or exists(select 1 from public.entregas_aviso_v2 x where x.evento_id=t.evento_id and x.estado not in ('fallida','omitida')) then return; end if;
  update public.avisos_cadena set sin_entrega_en=now() where id=c.id and respuesta is null and sin_entrega_en is null;
  perform public.avanzar_cadena(c.aviso_id);
end $$;

-- Como finalizar_entrega_v2, con el número del correo. Se anota aunque la reserva haya caducado: el correo ya salió.
create or replace function public.terminar_envio_v2(p_id uuid,p_lease uuid,p_resultado text,p_motivo text default null,p_proveedor text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare hecho boolean;
begin
  if p_proveedor is not null and p_resultado='aceptada' and exists(select 1 from public.entregas_aviso_v2 where id=p_id and canal='email') then
    insert into public.correos_envios_v2(proveedor,entrega_id) values(p_proveedor,p_id)
      on conflict(proveedor) do update set entrega_id=excluded.entrega_id where public.correos_envios_v2.entrega_id is null;
  end if;
  hecho:=public.finalizar_entrega_v2(p_id,p_lease,p_resultado,p_motivo);
  if p_proveedor is not null then perform public.aplicar_rechazo_envio_v2(p_proveedor); end if;   -- el rechazo pudo llegar antes
  return hecho;
end $$;

-- La llama «estado-correos», que antes comprueba la firma. true = era un aviso nuevo.
drop function if exists public.registrar_estado_correo_v2(text,text,text[],timestamptz);
create or replace function public.registrar_estado_correo_v2(p_evento text,p_tipo text,p_emails text[],p_cuando timestamptz,p_proveedor text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare h text;
begin
  if p_tipo is null or p_tipo not in ('entregado','rechazado','no_deseado') or p_cuando is null or cardinality(p_emails)>50 then raise exception 'AVISO_NO_VALIDO'; end if;
  insert into public.correos_eventos_v2(id) values(p_evento) on conflict do nothing;
  if not found then return false; end if;
  delete from public.correos_eventos_v2 where recibido_en<now()-interval '30 days';
  delete from public.correos_envios_v2 where creado_en<now()-interval '30 days';
  delete from public.correos_salud_v2 where tipo='entregado' and cuando<now()-interval '30 days';
  insert into public.correos_dia_v2 as d(dia,tipo,total) values((p_cuando at time zone 'Europe/Madrid')::date,p_tipo,1)
    on conflict(dia,tipo) do update set total=d.total+1;

  -- Este correo en concreto. «No deseado» quiere decir que sí llegó.
  if p_proveedor is not null and p_tipo<>'no_deseado' then
    insert into public.correos_envios_v2 as s(proveedor,estado,estado_en) values(p_proveedor,p_tipo,p_cuando)
      on conflict(proveedor) do update set estado=excluded.estado,estado_en=excluded.estado_en
        where s.estado_en is null or s.estado_en<excluded.estado_en or (s.estado_en=excluded.estado_en and excluded.estado='rechazado');
    if p_tipo='rechazado' then perform public.aplicar_rechazo_envio_v2(p_proveedor); end if;
  end if;

  -- La dirección: solo cuenta lo último que pasó. Algo de hace más de 30 días ya no dice nada.
  if p_cuando>=now()-interval '30 days' then
    for h in select distinct x from (select public.huella_email_v2(e) x from unnest(p_emails) e) y where x is not null order by x loop
      insert into public.correos_salud_v2 as s(huella,tipo,cuando) values(h,p_tipo,p_cuando)
        on conflict(huella) do update set tipo=excluded.tipo,cuando=excluded.cuando
          where s.cuando<excluded.cuando or (s.cuando=excluded.cuando and s.tipo='entregado');
      continue when not found;
      if p_tipo='entregado' then delete from public.correos_rotos_v2 where huella=h;
      else insert into public.correos_rotos_v2(huella,motivo,desde) values(h,p_tipo,p_cuando)
        on conflict(huella) do update set motivo=excluded.motivo,desde=excluded.desde; end if;
    end loop;
  end if;
  return true;
end $$;

-- ============ 2. Notificaciones que no retroceden ============
-- La hora real de cada paso, no la del principio de su operación: así su orden es siempre el de verdad.
alter table public.eventos_aviso_v2 alter column creado_en set default clock_timestamp();

-- El contexto de siempre y lo que necesita la notificación. Un «se ha perdido» atrasado no sale si ya no se busca.
create or replace function public.contexto_envio_v2(p_entrega uuid,p_lease uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c jsonb; e public.eventos_aviso_v2; a public.avisos;
begin
  c:=public.contexto_entrega_v2(p_entrega,p_lease);
  if c is null then return null; end if;
  select x.* into e from public.eventos_aviso_v2 x join public.entregas_aviso_v2 t on t.evento_id=x.id where t.id=p_entrega;
  select * into a from public.avisos where id=e.aviso_id;
  if a.tipo='perdida' and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida and m.perdida_desde<=a.creado_en+interval '1 minute') then return null; end if;
  return c||jsonb_build_object(
    -- Lo de una misma búsqueda va junto, aunque «se ha perdido» y «ya está en casa» sean alertas distintas
    'grupo',case when a.tipo in ('perdida','en_casa','busqueda_quitada') then 'busqueda-'||a.mascota_id else 'aviso-'||a.id end,
    'version',floor(extract(epoch from e.creado_en)*1000)::bigint,
    'segundos',greatest(60,least(case when a.es_prueba then 3600 else 86400 end,floor(extract(epoch from e.caduca_en-now()))))::integer);
end $$;

-- ============ 3. A quién no hemos podido avisar ============
create or replace function public.resumen_personas_aviso_v2(p_aviso uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  with propio as (select a.id from public.avisos a where a.id=p_aviso and a.propietario_id=(select auth.uid())),
  eventos as (
    select e.* from public.eventos_aviso_v2 e join propio p on p.id=e.aviso_id where e.planificado_en is not null
  ), vias as (
    select coalesce(t.persona_id::text,t.destinatario) clave,t.persona_id,t.alcance,e.creado_en,
      bool_or(t.estado='aceptada') ok,
      bool_or(t.estado in ('pendiente','reintento','en_proceso') and e.caduca_en>now()) espera,
      bool_or(t.estado='reintento' and t.intentos>=3 and e.caduca_en>now()) retraso,
      bool_or(t.estado='fallida' or (t.estado in ('pendiente','reintento','en_proceso') and e.caduca_en<=now())) fallo
    from eventos e join public.entregas_aviso_v2 t on t.evento_id=e.id where t.alcance<>'propietario'
    group by e.id,e.creado_en,t.destinatario,t.persona_id,t.alcance
    union all   -- le tocaba y no tiene email ni móvil con notificaciones
    select c.persona_id::text,c.persona_id,'contacto',e.creado_en,false,false,false,true
    from eventos e join public.avisos_cadena c on c.id=e.cadena_id
    where e.tipo='paso' and not exists(select 1 from public.entregas_aviso_v2 t where t.evento_id=e.id)
  ), ultimas as (
    select distinct on (clave) * from vias where ok or espera or fallo order by clave,creado_en desc
  )
  select case when exists(select 1 from propio) then coalesce((select jsonb_agg(jsonb_build_object(
      -- El nombre, solo de los contactos de esta cuenta
      'nombre',(select p.nombre from public.personas_confianza p where p.id=u.persona_id and p.propietario_id=(select auth.uid())),
      'comparte',u.alcance='copropietario',
      'estado',case when u.ok then 'enviado' when u.espera then case when u.retraso then 'retraso' else 'en_curso' end else 'sin_aviso' end) order by u.creado_en)
    from ultimas u
    -- Si ya ha contestado, le llegó por otro lado
    where u.ok or not exists(select 1 from public.avisos_cadena c where c.aviso_id=p_aviso and c.persona_id=u.persona_id and c.respuesta is not null)),'[]'::jsonb) end; $$;

revoke all on function public.aplicar_rechazo_envio_v2(text),public.terminar_envio_v2(uuid,uuid,text,text,text),public.registrar_estado_correo_v2(text,text,text[],timestamptz,text),
  public.contexto_envio_v2(uuid,uuid),public.resumen_personas_aviso_v2(uuid) from public,anon,authenticated;
grant execute on function public.terminar_envio_v2(uuid,uuid,text,text,text),public.registrar_estado_correo_v2(text,text,text[],timestamptz,text),public.contexto_envio_v2(uuid,uuid) to service_role;
grant execute on function public.resumen_personas_aviso_v2(uuid) to authenticated;

-- ============ 4. Finalizar una búsqueda y decirlo, a la vez ============
-- Antes eran dos peticiones: si la conexión se cortaba entre ellas, los contactos seguían buscando a una mascota que ya estaba en casa.
-- p_desde es la búsqueda que se ve en pantalla: si ya hay otra en marcha, no se toca. Repetirla no avisa dos veces.
create or replace function public.finalizar_busqueda_v2(p_mascota uuid,p_volvio boolean,p_desde timestamptz default null) returns text
language plpgsql security definer set search_path='' as $$
declare m public.mascotas;
begin
  if p_mascota is null or p_volvio is null then raise exception 'NO_ES_TU_MASCOTA'; end if;
  select * into m from public.mascotas where id=p_mascota for update;
  if not found or not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if m.modo_perdida then
    if p_desde is not null and m.perdida_desde is distinct from p_desde then return 'otra'; end if;
    update public.mascotas set modo_perdida=false where id=p_mascota;
  elsif coalesce((select a.tipo<>'perdida' from public.avisos a where a.mascota_id=p_mascota
      and a.tipo in ('perdida','en_casa','busqueda_quitada') order by a.creado_en desc,a.tipo='perdida' limit 1),true) then
    return 'ya_estaba';
  end if;
  perform public.registrar_fin_busqueda(p_mascota,p_volvio);
  return 'finalizada';
end $$;
revoke all on function public.finalizar_busqueda_v2(uuid,boolean,timestamptz) from public,anon;
grant execute on function public.finalizar_busqueda_v2(uuid,boolean,timestamptz) to authenticated;
commit;

-- Para volver atrás: redesplegar las funciones anteriores y repetir registrar_estado_correo_v2 del SQL 80. Las tablas pueden quedarse.
