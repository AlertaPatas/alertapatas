-- 74: compartir una mascota con más seguridad.
--   · Invitación a un correo concreto: solo la acepta la cuenta con ese correo confirmado. Se le avisa
--     por email y dentro de su cuenta. El enlace libre de siempre sigue funcionando.
--   · Una invitación usada, caducada o anulada se distingue, sin enseñar nombres a quien no toca.
--   · Al retirar un acceso se avisa a esa persona y a los contactos que dejan de cuidar por ella.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 73 y ANTES de redesplegar «procesar-avisos». Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.rectificar_respuesta_v2(text,uuid[])') is null then raise exception 'Aplica primero el SQL 73'; end if;
end $$;

-- ============ 1. Invitaciones ============
alter table public.invitaciones_propietario
  add column if not exists para_huella text,          -- correo invitado, solo su huella
  add column if not exists para_pista text,           -- «b•••@p•••.com», para reconocerlo
  add column if not exists enviada_en timestamptz,
  add column if not exists anulada_en timestamptz,
  add column if not exists rechazada_en timestamptz;
create index if not exists invitaciones_propietario_huella_idx on public.invitaciones_propietario(para_huella) where para_huella is not null;

-- La web solo lista las que siguen valiendo.
alter policy "Ver invitaciones del titular" on public.invitaciones_propietario
  using (public.soy_titular_mascota_v2(mascota_id) and anulada_en is null and rechazada_en is null);

create or replace function public.pista_email_v2(p_email text) returns text
language sql immutable set search_path='' as $$
  select left(e,1)||'•••@'||left(split_part(e,'@',2),1)||'•••'||coalesce(substring(split_part(e,'@',2) from '\.[^.]+$'),'')
  from (select lower(btrim(p_email)) e) x; $$;

-- ============ 2. Emails y novedades de la cuenta ============
create table if not exists public.correos_cuenta_v2(
  id uuid primary key default gen_random_uuid(),
  clase text not null check(clase in ('invitacion_propietario','acceso_retirado','contacto_retirado')),
  usuario_id uuid references public.propietarios(id) on delete cascade,   -- a quien tiene cuenta, su correo actual
  email text check(char_length(email)<=120),                              -- a quien no, este; se borra al enviarlo
  codigo text references public.invitaciones_propietario(codigo) on delete cascade,
  mascota text,
  estado text not null default 'pendiente' check(estado in ('pendiente','aceptada','fallida','omitida')),
  intentos integer not null default 0,
  creado_en timestamptz not null default now(),
  siguiente_en timestamptz not null default now(),
  caduca_en timestamptz not null default now()+interval '2 days'
);
create index if not exists correos_cuenta_cola_idx on public.correos_cuenta_v2(siguiente_en) where estado='pendiente';
create index if not exists correos_cuenta_usuario_idx on public.correos_cuenta_v2(usuario_id);
create index if not exists correos_cuenta_codigo_idx on public.correos_cuenta_v2(codigo);
alter table public.correos_cuenta_v2 enable row level security;
revoke all on public.correos_cuenta_v2 from public,anon,authenticated;

create table if not exists public.novedades_cuenta_v2(
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.propietarios(id) on delete cascade,
  clase text not null check(clase in ('acceso_retirado','contacto_retirado','copropietario_nuevo','copropietario_fuera')),
  mascota text not null, persona text,
  creado_en timestamptz not null default now(), vista_en timestamptz
);
create index if not exists novedades_cuenta_idx on public.novedades_cuenta_v2(usuario_id,creado_en desc) where vista_en is null;
alter table public.novedades_cuenta_v2 enable row level security;
revoke all on public.novedades_cuenta_v2 from public,anon,authenticated;

create or replace function public.mis_novedades_v2() returns table(id uuid,clase text,mascota text,persona text,creado_en timestamptz)
language sql stable security definer set search_path='' as $$
  select n.id,n.clase,n.mascota,n.persona,n.creado_en from public.novedades_cuenta_v2 n
  where n.usuario_id=(select auth.uid()) and n.vista_en is null and n.creado_en>now()-interval '60 days'
  order by n.creado_en desc limit 20; $$;
