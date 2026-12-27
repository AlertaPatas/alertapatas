-- 81: un cartel por casa, cuando hay más de una.
--   · Hasta ahora todos los carteles de una cuenta llevaban al mismo aviso: la alerta no decía qué casa era.
--   · La primera casa sigue en «propietarios», con su mismo QR. Las demás tienen nombre, mascotas y QR propios.
--   · Un cartel físico se puede asignar a cualquiera de tus casas. Sin asignar, es de la primera.
--   · El nombre de la casa sale en la alerta. Quien escanea el cartel nunca lo ve.
--   · Lo que puede hacer quien escanea (cartel_qr) vale para todas las casas.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 80 y ANTES de publicar la web. Se puede repetir.
-- La web anterior sigue funcionando igual mientras nadie añada otra casa.
begin;
do $$ begin
  if to_regprocedure('public.activar_producto_v2(text,text,uuid)') is null or to_regprocedure('public.rectificables_v2(uuid,uuid)') is null
    then raise exception 'Aplica primero los SQL 71 a 80'; end if;
end $$;

-- ============ 1. Las casas ============
alter table public.propietarios add column if not exists cartel_nombre text
  constraint cartel_nombre_largo check(cartel_nombre is null or (cartel_nombre=btrim(cartel_nombre) and char_length(cartel_nombre) between 1 and 40));
grant update(cartel_nombre) on public.propietarios to authenticated;

create table if not exists public.casas_v2(
  id uuid primary key default gen_random_uuid(),
  propietario_id uuid not null references public.propietarios(id) on delete cascade,
  nombre text not null check(nombre=btrim(nombre) and char_length(nombre) between 1 and 40),
  mascotas uuid[] not null check(cardinality(mascotas) between 1 and 200),
  codigo text not null unique,
  creada_en timestamptz not null default now()
);
create index if not exists casas_propietario_idx on public.casas_v2(propietario_id);
alter table public.casas_v2 enable row level security;
revoke all on public.casas_v2 from public,anon,authenticated;
grant select,update(nombre,mascotas) on public.casas_v2 to authenticated;
drop policy if exists "Ver mis casas" on public.casas_v2;
create policy "Ver mis casas" on public.casas_v2 for select to authenticated using (propietario_id=(select auth.uid()));
drop policy if exists "Cambiar mis casas" on public.casas_v2;
create policy "Cambiar mis casas" on public.casas_v2 for update to authenticated
  using (propietario_id=(select auth.uid())) with check (propietario_id=(select auth.uid()));

alter table public.codigos_fisicos add column if not exists casa_id uuid references public.casas_v2(id) on delete set null
  constraint casa_solo_en_carteles check(casa_id is null or tipo='cartel');
create index if not exists codigos_fisicos_casa_idx on public.codigos_fisicos(casa_id);
-- Un cartel que cambia de cuenta, o que vuelve a estar sin dueño, no se queda con la casa anterior.
create or replace function public.soltar_casa_v2() returns trigger language plpgsql set search_path='' as $$
begin new.casa_id:=null; return new; end $$;
revoke all on function public.soltar_casa_v2() from public,anon,authenticated;
drop trigger if exists al_cambiar_dueno_soltar_casa_v2 on public.codigos_fisicos;
create trigger al_cambiar_dueno_soltar_casa_v2 before update on public.codigos_fisicos
  for each row when (old.usuario_id is distinct from new.usuario_id and new.casa_id is not null) execute function public.soltar_casa_v2();

-- El nombre se copia: la alerta se entiende igual si después se elimina la casa.
alter table public.avisos add column if not exists casa_id uuid references public.casas_v2(id) on delete set null;
alter table public.avisos add column if not exists casa_nombre text;
create index if not exists avisos_casa_idx on public.avisos(casa_id) where casa_id is not null;
grant select(casa_id,casa_nombre) on public.avisos to authenticated;   -- por si el 76 ya está aplicado

