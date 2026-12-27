-- 72: contactos de confianza. Vínculo con su cuenta y permiso por mascota.
--   · Quien acepta solo con su email y ya tiene (o crea después) una cuenta confirmada con ese mismo
--     email queda unido a ella: ve las fichas que le confían y puede recibir notificaciones.
--   · Si un contacto deja de cuidar de una mascota, nadie puede volver a asignársela por su cuenta:
--     hay que pedírselo y tiene que aceptar. Puede decir que no, o que no se lo pidan más.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 71 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.fallos_prueba_v2(uuid)') is null then raise exception 'Aplica primero el SQL 71'; end if;
end $$;

-- ============ 1. Unir un contacto aceptado con su cuenta ============

-- Solo se compara la dirección tal cual, sin espacios ni mayúsculas. Nada de alias ni parecidos.
create or replace function public.huella_email_v2(p_email text) returns text
language sql immutable set search_path='' as $$
  select encode(extensions.digest(lower(btrim(p_email)),'sha256'),'hex') where nullif(btrim(p_email),'') is not null; $$;
revoke all on function public.huella_email_v2(text) from public,anon,authenticated;

-- Une una fila aceptada sin cuenta con la cuenta confirmada de esa misma dirección. No cambia el
-- estado, la fecha ni las mascotas, y nunca toca una fila que ya pertenece a una cuenta.
create or replace function public.vincular_contacto_v2(p_persona uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare v public.personas_confianza; v_usuario uuid;
begin
  select * into v from public.personas_confianza where id=p_persona for update;
  if not found or v.estado<>'aceptada' or v.usuario_id is not null or nullif(btrim(v.email),'') is null then return false; end if;
  select u.id into v_usuario from auth.users u
    where lower(btrim(u.email))=lower(btrim(v.email)) and u.email_confirmed_at is not null
      and not coalesce(u.is_anonymous,false) order by u.created_at,u.id limit 1;
  if v_usuario is null or v_usuario=v.propietario_id then return false; end if;
  if exists(select 1 from public.personas_confianza x where x.propietario_id=v.propietario_id and x.usuario_id=v_usuario) then return false; end if;
  update public.personas_confianza set usuario_id=v_usuario where id=v.id;
  update public.confianza_consentimientos_v2 set usuario_id=v_usuario where persona_id=v.id and usuario_id is null;
  return true;
exception when unique_violation then return false;   -- otra sesión lo ha unido a la vez
end $$;
revoke all on function public.vincular_contacto_v2(uuid) from public,anon,authenticated;

-- Todas las de una cuenta. Si alguien la tiene repetida como contacto, se une la que aceptó antes.
create or replace function public.vincular_contactos_de_v2(p_usuario uuid) returns integer
language plpgsql security definer set search_path='' as $$
declare v_id uuid; n integer:=0;
begin
  for v_id in select pc.id from public.personas_confianza pc join auth.users u on u.id=p_usuario
    where pc.usuario_id is null and pc.estado='aceptada' and u.email_confirmed_at is not null
      and not coalesce(u.is_anonymous,false) and lower(btrim(pc.email))=lower(btrim(u.email))
    order by pc.aceptada_en nulls last,pc.id
  loop
    if public.vincular_contacto_v2(v_id) then n:=n+1; end if;
  end loop;
  return n;
end $$;
revoke all on function public.vincular_contactos_de_v2(uuid) from public,anon,authenticated;

-- Al entrar en «Mi cuenta»: recoge lo que aceptó por email. Repetirlo no cambia nada.
create or replace function public.vincular_mis_contactos_v2() returns integer
language sql security definer set search_path='' as $$
  select case when (select auth.uid()) is null then 0 else public.vincular_contactos_de_v2((select auth.uid())) end; $$;
revoke all on function public.vincular_mis_contactos_v2() from public,anon;
grant execute on function public.vincular_mis_contactos_v2() to authenticated;

-- Al confirmar una cuenta o cambiar su email.
create or replace function public.unir_invitaciones_aceptadas() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.email_confirmed_at is not null and new.email is not null then
    perform public.vincular_contactos_de_v2(new.id);
  end if;
  return new;
exception when others then
  raise warning 'unir_invitaciones_aceptadas: %', sqlstate;   -- nunca impide entrar en la cuenta
  return new;
end $$;
revoke all on function public.unir_invitaciones_aceptadas() from public,anon,authenticated;
drop trigger if exists al_confirmar_cuenta_unir_invitaciones on auth.users;
create trigger al_confirmar_cuenta_unir_invitaciones after insert or update of email_confirmed_at,email on auth.users
  for each row execute function public.unir_invitaciones_aceptadas();

-- ============ 2. Permiso por mascota ============

-- Una fila por contacto y mascota, solo cuando ha habido una renuncia. confianza_mascotas sigue
-- siendo la única lista de permisos vigentes: aquí nunca se concede nada.
create table if not exists public.confianza_consentimientos_v2(
  id uuid primary key default gen_random_uuid(),
  propietario_id uuid not null references public.propietarios(id) on delete cascade,
  persona_id uuid not null,   -- sin referencia: la renuncia se recuerda aunque se quite el contacto
  mascota_id uuid not null references public.mascotas(id) on delete cascade,
  usuario_id uuid references auth.users(id) on delete cascade,
  huella_email text,
  estado text not null check(estado in ('renunciada','pendiente','rechazada','bloqueada','aceptada')),
  generacion integer not null default 0 check(generacion>=0),
  ambito text not null default 'mascota' check(ambito in ('mascota','todas')),
  cambiado_por uuid,
  cambiado_en timestamptz not null default now(),
  pedida_en timestamptz,
  unique(persona_id,mascota_id)
);
create index if not exists consentimientos_mascota_idx on public.confianza_consentimientos_v2(mascota_id);
create index if not exists consentimientos_usuario_idx on public.confianza_consentimientos_v2(usuario_id);
alter table public.confianza_consentimientos_v2 enable row level security;
revoke all on public.confianza_consentimientos_v2 from public,anon,authenticated;
-- Quien invita ve el estado, no la huella del email ni quién más ha renunciado.
grant select(id,propietario_id,persona_id,mascota_id,estado,generacion,cambiado_en,pedida_en) on public.confianza_consentimientos_v2 to authenticated;
drop policy if exists "Ver el permiso de mis contactos" on public.confianza_consentimientos_v2;
create policy "Ver el permiso de mis contactos" on public.confianza_consentimientos_v2 for select to authenticated
  using(propietario_id=(select auth.uid()));

-- Qué pasó, cuándo y quién lo hizo. Solo para atender una reclamación: no se lee desde la web.
create table if not exists public.confianza_historial_v2(
  id bigint generated always as identity primary key,
  propietario_id uuid not null references public.propietarios(id) on delete cascade,
  persona_id uuid not null,
  usuario_id uuid references auth.users(id) on delete cascade,
  mascota_id uuid not null references public.mascotas(id) on delete cascade,
  accion text not null check(accion in ('renuncia','solicitud','cancelada','aceptacion','rechazo','bloqueo')),
  ambito text not null default 'mascota',
  generacion integer not null default 0,
  actor_id uuid,
  creado_en timestamptz not null default now()
);
create index if not exists confianza_historial_idx on public.confianza_historial_v2(persona_id,mascota_id,creado_en);
alter table public.confianza_historial_v2 enable row level security;
revoke all on public.confianza_historial_v2 from public,anon,authenticated;

-- ¿Ha dejado esta persona de cuidar de esta mascota y no ha vuelto a aceptar? Vale para cualquiera
-- que comparta la mascota: si renunció con una persona, la otra tampoco se la asigna sin preguntar.
create or replace function public.falta_consentimiento_v2(p_persona uuid,p_mascota uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(
    (select c.estado<>'aceptada' from public.confianza_consentimientos_v2 c where c.persona_id=p_persona and c.mascota_id=p_mascota),
    exists(select 1 from public.personas_confianza pc join public.confianza_consentimientos_v2 c on c.mascota_id=p_mascota
      and c.estado<>'aceptada' and (c.usuario_id=pc.usuario_id or c.huella_email=public.huella_email_v2(pc.email))
      where pc.id=p_persona)); $$;
revoke all on function public.falta_consentimiento_v2(uuid,uuid) from public,anon,authenticated;

create or replace function public.exigir_consentimiento_v2() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_estado text;
begin
  -- Con la invitación pendiente no hace falta: al aceptarla verá de qué mascotas se trata.
  select estado into v_estado from public.personas_confianza where id=new.persona_id for share;
  if v_estado='aceptada' and public.falta_consentimiento_v2(new.persona_id,new.mascota_id) then
    raise exception 'CONTACTO_DEBE_ACEPTAR';
  end if;
  return new;
end $$;
revoke all on function public.exigir_consentimiento_v2() from public,anon,authenticated;
drop trigger if exists exigir_consentimiento_v2 on public.confianza_mascotas;
create trigger exigir_consentimiento_v2 before insert or update on public.confianza_mascotas
  for each row execute function public.exigir_consentimiento_v2();

create or replace function public.anotar_renuncia_v2(p_persona uuid,p_mascotas uuid[],p_ambito text) returns void
language plpgsql security definer set search_path='' as $$
declare pc public.personas_confianza;
begin
  select * into pc from public.personas_confianza where id=p_persona;
  if not found then return; end if;
  insert into public.confianza_consentimientos_v2(propietario_id,persona_id,mascota_id,usuario_id,huella_email,estado,ambito,cambiado_por)
    select pc.propietario_id,pc.id,m.id,pc.usuario_id,public.huella_email_v2(pc.email),'renunciada',p_ambito,pc.usuario_id
    from public.mascotas m where m.id=any(p_mascotas)
  on conflict(persona_id,mascota_id) do update set estado='renunciada',ambito=excluded.ambito,usuario_id=excluded.usuario_id,
    huella_email=excluded.huella_email,cambiado_por=excluded.cambiado_por,cambiado_en=now(),pedida_en=null;
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,ambito,generacion,actor_id)
    select c.propietario_id,c.persona_id,c.usuario_id,c.mascota_id,'renuncia',p_ambito,c.generacion,c.usuario_id
    from public.confianza_consentimientos_v2 c where c.persona_id=pc.id and c.mascota_id=any(p_mascotas);
end $$;
revoke all on function public.anotar_renuncia_v2(uuid,uuid[],text) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.dejar_de_cuidar(p_persona uuid, p_mascota uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pc public.personas_confianza;
  quitadas uuid[];
begin
  select * into pc from public.personas_confianza
  where id = p_persona and usuario_id = auth.uid() for update;
  if not found then
    raise exception 'NO_ERES_DE_CONFIANZA';
  end if;

  with fuera as (
    delete from public.confianza_mascotas
    where persona_id = pc.id and (p_mascota is null or mascota_id = p_mascota)
    returning mascota_id
  ) select array_agg(mascota_id) into quitadas from fuera;
  if quitadas is null then return; end if;   -- ya estaba hecho: no se repite el aviso
  perform public.anotar_renuncia_v2(pc.id, quitadas, case when p_mascota is null then 'todas' else 'mascota' end);
  perform public.anotar_baja_contacto_v2(pc.propietario_id, pc.nombre, quitadas, auth.uid());

  if not exists (select 1 from public.confianza_mascotas where persona_id = pc.id) then
    delete from public.personas_confianza where id = pc.id;
  end if;
end;
$function$;
revoke all on function public.dejar_de_cuidar(uuid,uuid) from public,anon;
grant execute on function public.dejar_de_cuidar(uuid,uuid) to authenticated;
-- Un contacto se va con dejar_de_cuidar, que avisa a la familia y deja constancia. No borrando la fila.
drop policy if exists "Quitar persona de confianza" on public.personas_confianza;
create policy "Quitar persona de confianza" on public.personas_confianza for delete to authenticated
  using(propietario_id=(select auth.uid()));

-- Al aceptar una invitación nueva se aceptan las mascotas que enseña, aunque antes hubiera renunciado.
create or replace function public.al_aceptar_contacto_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  with nuevas as (
    insert into public.confianza_consentimientos_v2(propietario_id,persona_id,mascota_id,usuario_id,huella_email,estado,cambiado_por)
      select new.propietario_id,new.id,cm.mascota_id,new.usuario_id,public.huella_email_v2(new.email),'aceptada',new.usuario_id
      from public.confianza_mascotas cm where cm.persona_id=new.id and public.falta_consentimiento_v2(new.id,cm.mascota_id)
    on conflict(persona_id,mascota_id) do update set estado='aceptada',cambiado_en=now(),pedida_en=null
    returning *)
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,generacion,actor_id)
    select propietario_id,persona_id,usuario_id,mascota_id,'aceptacion',generacion,usuario_id from nuevas;
  if new.usuario_id is null then perform public.vincular_contacto_v2(new.id); end if;
  return null;
end $$;
revoke all on function public.al_aceptar_contacto_v2() from public,anon,authenticated;
drop trigger if exists al_aceptar_contacto_v2 on public.personas_confianza;
create trigger al_aceptar_contacto_v2 after update of estado on public.personas_confianza
  for each row when (new.estado='aceptada' and old.estado<>'aceptada') execute function public.al_aceptar_contacto_v2();

-- Quien ya renunció con esta persona confirma desde su email que vuelve a aceptar: así nadie que
-- tenga el enlace, tampoco quien invita, puede aceptar en su nombre.
CREATE OR REPLACE FUNCTION public.aceptar_invitacion_sin_cuenta(p_codigo text, p_email text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_email text:=lower(trim(p_email)); v public.personas_confianza;
begin
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email)>120 then raise exception 'EMAIL_NO_VALIDO'; end if;
  select * into v from public.personas_confianza where codigo=p_codigo for update;
  if not found or v.estado<>'pendiente' then raise exception 'INVITACION_NO_VALIDA'; end if;
  if nullif(btrim(v.email),'') is not null then
    if lower(trim(v.email))<>v_email then raise exception 'INVITACION_EMAIL_DISTINTO'; end if;
  end if;
  if nullif(btrim(v.email),'') is not null and not exists(select 1 from public.confianza_consentimientos_v2 c
    where c.propietario_id=v.propietario_id and c.huella_email=public.huella_email_v2(v_email) and c.estado<>'aceptada') then
    update public.personas_confianza set estado='aceptada',aceptada_en=now(),email=v_email where id=v.id;
    return 'aceptada';
  end if;
  -- Repetir enseguida con la misma dirección no manda otro email.
  if exists(select 1 from public.confirmaciones_email_v2 c where c.persona_id=v.id and c.email=v_email
    and c.codigo_invitacion=v.codigo and c.creado_en>now()-interval '2 minutes') then return 'confirmar'; end if;
  if (select count(*) from public.confirmaciones_email_v2 c where c.persona_id=v.id and c.creado_en>now()-interval '24 hours')>=5
    then raise exception 'DEMASIADOS_EMAILS'; end if;
  insert into public.confirmaciones_email_v2(persona_id,email,codigo_invitacion) values(v.id,v_email,v.codigo);
  perform public.despertar_trabajador_v2();
  return 'confirmar';
end $function$;
revoke all on function public.aceptar_invitacion_sin_cuenta(text,text) from public;
grant execute on function public.aceptar_invitacion_sin_cuenta(text,text) to anon,authenticated;

-- Pedir a un contacto que vuelva a cuidar de una mascota. Hasta que acepte no ve nada ni cuenta como cobertura.
create or replace function public.pedir_consentimiento_v2(p_persona uuid,p_mascota uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); pc public.personas_confianza; c public.confianza_consentimientos_v2;
begin
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform 1 from public.mascotas where id=p_mascota for share;
  if not found or not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  select * into pc from public.personas_confianza where id=p_persona and propietario_id=yo for update;
  if not found or pc.estado<>'aceptada' then raise exception 'CONTACTO_NO_VALIDO'; end if;
  if exists(select 1 from public.confianza_mascotas where persona_id=pc.id and mascota_id=p_mascota) then
    return jsonb_build_object('estado','aceptada'); end if;
  if not public.falta_consentimiento_v2(pc.id,p_mascota) then raise exception 'CONSENTIMIENTO_NO_HACE_FALTA'; end if;
  select * into c from public.confianza_consentimientos_v2 where persona_id=pc.id and mascota_id=p_mascota for update;
  if c.estado='pendiente' then return jsonb_build_object('estado','pendiente'); end if;   -- ya se le ha pedido
  if c.estado='bloqueada' or exists(select 1 from public.confianza_consentimientos_v2 x where x.mascota_id=p_mascota and x.estado='bloqueada'
    and (x.usuario_id=pc.usuario_id or x.huella_email=public.huella_email_v2(pc.email))) then raise exception 'CONTACTO_NO_ADMITE_SOLICITUDES'; end if;
  -- Después de un «No, gracias», una semana. Y nunca más de tres veces en tres meses.
  if (c.estado='rechazada' and c.cambiado_en>now()-interval '7 days')
    or (select count(*) from public.confianza_historial_v2 h join public.personas_confianza p on p.id=h.persona_id
      where h.propietario_id=yo and h.mascota_id=p_mascota and h.accion='solicitud' and h.creado_en>now()-interval '90 days'
        and (h.persona_id=pc.id or p.usuario_id=pc.usuario_id))>=3 then raise exception 'DEMASIADAS_SOLICITUDES'; end if;
  insert into public.confianza_consentimientos_v2(propietario_id,persona_id,mascota_id,usuario_id,huella_email,estado,generacion,cambiado_por,pedida_en)
    values(yo,pc.id,p_mascota,pc.usuario_id,public.huella_email_v2(pc.email),'pendiente',1,yo,now())
  on conflict(persona_id,mascota_id) do update set estado='pendiente',generacion=public.confianza_consentimientos_v2.generacion+1,
    cambiado_por=yo,cambiado_en=now(),pedida_en=now(),usuario_id=excluded.usuario_id,huella_email=excluded.huella_email
  returning * into c;
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,generacion,actor_id)
    values(yo,pc.id,pc.usuario_id,p_mascota,'solicitud',c.generacion,yo);
  return jsonb_build_object('estado','pendiente');