create or replace function public.ver_novedad_v2(p_id uuid) returns void
language sql security definer set search_path='' as $$
  update public.novedades_cuenta_v2 set vista_en=now() where id=p_id and usuario_id=(select auth.uid()) and vista_en is null; $$;

-- ============ 3. Invitar, ver, aceptar, rechazar y anular ============
create or replace function public.invitar_propietario_v2(p_mascota uuid,p_email text) returns text
language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); v_email text:=lower(btrim(p_email)); h text; c text; envio timestamptz;
begin
  perform 1 from public.mascotas where id=p_mascota and propietario_id=yo for update;
  if not found or yo is null then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if not exists(select 1 from auth.users where id=yo and email_confirmed_at is not null and not coalesce(is_anonymous,false))
    then raise exception 'EMAIL_NO_CONFIRMADO'; end if;
  if v_email is null or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email)>120 then raise exception 'EMAIL_NO_VALIDO'; end if;
  if exists(select 1 from auth.users where id=yo and lower(btrim(email))=v_email) then raise exception 'INVITACION_PROPIA'; end if;
  h:=public.huella_email_v2(v_email);
  perform pg_advisory_xact_lock(hashtextextended('invitar'||yo::text,0));
  -- La que sigue valiendo se aprovecha; en el mismo día no se manda otro email.
  select codigo,enviada_en into c,envio from public.invitaciones_propietario
    where mascota_id=p_mascota and invitado_por=yo and para_huella=h and aceptada_en is null and anulada_en is null
      and rechazada_en is null and creado_en>now()-interval '6 days' order by creado_en desc limit 1;
  if c is not null and envio>now()-interval '24 hours' then return c; end if;
  -- Ni demasiadas al día ni insistir a la misma persona.
  if (select count(*) from public.correos_cuenta_v2 k join public.invitaciones_propietario i on i.codigo=k.codigo
        where i.invitado_por=yo and k.creado_en>now()-interval '24 hours')>=10
    or (select count(*) from public.correos_cuenta_v2 k join public.invitaciones_propietario i on i.codigo=k.codigo
        where i.mascota_id=p_mascota and i.para_huella=h and k.creado_en>now()-interval '90 days')>=3
    then raise exception 'DEMASIADAS_SOLICITUDES'; end if;
  if c is null then
    insert into public.invitaciones_propietario(mascota_id,invitado_por,nombre,para_huella,para_pista,enviada_en)
      values(p_mascota,yo,'Propietario',h,public.pista_email_v2(v_email),now()) returning codigo into c;
  else
    update public.invitaciones_propietario set enviada_en=now() where codigo=c;
  end if;
  insert into public.correos_cuenta_v2(clase,email,codigo) values('invitacion_propietario',v_email,c);
  perform public.despertar_trabajador_v2();
  return c;   -- la misma respuesta tenga o no cuenta esa persona
end $$;

-- ¿Es para mi correo confirmado?
create or replace function public.invitacion_es_para_mi_v2(p_huella text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.users u where u.id=(select auth.uid()) and u.email_confirmed_at is not null
    and not coalesce(u.is_anonymous,false) and public.huella_email_v2(u.email)=p_huella); $$;

-- Nombres, solo si la invitación sigue valiendo y, si es para un correo, solo a su dueño.
create or replace function public.ver_invitacion_propietario_v2(p_codigo text) returns jsonb
language sql stable security definer set search_path='' as $$
  select case
    when i.aceptada_en is not null then jsonb_build_object('estado','usada','mia',i.usuario_id is not distinct from (select auth.uid()) and i.usuario_id is not null)
    when i.anulada_en is not null or m.propietario_id<>i.invitado_por then jsonb_build_object('estado','anulada')
    when i.rechazada_en is not null then jsonb_build_object('estado','anulada')
    when i.creado_en<=now()-interval '7 days' then jsonb_build_object('estado','caducada')
    when i.para_huella is not null and not public.invitacion_es_para_mi_v2(i.para_huella)
      then jsonb_build_object('estado','pendiente','nominativa',true,'para',i.para_pista)
    else jsonb_build_object('estado','pendiente','nominativa',i.para_huella is not null,'invita',p.nombre,'mascota',m.nombre,'especie',m.especie) end
  from public.invitaciones_propietario i join public.mascotas m on m.id=i.mascota_id join public.propietarios p on p.id=i.invitado_por
  where i.codigo=p_codigo; $$;