-- ============ 2. Del QR a su casa ============
create or replace function public.generar_codigo()
returns text language plpgsql volatile security definer set search_path='' as $$
declare letras constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea; candidato text;
begin
  for intento in 1..100 loop
    bytes:=extensions.gen_random_bytes(8); candidato:='';
    for i in 0..7 loop
      candidato:=candidato||substr(letras,(get_byte(bytes,i)%32)+1,1);
    end loop;
    perform pg_advisory_xact_lock(hashtextextended('qr:'||candidato,0));
    if not exists(
      select 1 from public.codigos_digitales_retirados_v2 where codigo=candidato
      union all select 1 from public.codigos_fisicos where codigo=candidato
      union all select 1 from public.mascotas where codigo_placa=candidato or codigo_compartir=candidato
      union all select 1 from public.propietarios where codigo_tarjeta=candidato or codigo_cartel=candidato or codigo_invitar=candidato
      union all select 1 from public.casas_v2 where codigo=candidato
    ) then return candidato; end if;
  end loop;
  raise exception 'QR_NO_DISPONIBLE';
end $$;

create or replace function public.codigo_real(p_codigo text,p_tipo text)
returns text language sql stable security definer set search_path='' as $$
  select case when exists(select 1 from public.codigos_digitales_retirados_v2 where codigo=upper(p_codigo))
    then null
    when p_tipo='placa' and exists(select 1 from public.mascotas where codigo_compartir=upper(p_codigo) and difusion_bloqueada_en is not null) then null
    when exists(select 1 from public.codigos_fisicos where codigo=upper(p_codigo))
    then (select case f.tipo
      when 'placa' then (select m.codigo_placa from public.mascotas m where m.id=f.mascota_id)
      when 'tarjeta' then (select p.codigo_tarjeta from public.propietarios p where p.id=f.usuario_id)
      when 'cartel' then case when f.casa_id is null then (select p.codigo_cartel from public.propietarios p where p.id=f.usuario_id)
        else (select h.codigo from public.casas_v2 h where h.id=f.casa_id and h.propietario_id=f.usuario_id) end
      end from public.codigos_fisicos f
      where f.codigo=upper(p_codigo) and f.tipo=p_tipo and f.activado_en is not null and f.revocado_en is null)
    else coalesce(case when p_tipo='placa' then
      (select m.codigo_placa from public.mascotas m where m.codigo_compartir=upper(p_codigo)) end, upper(p_codigo))
    end;
$$;

-- De quién es un cartel y de qué casa. El nombre solo existe cuando hay más de una. Vacío si no permite avisar.
create or replace function public.cartel_destino_v2(p_codigo text) returns table(propietario_id uuid,casa_id uuid,nombre text)
language sql stable security definer set search_path='' as $$
  with c as (select public.codigo_real(p_codigo,'cartel') codigo)
  select p.id,null::uuid,case when exists(select 1 from public.casas_v2 h where h.propietario_id=p.id) then p.cartel_nombre end
    from public.propietarios p,c where p.codigo_cartel=c.codigo and p.cartel_qr<>'ninguno'
  union all
  select h.propietario_id,h.id,h.nombre from c join public.casas_v2 h on h.codigo=c.codigo
    join public.propietarios p on p.id=h.propietario_id and p.cartel_qr<>'ninguno'; $$;
revoke all on function public.cartel_destino_v2(text) from public,anon,authenticated;

create or replace function public.ver_cartel(p_codigo text)
returns jsonb
language sql
stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'mostrar', p.cartel_qr,
    'mascotas', case when p.cartel_qr = 'cuidados' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'nombre', m.nombre, 'especie', m.especie,
        'datos', (select coalesce(jsonb_agg(jsonb_build_object('campo', c, 'valor', to_jsonb(m) ->> c)), '[]'::jsonb)
                  from unnest(array['alergias', 'medicacion', 'dieta', 'cuidados', 'veterinario_nombre', 'veterinario_telefono']) c
                  where m.visibilidad ->> c = 'todos' and coalesce(to_jsonb(m) ->> c, '') <> '')) order by m.creado_en)
      from public.mascotas m
      -- La lista solo quita: nunca enseña una mascota que no sea de esta cuenta.
      where (case when h.id is null then p.cartel_mascotas is null or m.id = any(p.cartel_mascotas) else m.id = any(h.mascotas) end)
        and (m.propietario_id = p.id
          or exists (select 1 from public.mascota_propietarios x where x.mascota_id = m.id and x.usuario_id = p.id))), '[]'::jsonb)
    else '[]'::jsonb end)
  from public.cartel_destino_v2(p_codigo) d join public.propietarios p on p.id = d.propietario_id
    left join public.casas_v2 h on h.id = d.casa_id;