end $$;
revoke all on function public.pedir_consentimiento_v2(uuid,uuid) from public,anon;
grant execute on function public.pedir_consentimiento_v2(uuid,uuid) to authenticated;

create or replace function public.cancelar_consentimiento_v2(p_persona uuid,p_mascota uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  with quitada as (
    update public.confianza_consentimientos_v2 set estado='renunciada',cambiado_por=auth.uid(),cambiado_en=now(),pedida_en=null
      where persona_id=p_persona and mascota_id=p_mascota and propietario_id=auth.uid() and estado='pendiente' returning *)
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,generacion,actor_id)
    select propietario_id,persona_id,usuario_id,mascota_id,'cancelada',generacion,auth.uid() from quitada;
end $$;
revoke all on function public.cancelar_consentimiento_v2(uuid,uuid) from public,anon;
grant execute on function public.cancelar_consentimiento_v2(uuid,uuid) to authenticated;

-- Lo que me piden: solo el nombre de quien pide y de la mascota. Nada de la ficha hasta aceptar.
create or replace function public.mis_solicitudes_confianza_v2()
returns table(id uuid,generacion integer,propietario text,mascota text,especie text,pedida_en timestamptz)
language sql stable security definer set search_path='' as $$
  select c.id,c.generacion,p.nombre,m.nombre,m.especie,c.pedida_en
  from public.confianza_consentimientos_v2 c
    join public.personas_confianza pc on pc.id=c.persona_id and pc.estado='aceptada' and pc.usuario_id=(select auth.uid())
    join public.propietarios p on p.id=c.propietario_id join public.mascotas m on m.id=c.mascota_id
  where c.estado='pendiente' and (m.propietario_id=c.propietario_id or exists(
    select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id))
  order by c.pedida_en,c.id; $$;