-- La de la web anterior: ni nominativas ajenas ni las que ya no valen.
CREATE OR REPLACE FUNCTION public.ver_invitacion_propietario(p_codigo text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('invita',p.nombre,'nombre',i.nombre,'mascota',m.nombre,
    'especie',m.especie,'aceptada',i.aceptada_en is not null)
  from public.invitaciones_propietario i join public.mascotas m on m.id=i.mascota_id
    join public.propietarios p on p.id=i.invitado_por
  where i.codigo=p_codigo and i.creado_en>now()-interval '7 days'
    and m.propietario_id=i.invitado_por and i.anulada_en is null and i.rechazada_en is null
    and (i.para_huella is null or public.invitacion_es_para_mi_v2(i.para_huella));
$function$;

CREATE OR REPLACE FUNCTION public.aceptar_invitacion_propietario(p_codigo text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.invitaciones_propietario; objetivo uuid; titular uuid; yo uuid:=auth.uid();
begin
  if yo is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false)
    or not exists(select 1 from auth.users where id=yo and email_confirmed_at is not null)
    then raise exception 'HAY_QUE_ENTRAR'; end if;
  select mascota_id into objetivo from public.invitaciones_propietario where codigo=p_codigo;
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
  select propietario_id into titular from public.mascotas where id=objetivo for update;
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
  select * into v from public.invitaciones_propietario where codigo=p_codigo for update;
  if not found or v.mascota_id<>objetivo or v.invitado_por<>titular
    or v.creado_en<=now()-interval '7 days' then raise exception 'INVITACION_NO_VALIDA'; end if;
  if v.anulada_en is not null or v.rechazada_en is not null then raise exception 'INVITACION_NO_VALIDA'; end if;
  if v.para_huella is not null and not public.invitacion_es_para_mi_v2(v.para_huella) then raise exception 'INVITACION_EMAIL_DISTINTO'; end if;
  if v.aceptada_en is not null then
    if v.usuario_id=yo and exists(select 1 from public.mascota_propietarios where mascota_id=objetivo and usuario_id=yo) then return objetivo; end if;
    raise exception 'INVITACION_NO_VALIDA';
  end if;
  if public.es_mi_mascota(objetivo::text) then raise exception 'YA_ES_TU_MASCOTA'; end if;
  insert into public.mascota_propietarios(mascota_id,usuario_id) values(objetivo,yo);
  update public.invitaciones_propietario set aceptada_en=now(),usuario_id=yo where codigo=p_codigo;
  insert into public.novedades_cuenta_v2(usuario_id,clase,mascota,persona)
    select titular,'copropietario_nuevo',m.nombre,p.nombre from public.mascotas m,public.propietarios p where m.id=objetivo and p.id=yo;
  return objetivo;
end $function$;

-- Las invitaciones a mi correo, dentro de mi cuenta.
create or replace function public.mis_invitaciones_propietario_v2() returns table(codigo text,invita text,mascota text,especie text,caduca_en timestamptz)
language sql stable security definer set search_path='' as $$
  select i.codigo,p.nombre,m.nombre,m.especie,i.creado_en+interval '7 days'
  from public.invitaciones_propietario i join public.mascotas m on m.id=i.mascota_id and m.propietario_id=i.invitado_por
    join public.propietarios p on p.id=i.invitado_por
  where i.para_huella=(select public.huella_email_v2(u.email) from auth.users u where u.id=(select auth.uid())
      and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false))
    and i.aceptada_en is null and i.anulada_en is null and i.rechazada_en is null and i.creado_en>now()-interval '7 days'
    and not exists(select 1 from public.mascota_propietarios x where x.mascota_id=m.id and x.usuario_id=(select auth.uid()))
  order by i.creado_en; $$;