$$;
grant execute on function public.ver_cartel(text) to anon,authenticated;

-- ============ 3. La alerta dice qué casa es ============
-- Igual que en el SQL 67, con la casa. El límite por hora es de cada cartel: uno no deja sin avisos a otro.
CREATE OR REPLACE FUNCTION public.registrar_aviso_v2(p_tipo text, p_codigo text, p_solicitud uuid, p_mensaje text DEFAULT NULL::text, p_lugar text DEFAULT NULL::text, p_telefono text DEFAULT NULL::text, p_latitud double precision DEFAULT NULL::double precision, p_longitud double precision DEFAULT NULL::double precision)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_propietario uuid; v_mascota uuid; v_tipo text; v_anterior public.avisos;
  mensaje_limpio text := left(nullif(btrim(p_mensaje),''),1000);
  lugar_limpio text := left(nullif(btrim(p_lugar),''),200);
  telefono_limpio text := nullif(btrim(p_telefono),'');
  v_casa uuid; v_casa_nombre text;
  limite numeric; v_aporte public.aportaciones_emergencia_v2; v_incidente uuid;
begin
  if p_solicitud is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  if p_codigo is null or p_codigo !~ '^[A-Za-z0-9]{1,16}$' then raise exception 'CODIGO_NO_VALIDO'; end if;
  v_tipo := case p_tipo when 'encontrada' then 'placa' when 'accidente' then 'tarjeta' when 'casa' then 'cartel' end;
  if v_tipo is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  -- Bloquear la pieza, si existe, hasta fin de transacción; revocación y nuevas escrituras se serializan.
  perform 1 from public.codigos_fisicos where codigo=upper(p_codigo) for share;
  if telefono_limpio is not null and (char_length(telefono_limpio)>30 or telefono_limpio !~ '^[+0-9 ()-]+$'
    or char_length(regexp_replace(telefono_limpio,'[^0-9]','','g')) not between 9 and 15) then raise exception 'TELEFONO_NO_VALIDO'; end if;
  if (p_latitud is null) <> (p_longitud is null) or (p_latitud is not null and
     (not (p_latitud between -90 and 90) or not(p_longitud between -180 and 180))) then raise exception 'UBICACION_NO_VALIDA'; end if;
  if v_tipo='placa' then
    select m.id,m.propietario_id into v_mascota,v_propietario from public.mascotas m
      where m.codigo_placa=public.codigo_real(p_codigo,'placa') for share;
    if v_mascota is null then raise exception 'PLACA_NO_VALIDA'; end if;
    if mensaje_limpio is null and telefono_limpio is null and p_latitud is null then raise exception 'AVISO_SIN_DATOS'; end if;
    limite:=public.ajuste('placa_avisos_hora_max',10);
  else
    if v_tipo='tarjeta' then
      select p.id into v_propietario from public.propietarios p where p.codigo_tarjeta=public.codigo_real(p_codigo,'tarjeta');
    else
      select d.propietario_id,d.casa_id,d.nombre into v_propietario,v_casa,v_casa_nombre from public.cartel_destino_v2(p_codigo) d;
    end if;
    if v_propietario is null then
      if v_tipo='tarjeta' then raise exception 'TARJETA_NO_VALIDA'; else raise exception 'CARTEL_NO_VALIDO'; end if;
    end if;
    limite:=public.ajuste('tarjeta_avisos_hora_max',5);
  end if;
  -- Un UUID de solicitud serializa reintentos incluso si se intenta reutilizar con otro destino.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_solicitud::text,0));
  perform 1 from public.propietarios where id=v_propietario for update;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
  if v_tipo='tarjeta' and not exists(select 1 from public.propietarios where id=v_propietario and codigo_tarjeta=public.codigo_real(p_codigo,'tarjeta')) then raise exception 'TARJETA_NO_VALIDA'; end if;
  select * into v_aporte from public.aportaciones_emergencia_v2 where solicitud=p_solicitud;
  if found then
    if p_tipo='accidente' and exists(select 1 from public.avisos where id=v_aporte.aviso_id and propietario_id=v_propietario)
      and v_aporte.mensaje is not distinct from mensaje_limpio and v_aporte.lugar is not distinct from lugar_limpio
      and v_aporte.telefono is not distinct from telefono_limpio and v_aporte.latitud is not distinct from p_latitud
      and v_aporte.longitud is not distinct from p_longitud then return; end if;
    raise exception 'SOLICITUD_YA_REGISTRADA';
  end if;
  if v_tipo='cartel' and not exists(select 1 from public.cartel_destino_v2(p_codigo) d where d.propietario_id=v_propietario and d.casa_id is not distinct from v_casa) then raise exception 'CARTEL_NO_VALIDO'; end if;
  select * into v_anterior from public.avisos where solicitud_publica=p_solicitud;
  if found then
    if v_anterior.propietario_id=v_propietario and v_anterior.mascota_id is not distinct from v_mascota
      and v_anterior.casa_id is not distinct from v_casa and v_anterior.tipo=p_tipo and v_anterior.mensaje is not distinct from mensaje_limpio
      and v_anterior.lugar is not distinct from lugar_limpio and v_anterior.telefono is not distinct from telefono_limpio
      and v_anterior.latitud is not distinct from p_latitud and v_anterior.longitud is not distinct from p_longitud
    then return; end if;
    raise exception 'SOLICITUD_YA_REGISTRADA';
  end if;
  -- Un segundo escaneo de la tarjeta no reinicia la cadena. Se conserva cada
  -- declaración por separado, con su fecha, sin corregir ni sobrescribir la anterior.
  -- No mezclar con un simulacro iniciado voluntariamente desde la cuenta.
  if p_tipo='accidente' then
    select id into v_incidente from public.avisos
      where propietario_id=v_propietario and tipo='accidente' and not es_prueba
        and terminado_en is null and creado_en>now()-interval '72 hours'
      order by creado_en desc,id desc limit 1 for update;
    if found then
      -- Límite defensivo de almacenamiento por incidente; nunca bloquea el
      -- inicio de otro incidente tras el cierre o la caducidad de esta ventana.
      if (select count(*) from public.aportaciones_emergencia_v2 where aviso_id=v_incidente)>=100
        then raise exception 'LIMITE_APORTACIONES'; end if;
      insert into public.aportaciones_emergencia_v2(solicitud,aviso_id,mensaje,lugar,telefono,latitud,longitud)
        values(p_solicitud,v_incidente,mensaje_limpio,lugar_limpio,telefono_limpio,p_latitud,p_longitud);
      -- Como mucho seis avisos por hora: los demás datos quedan guardados en la emergencia.
      if (select count(*) from public.eventos_aviso_v2 where aviso_id=v_incidente and tipo='aportacion'
        and creado_en>now()-interval '1 hour')<6 then
        perform public.llamar_enviar_aviso(jsonb_build_object('aviso_id',v_incidente,'evento','aportacion','solicitud',p_solicitud));
      end if;
      return;
    end if;
  end if;
  if p_tipo<>'accidente' and (select count(*) from public.avisos where propietario_id=v_propietario and tipo=p_tipo
    and mascota_id is not distinct from v_mascota and casa_id is not distinct from v_casa and creado_en>now()-interval '1 hour')>=limite
  then raise exception 'DEMASIADOS_AVISOS'; end if;
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,lugar,telefono,latitud,longitud,es_prueba,solicitud_publica,casa_id,casa_nombre)
  values(v_propietario,v_mascota,p_tipo,mensaje_limpio,lugar_limpio,telefono_limpio,p_latitud,p_longitud,false,p_solicitud,v_casa,v_casa_nombre);