revoke all on function public.mis_solicitudes_confianza_v2() from public,anon;
grant execute on function public.mis_solicitudes_confianza_v2() to authenticated;

-- Responde la propia persona, desde su cuenta y a la solicitud que está viendo (generación): una
-- respuesta antigua no sirve para una solicitud nueva ni al revés.
create or replace function public.responder_solicitud_confianza_v2(p_id uuid,p_generacion integer,p_respuesta text) returns text
language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); c public.confianza_consentimientos_v2; pc public.personas_confianza; nuevo text;
begin
  nuevo:=case p_respuesta when 'acepto' then 'aceptada' when 'no' then 'rechazada' when 'nunca' then 'bloqueada' end;
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  if nuevo is null then raise exception 'RESPUESTA_NO_VALIDA'; end if;
  select * into c from public.confianza_consentimientos_v2 where id=p_id;
  if not found then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  perform 1 from public.mascotas where id=c.mascota_id for share;
  select * into pc from public.personas_confianza where id=c.persona_id and usuario_id=yo and estado='aceptada' for update;
  if not found then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  select * into c from public.confianza_consentimientos_v2 where id=p_id for update;
  if c.generacion=p_generacion and c.estado=nuevo then return nuevo; end if;   -- segundo toque
  if c.estado<>'pendiente' or c.generacion is distinct from p_generacion then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  -- Quien lo pidió tiene que seguir siendo de la familia de la mascota.
  if not exists(select 1 from public.mascotas m where m.id=c.mascota_id and (m.propietario_id=c.propietario_id or exists(
    select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id))) then raise exception 'SOLICITUD_YA_NO_VALE'; end if;
  update public.confianza_consentimientos_v2 set estado=nuevo,cambiado_por=yo,cambiado_en=now() where id=c.id;
  insert into public.confianza_historial_v2(propietario_id,persona_id,usuario_id,mascota_id,accion,generacion,actor_id)
    values(c.propietario_id,c.persona_id,yo,c.mascota_id,case nuevo when 'aceptada' then 'aceptacion' when 'rechazada' then 'rechazo' else 'bloqueo' end,c.generacion,yo);
  if nuevo='aceptada' then
    insert into public.confianza_mascotas(persona_id,mascota_id) values(c.persona_id,c.mascota_id) on conflict do nothing;
  end if;
  return nuevo;