create or replace function public.rechazar_invitacion_propietario_v2(p_codigo text) returns void
language plpgsql security definer set search_path='' as $$
begin
  update public.invitaciones_propietario set rechazada_en=now()
    where codigo=p_codigo and aceptada_en is null and anulada_en is null and rechazada_en is null
      and public.invitacion_es_para_mi_v2(para_huella);
  if not found then raise exception 'INVITACION_NO_VALIDA'; end if;
end $$;

-- Lo que ve la persona titular en la ficha.
create or replace function public.invitaciones_de_mascota_v2(p_mascota uuid)
returns table(codigo text,para text,estado text,caduca_en timestamptz)
language sql stable security definer set search_path='' as $$
  select i.codigo,i.para_pista,case when i.rechazada_en is not null then 'rechazada' when i.creado_en<=now()-interval '7 days' then 'caducada' else 'pendiente' end,
    i.creado_en+interval '7 days'
  from public.invitaciones_propietario i
  where i.mascota_id=p_mascota and public.soy_titular_mascota_v2(p_mascota) and i.invitado_por=(select auth.uid())
    and i.aceptada_en is null and i.anulada_en is null
    and i.creado_en>now()-case when i.para_huella is null then interval '7 days' else interval '14 days' end
  order by i.creado_en desc; $$;

CREATE OR REPLACE FUNCTION public.anular_invitacion_propietario_v2(p_mascota uuid, p_codigo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform 1 from public.mascotas where id=p_mascota and propietario_id=auth.uid() for update;
  if not found then raise exception 'NO_ES_TU_MASCOTA'; end if;
  update public.invitaciones_propietario set anulada_en=now()
    where mascota_id=p_mascota and codigo=p_codigo and aceptada_en is null and anulada_en is null;
end $function$;

-- ============ 4. Avisar cuando alguien pierde el acceso ============
-- Contactos aceptados que cuidan de la mascota solo por esa persona. Quien también cuida por otra no pierde nada.
create or replace function public.contactos_solo_por_v2(p_mascota uuid,p_propietario uuid)
returns table(usuario_id uuid,email text)
language sql stable security definer set search_path='' as $$
  select distinct pc.usuario_id,case when pc.usuario_id is null then lower(btrim(pc.email)) end
  from public.confianza_mascotas cm join public.personas_confianza pc on pc.id=cm.persona_id
  where cm.mascota_id=p_mascota and pc.propietario_id=p_propietario and pc.estado='aceptada'
    and (pc.usuario_id is not null or nullif(btrim(pc.email),'') is not null)
    and not exists(select 1 from public.confianza_mascotas o join public.personas_confianza op on op.id=o.persona_id
      where o.mascota_id=p_mascota and op.propietario_id<>p_propietario and op.estado='aceptada'
        and (op.usuario_id=pc.usuario_id or lower(btrim(op.email))=lower(btrim(pc.email))))
    and not exists(select 1 from public.mascotas m where m.id=p_mascota and m.propietario_id=pc.usuario_id)
    and not exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=p_mascota and mp.usuario_id=pc.usuario_id); $$;

create or replace function public.avisar_contactos_retirados_v2(p_mascota uuid,p_propietario uuid) returns void
language plpgsql security definer set search_path='' as $$
declare nombre_mascota text; c record;
begin
  select nombre into nombre_mascota from public.mascotas where id=p_mascota;
  for c in select * from public.contactos_solo_por_v2(p_mascota,p_propietario) loop
    if c.usuario_id is not null then
      insert into public.novedades_cuenta_v2(usuario_id,clase,mascota) values(c.usuario_id,'contacto_retirado',nombre_mascota);
    else
      insert into public.correos_cuenta_v2(clase,email,mascota) values('contacto_retirado',c.email,nombre_mascota);
    end if;
  end loop;
end $$;