end $function$;

-- Igual que en el SQL 73, con el nombre de la casa para el correo y la notificación.
CREATE OR REPLACE FUNCTION public.contexto_entrega_v2(p_entrega uuid, p_lease uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare t public.entregas_aviso_v2; e public.eventos_aviso_v2; a public.avisos; d record; m public.mascotas;
  ap public.aportaciones_emergencia_v2; paso public.avisos_cadena; dueno public.propietarios;
  v_email text; v_movil jsonb; de_mascota boolean; completo boolean; nombres text[]; permitidos text[]; v_solas text[]; v_repreguntados text[]; neutro boolean:=false;
begin
  select * into t from public.entregas_aviso_v2 where id=p_entrega and lease_id=p_lease
    and estado='en_proceso' and lease_hasta>now()+interval '15 seconds';
  if not found then return null; end if;
  select * into d from public.destino_vigente_entrega_v2(t.id);
  if not found then return null; end if;
  select * into e from public.eventos_aviso_v2 where id=t.evento_id;
  select * into a from public.avisos where id=e.aviso_id;
  select * into dueno from public.propietarios where id=a.propietario_id;
  if d.usuario_id is not null then
    -- Una búsqueda sin cuenta («He perdido a mi mascota») todavía no ha confirmado su email.
    select lower(btrim(case when u.email_confirmed_at is not null and nullif(u.email,'') is not null then u.email
      when coalesce(u.is_anonymous,false) then coalesce(nullif(u.email,''),nullif(u.email_change,'')) end)) into v_email
      from auth.users u where u.id=d.usuario_id;
  else
    select lower(btrim(p.email)) into v_email from public.personas_confianza p where p.id=d.persona_id and p.estado='aceptada';
  end if;
  select solo_para into permitidos from public.entorno_v2;
  if permitidos is not null and not coalesce(v_email=any(permitidos),false) then return null; end if;
  if t.canal='push' then
    select jsonb_build_object('endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth) into v_movil
      from public.suscripciones_push s where s.id=t.suscripcion_id and s.usuario_id=d.usuario_id;
    if v_movil is null then return null; end if;
  elsif nullif(v_email,'') is null then return null; end if;
  if a.mascota_id is not null then select * into m from public.mascotas where id=a.mascota_id; end if;
  neutro:=t.alcance='contacto' and a.tipo='accidente' and e.tipo='estoy_bien' and not exists(
    select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=a.id and am.mascota_id=any(ac.mascotas_ofrecidas)
    where ac.aviso_id=a.id and ac.persona_id=d.persona_id and public.cuidador_elegible_aviso(a.id,d.persona_id,am.mascota_id));
  if t.alcance='contacto' and a.tipo='accidente' and not neutro then
    select p.* into paso from public.avisos_cadena p
      where p.aviso_id=a.id and p.persona_id=d.persona_id and (e.cadena_id is null or p.id=e.cadena_id)
        and (e.tipo in ('estoy_bien','aportacion') or p.ronda=e.ronda)
      order by p.paso desc limit 1;
    if paso.token is null then return null; end if;
  end if;
  if e.tipo='aportacion' then
    select * into ap from public.aportaciones_emergencia_v2 where solicitud=split_part(e.clave,':',3)::uuid;
    if not found then return null; end if;
  end if;
  de_mascota:=a.tipo in ('encontrada','perdida','en_casa','busqueda_quitada','traspaso_mascota');
  completo:=(t.alcance<>'copropietario' or de_mascota) and e.tipo in ('nuevo','paso','sin_respuesta','aportacion') and a.tipo<>'objeto_encontrado';
  if t.alcance='copropietario' and not de_mascota then
    select array_agg(x.nombre order by x.nombre) into nombres from public.mascotas x
      where (x.propietario_id=d.usuario_id or exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=x.id and mp.usuario_id=d.usuario_id))
        and (x.propietario_id=a.propietario_id or exists(select 1 from public.mascota_propietarios mp where mp.mascota_id=x.id and mp.usuario_id=a.propietario_id));
  end if;
  if paso.id is not null and e.tipo in ('paso','sin_respuesta') then
    select array_agg(am.nombre order by am.nombre) into v_solas from public.avisos_mascotas am
      where am.aviso_id=a.id and am.cubierta_por is null and am.mascota_id=any(paso.mascotas_ofrecidas)
        and public.cuidador_elegible_aviso(a.id,paso.persona_id,am.mascota_id)
        and not public.queda_otra_persona_v2(a.id,paso.persona_id,am.mascota_id);
  elsif t.alcance='propietario' and e.tipo='sin_respuesta' then
    select array_agg(x.nombre order by x.paso) into v_repreguntados from public.avisos_cadena x
      where x.aviso_id=a.id and x.ronda=e.ronda and x.repregunta and x.respuesta is null and x.sin_entrega_en is null;
  end if;
  return jsonb_build_object('cierre_neutro',neutro,'repregunta',coalesce(paso.repregunta,false),'sin_alternativa',to_jsonb(v_solas),
    'repreguntados',to_jsonb(v_repreguntados),'entrega',t.id,'canal',t.canal,'alcance',t.alcance,'tipo_evento',e.tipo,
    'email',v_email,'movil',v_movil,'token',paso.token,'se_encargaba',coalesce(paso.respuesta='me_encargo',false),
    'propietario',case when neutro or (t.alcance='copropietario' and not de_mascota) then null else dueno.nombre end,
    'espera',coalesce(dueno.espera_cadena_min,15),
    'mascota',m.nombre,'codigo_placa',m.codigo_placa,'mascotas',to_jsonb(nombres),
    'aviso',jsonb_build_object('id',a.id,'tipo',a.tipo,'es_prueba',a.es_prueba,'casa',case when t.alcance<>'copropietario' then a.casa_nombre end,'resuelto_por',
        case when neutro or t.alcance='copropietario' then null else a.resuelto_por end,
      'mensaje',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.mensaje else ap.mensaje end end,
      'lugar',case when completo or a.tipo='confianza_baja' then case when ap.solicitud is null then a.lugar else ap.lugar end end,
      'telefono',case when completo then case when ap.solicitud is null then a.telefono else ap.telefono end end,
      'latitud',case when completo then case when ap.solicitud is null then a.latitud else ap.latitud end end,
      'longitud',case when completo then case when ap.solicitud is null then a.longitud else ap.longitud end end,
      'creado_en',coalesce(ap.creado_en,a.creado_en)));
end $function$;
revoke all on function public.contexto_entrega_v2(uuid,uuid) from public,anon,authenticated;
grant execute on function public.contexto_entrega_v2(uuid,uuid) to service_role;

-- ============ 4. Añadir, eliminar y asignar ============
-- El identificador lo pone la página: repetir la petición no crea dos casas.
create or replace function public.anadir_casa_v2(p_id uuid,p_nombre text,p_mascotas uuid[],p_nombre_primera text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); p public.propietarios; mias uuid[]; nuevo text:=btrim(coalesce(p_nombre,'')); primera text:=nullif(btrim(p_nombre_primera),'');
begin
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  if p_id is null or char_length(nuevo) not between 1 and 40 then raise exception 'CASA_SIN_NOMBRE'; end if;
  select * into p from public.propietarios where id=yo for update;
  if not found then raise exception 'HAY_QUE_ENTRAR'; end if;
  if exists(select 1 from public.casas_v2 where id=p_id and propietario_id=yo) then return p_id; end if;
  if (select count(*) from public.casas_v2 where propietario_id=yo)>=4 then raise exception 'DEMASIADAS_CASAS'; end if;
  primera:=coalesce(primera,p.cartel_nombre);
  if primera is null or char_length(primera)>40 then raise exception 'CASA_SIN_NOMBRE'; end if;
  if lower(nuevo)=lower(primera) or exists(select 1 from public.casas_v2 where propietario_id=yo and lower(nombre) in (lower(nuevo),lower(primera)))
    then raise exception 'CASA_REPETIDA'; end if;
  select array_agg(distinct x) into mias from unnest(p_mascotas[1:200]) x where public.es_mi_mascota(x::text);
  if mias is null then raise exception 'CASA_SIN_MASCOTAS'; end if;
  insert into public.casas_v2(id,propietario_id,nombre,mascotas,codigo) values(p_id,yo,nuevo,mias,public.generar_codigo());
  update public.propietarios set cartel_nombre=primera where id=yo and cartel_nombre is distinct from primera;
  return p_id;
end $$;

-- Con un cartel físico activo no se elimina: pasaría a avisar de otra casa sin que nadie lo notara.
create or replace function public.eliminar_casa_v2(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare h public.casas_v2;
begin
  perform 1 from public.propietarios where id=auth.uid() for update;
  select * into h from public.casas_v2 where id=p_id and propietario_id=auth.uid() for update;
  if not found then return; end if;
  if exists(select 1 from public.codigos_fisicos where casa_id=h.id and revocado_en is null) then raise exception 'CASA_CON_CARTEL'; end if;
  insert into public.codigos_digitales_retirados_v2(codigo,tipo,objetivo) values(h.codigo,'cartel',h.propietario_id) on conflict do nothing;
  delete from public.casas_v2 where id=h.id;
end $$;

create or replace function public.asignar_cartel_casa_v2(p_codigo text,p_casa uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform 1 from public.propietarios where id=auth.uid() for update;   -- el mismo turno que al eliminar una casa
  if p_casa is not null and not exists(select 1 from public.casas_v2 where id=p_casa and propietario_id=auth.uid()) then raise exception 'CASA_NO_VALIDA'; end if;
  update public.codigos_fisicos set casa_id=p_casa where codigo=upper(p_codigo) and tipo='cartel' and usuario_id=auth.uid()
    and activado_en is not null and revocado_en is null;
  if not found then raise exception 'CODIGO_NO_VALIDO'; end if;
end $$;

-- Como rotar_qr_digital_v2: repetir con el código anterior devuelve el nuevo, no otro.
create or replace function public.rotar_qr_casa_v2(p_casa uuid,p_anterior text) returns text
language plpgsql security definer set search_path='' as $$
declare h public.casas_v2; nuevo text;
begin
  select * into h from public.casas_v2 where id=p_casa and propietario_id=auth.uid() for update;
  if not found or p_anterior is null then raise exception 'QR_NO_DISPONIBLE'; end if;
  if h.codigo<>p_anterior then
    if exists(select 1 from public.codigos_digitales_retirados_v2 where codigo=p_anterior and tipo='cartel' and objetivo=h.propietario_id) then return h.codigo; end if;
    raise exception 'QR_CAMBIO';
  end if;
  nuevo:=public.generar_codigo();
  insert into public.codigos_digitales_retirados_v2(codigo,tipo,objetivo) values(h.codigo,'cartel',h.propietario_id);
  update public.casas_v2 set codigo=nuevo where id=h.id;
  return nuevo;
end $$;

revoke all on function public.anadir_casa_v2(uuid,text,uuid[],text),public.eliminar_casa_v2(uuid),public.asignar_cartel_casa_v2(text,uuid),public.rotar_qr_casa_v2(uuid,text) from public,anon,authenticated;
grant execute on function public.anadir_casa_v2(uuid,text,uuid[],text),public.eliminar_casa_v2(uuid),public.asignar_cartel_casa_v2(text,uuid),public.rotar_qr_casa_v2(uuid,text) to authenticated;
commit;

-- Para volver atrás: repetir codigo_real y generar_codigo de los SQL 62 y 52, ver_cartel del 71, registrar_aviso_v2 del 67
-- y contexto_entrega_v2 del 73. Las columnas y la tabla pueden quedarse.