end $$;
revoke all on function public.responder_solicitud_confianza_v2(uuid,integer,text) from public,anon;
grant execute on function public.responder_solicitud_confianza_v2(uuid,integer,text) to authenticated;

-- «Ya no puede cuidar de…» solo se da por resuelta con un contacto que ha aceptado, no con uno invitado.
CREATE OR REPLACE FUNCTION public.limpiar_alertas_v2(solo uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
  delete from public.avisos a using public.propietarios d
  where d.id=a.propietario_id and (solo is null or d.id=solo) and (
    a.eliminada_en<now()-interval '8 days'
    or (a.eliminada_en is null
      and not (a.tipo='accidente' and a.terminado_en is null)
      and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida)
      and (coalesce(a.terminado_en,a.creado_en)<now()-interval '12 months'
        or (coalesce(a.terminado_en,a.creado_en)<now()-make_interval(months=>d.alertas_meses::int)
          and (a.tipo='accidente'
            or (a.tipo='encontrada' and exists(select 1 from public.avisos b where b.mascota_id=a.mascota_id
              and b.tipo in ('en_casa','busqueda_quitada') and b.creado_en>a.creado_en))
            or exists(select 1 from public.avisos_personales x where x.aviso_id=a.id and x.usuario_id=d.id and x.oculto)
            or (a.tipo<>'confianza_baja' and (a.leido or exists(
              select 1 from public.avisos_personales x where x.aviso_id=a.id and x.usuario_id=d.id and x.leido)))
            -- «Ya no puede cuidar de…»: cuando cada mascota tiene a alguien elegido después
            or (a.tipo='confianza_baja' and not exists(
              select 1 from public.mascotas m where m.propietario_id=d.id
                and (m.id=a.mascota_id or (a.mascota_id is null and m.nombre=any(string_to_array(a.lugar,', '))))
                and not exists(select 1 from public.confianza_mascotas c
                  join public.personas_confianza p on p.id=c.persona_id and p.estado='aceptada'
                  where c.mascota_id=m.id and greatest(c.creado_en,p.aceptada_en)>a.creado_en))))))));
  get diagnostics n=row_count;
  return n;
end $function$;
revoke all on function public.limpiar_alertas_v2(uuid) from public,anon,authenticated;

commit;
