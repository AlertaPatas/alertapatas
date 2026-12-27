-- 80 · Saber qué correos llegan al buzón y cuáles no.
--   · El servicio de envío avisa de cada correo entregado, rechazado o marcado como no deseado.
--   · Si el correo de un contacto no funciona, deja de contar como forma de avisarle y su titular lo ve.
--   · En una emergencia, si el correo de un contacto es rechazado y no tiene otra vía, se avisa ya al siguiente.
--   · No guarda direcciones, asuntos ni textos: solo la huella de los correos que fallan y cantidades por día.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 79 y ANTES de desplegar «estado-correos». Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.huella_email_v2(text)') is null or to_regprocedure('public.admin_camino_v2()') is null
    or to_regprocedure('public.avanzar_cadena(uuid)') is null then raise exception 'Faltan SQL anteriores (72 a 79)'; end if;
end $$;

create table if not exists public.correos_rotos_v2(huella text primary key, motivo text not null check(motivo in ('rechazado','no_deseado')), desde timestamptz not null);
create table if not exists public.correos_dia_v2(dia date not null, tipo text not null check(tipo in ('entregado','rechazado','no_deseado')), total integer not null default 0, primary key(dia,tipo));
create table if not exists public.correos_eventos_v2(id text primary key check(char_length(id) between 1 and 100), recibido_en timestamptz not null default now());
alter table public.correos_rotos_v2 enable row level security; alter table public.correos_dia_v2 enable row level security; alter table public.correos_eventos_v2 enable row level security;
revoke all on public.correos_rotos_v2,public.correos_dia_v2,public.correos_eventos_v2 from public,anon,authenticated;

create or replace function public.email_de_contacto_v2(p_persona uuid) returns text
language sql stable security definer set search_path='' as $$
  select case when p.usuario_id is null then p.email else (select u.email from auth.users u where u.id=p.usuario_id and u.email_confirmed_at is not null) end
  from public.personas_confianza p where p.id=p_persona; $$;

-- La llama «estado-correos», que antes comprueba la firma. true = era un aviso nuevo.
create or replace function public.registrar_estado_correo_v2(p_evento text,p_tipo text,p_emails text[],p_cuando timestamptz) returns boolean
language plpgsql security definer set search_path='' as $$
declare h text; c record;
begin
  if p_tipo is null or p_tipo not in ('entregado','rechazado','no_deseado') or p_cuando is null or cardinality(p_emails)>50 then raise exception 'AVISO_NO_VALIDO'; end if;
  insert into public.correos_eventos_v2(id) values(p_evento) on conflict do nothing;
  if not found then return false; end if;
  delete from public.correos_eventos_v2 where recibido_en<now()-interval '30 days';
  insert into public.correos_dia_v2 as d(dia,tipo,total) values((p_cuando at time zone 'Europe/Madrid')::date,p_tipo,1)
    on conflict(dia,tipo) do update set total=d.total+1;
  for h in select distinct public.huella_email_v2(e) from unnest(p_emails) e where public.huella_email_v2(e) is not null loop
    if p_tipo='entregado' then
      delete from public.correos_rotos_v2 where huella=h and desde<p_cuando;
      continue;
    end if;
    insert into public.correos_rotos_v2 as r(huella,motivo,desde) values(h,p_tipo,p_cuando)
      on conflict(huella) do update set motivo=excluded.motivo,desde=greatest(r.desde,excluded.desde);
    -- «No deseado» quiere decir que ese correo sí llegó: no se da el turno por perdido.
    continue when p_tipo<>'rechazado';
    for c in select x.id,x.aviso_id from public.avisos_cadena x join public.avisos a on a.id=x.aviso_id
      where a.tipo='accidente' and a.terminado_en is null and a.resuelto_en is null and a.creado_en>now()-interval '72 hours'
        and x.respuesta is null and x.sin_entrega_en is null and x.avisado_en<=p_cuando and public.huella_email_v2(public.email_de_contacto_v2(x.persona_id))=h order by x.aviso_id
    loop
      update public.entregas_aviso_v2 t set estado='fallida',motivo='rechazo',actualizado_en=now()
        from public.eventos_aviso_v2 e where e.id=t.evento_id and e.cadena_id=c.id and t.canal='email' and t.estado='aceptada';
      if found and not exists(select 1 from public.entregas_aviso_v2 t join public.eventos_aviso_v2 e on e.id=t.evento_id
        where e.cadena_id=c.id and t.estado not in ('fallida','omitida')) then
        update public.avisos_cadena set sin_entrega_en=now() where id=c.id and respuesta is null;
        perform public.avanzar_cadena(c.aviso_id);
      end if;
    end loop;
  end loop;
  return true;
end $$;

create or replace function public.canales_contactos_v2()
returns table(persona_id uuid, email boolean, movil boolean) language sql stable security definer set search_path = '' as $$
  select p.id,
    nullif(btrim(public.email_de_contacto_v2(p.id)),'') is not null
      and not exists(select 1 from public.correos_rotos_v2 r where r.huella=public.huella_email_v2(public.email_de_contacto_v2(p.id))),
    p.usuario_id is not null and exists(select 1 from public.suscripciones_push s where s.usuario_id=p.usuario_id)
  from public.personas_confianza p where p.propietario_id=(select auth.uid()) and p.estado='aceptada'; $$;

create or replace function public.admin_estado_correos_v2() returns table(tipo text,total bigint)
language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'NO_AUTORIZADO'; end if;
  return query select d.tipo,sum(d.total)::bigint from public.correos_dia_v2 d where d.dia>current_date-7 group by 1 order by 1;
end $$;

revoke all on function public.email_de_contacto_v2(uuid),public.registrar_estado_correo_v2(text,text,text[],timestamptz),public.canales_contactos_v2(),public.admin_estado_correos_v2() from public,anon,authenticated;
grant execute on function public.registrar_estado_correo_v2(text,text,text[],timestamptz) to service_role;
grant execute on function public.canales_contactos_v2(),public.admin_estado_correos_v2() to authenticated;
commit;
-- Para volver atrás: quitar el aviso en el servicio de envío y repetir canales_contactos_v2 del SQL 68. Las tablas pueden quedarse.