CREATE OR REPLACE FUNCTION public.quitar_copropietario_v2(p_mascota uuid, p_usuario uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform 1 from public.mascotas where id=p_mascota and propietario_id=auth.uid() for update;
  if not found or p_usuario is null or p_usuario=auth.uid() then raise exception 'NO_ES_TU_MASCOTA'; end if;
  perform 1 from public.mascota_propietarios where mascota_id=p_mascota and usuario_id=p_usuario for update;
  if not found then return; end if;   -- repetir no avisa dos veces
  perform public.avisar_contactos_retirados_v2(p_mascota,p_usuario);
  insert into public.novedades_cuenta_v2(usuario_id,clase,mascota) select p_usuario,'acceso_retirado',nombre from public.mascotas where id=p_mascota;
  insert into public.correos_cuenta_v2(clase,usuario_id,mascota) select 'acceso_retirado',p_usuario,nombre from public.mascotas where id=p_mascota;
  delete from public.mascota_propietarios where mascota_id=p_mascota and usuario_id=p_usuario;
  -- La limpieza de permisos delegados se hace selectivamente con el trigger de SQL40.
  delete from public.invitaciones_propietario where mascota_id=p_mascota and usuario_id=p_usuario;
  perform public.despertar_trabajador_v2();
end $function$;

CREATE OR REPLACE FUNCTION public.dejar_mascota(p_mascota uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare yo uuid:=auth.uid(); titular uuid;
begin
  select propietario_id into titular from public.mascotas where id=p_mascota for update;
  if not found or yo is null or not public.es_mi_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  perform public.avisar_contactos_retirados_v2(p_mascota,yo);
  if titular=yo then
    if not public.pasar_mascota(p_mascota,yo) then raise exception 'ERES_EL_UNICO_PROPIETARIO'; end if;
  else
    delete from public.mascota_propietarios where mascota_id=p_mascota and usuario_id=yo;
    insert into public.novedades_cuenta_v2(usuario_id,clase,mascota,persona)
      select titular,'copropietario_fuera',m.nombre,p.nombre from public.mascotas m,public.propietarios p where m.id=p_mascota and p.id=yo;
  end if;
  delete from public.invitaciones_propietario where mascota_id=p_mascota and (invitado_por=yo or usuario_id=yo);
  delete from public.confianza_mascotas cm using public.personas_confianza pc
    where cm.persona_id=pc.id and pc.propietario_id=yo and cm.mascota_id=p_mascota;
  perform public.despertar_trabajador_v2();
end $function$;

-- ============ 5. La cola, para «procesar-avisos» ============
create or replace function public.reservar_correos_cuenta_v2(p_limite integer default 10) returns jsonb
language plpgsql security definer set search_path='' as $$
declare resultado jsonb;
begin
  -- Una invitación que ya no vale no se envía.
  update public.correos_cuenta_v2 c set estado='omitida',email=null
    where c.estado='pendiente' and c.clase='invitacion_propietario' and not exists(
      select 1 from public.invitaciones_propietario i join public.mascotas m on m.id=i.mascota_id and m.propietario_id=i.invitado_por
      where i.codigo=c.codigo and i.aceptada_en is null and i.anulada_en is null and i.rechazada_en is null and i.creado_en>now()-interval '7 days');
  with lote as (
    select c.id from public.correos_cuenta_v2 c where c.estado='pendiente' and c.siguiente_en<=now() and c.caduca_en>now()
      order by c.creado_en,c.id limit least(20,greatest(1,coalesce(p_limite,10))) for update skip locked
  ), tomados as (
    update public.correos_cuenta_v2 c set intentos=c.intentos+1,
      siguiente_en=now()+make_interval(secs=>least(3600,60*power(2,least(c.intentos,6))::integer))
      from lote where c.id=lote.id returning c.*
  ), listos as (
    select t.id,t.clase,t.codigo,coalesce(t.mascota,m.nombre) mascota,p.nombre invita,coalesce(t.email,u.email) email
    from tomados t left join auth.users u on u.id=t.usuario_id
      left join public.invitaciones_propietario i on i.codigo=t.codigo
      left join public.mascotas m on m.id=i.mascota_id left join public.propietarios p on p.id=i.invitado_por
  )
  select coalesce(jsonb_agg(to_jsonb(l)),'[]'::jsonb) into resultado from listos l
    where l.email is not null and (select x.solo_para is null or l.email=any(x.solo_para) from public.entorno_v2 x);
  return resultado;
end $$;
create or replace function public.finalizar_correo_cuenta_v2(p_id uuid,p_resultado text) returns void
language sql security definer set search_path='' as $$
  update public.correos_cuenta_v2 set estado=p_resultado,email=null where id=p_id and estado='pendiente' and p_resultado in ('aceptada','fallida'); $$;

CREATE OR REPLACE FUNCTION public.hay_envios_pendientes_v2()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists(select 1 from public.eventos_aviso_v2 where planificado_en is null and caduca_en>now())
    or exists(select 1 from public.entregas_aviso_v2 where estado in ('pendiente','reintento','en_proceso')
      and siguiente_en<=now() and (lease_hasta is null or lease_hasta<=now()))
    or exists(select 1 from public.confirmaciones_email_v2 where estado='pendiente' and siguiente_en<=now() and caduca_en>now())
    or exists(select 1 from public.correos_cuenta_v2 where estado='pendiente' and siguiente_en<=now() and caduca_en>now()); $function$;
CREATE OR REPLACE FUNCTION public.revisar_limpieza_v2()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists(select 1 from public.fotos_pendientes_borrado_v2 where limpiada_en is null and retirada_en<now()-interval '1 hour')
    or exists(select 1 from public.bajas_cuenta_v2 where completada_en<now()-interval '7 days') then
    perform public.llamar_funcion_v2('eliminar-cuenta','{"accion":"limpiar"}'::jsonb);
  end if;
  delete from public.confirmaciones_email_v2 where caduca_en<now()-interval '7 days';
  update public.correos_cuenta_v2 set email=null where email is not null and caduca_en<now();
  delete from public.correos_cuenta_v2 where creado_en<now()-interval '90 days';
  delete from public.novedades_cuenta_v2 where creado_en<now()-interval '90 days';
  delete from public.invitaciones_propietario where aceptada_en is null and creado_en<now()-interval '90 days';
  begin
    perform public.limpiar_alertas_v2();
  exception when others then raise warning 'limpiar_alertas_v2: %',sqlerrm;   -- que no impida lo anterior
  end;
end $function$;

-- ============ 6. Permisos ============
-- Ya no había permiso de borrado directo; sobra también la política.
drop policy if exists "Quitar propietarios de mis mascotas" on public.mascota_propietarios;
revoke delete on public.mascota_propietarios from anon,authenticated;
revoke all on function public.mis_novedades_v2(),
  public.ver_novedad_v2(uuid),
  public.invitar_propietario_v2(uuid,text),
  public.mis_invitaciones_propietario_v2(),
  public.rechazar_invitacion_propietario_v2(text),
  public.invitaciones_de_mascota_v2(uuid),
  public.pista_email_v2(text),
  public.invitacion_es_para_mi_v2(text),
  public.contactos_solo_por_v2(uuid,uuid),
  public.avisar_contactos_retirados_v2(uuid,uuid),
  public.reservar_correos_cuenta_v2(integer),
  public.finalizar_correo_cuenta_v2(uuid,text),
  public.ver_invitacion_propietario_v2(text)
  from public,anon,authenticated;
grant execute on function public.mis_novedades_v2(),
  public.ver_novedad_v2(uuid),
  public.invitar_propietario_v2(uuid,text),
  public.mis_invitaciones_propietario_v2(),
  public.rechazar_invitacion_propietario_v2(text),
  public.invitaciones_de_mascota_v2(uuid)
  to authenticated;
grant execute on function public.ver_invitacion_propietario_v2(text) to anon,authenticated;
grant execute on function public.reservar_correos_cuenta_v2(integer),
  public.finalizar_correo_cuenta_v2(uuid,text)
  to service_role;
commit;

-- Para volver atrás: ejecutar de nuevo las definiciones anteriores de ver_invitacion_propietario, aceptar_invitacion_propietario,
-- anular_invitacion_propietario_v2, quitar_copropietario_v2 y dejar_mascota (SQL 41 a 72). Las columnas y tablas nuevas pueden
-- quedarse: nada anterior las usa. Antes, anular las invitaciones con para_huella: la versión anterior no comprueba el correo.
