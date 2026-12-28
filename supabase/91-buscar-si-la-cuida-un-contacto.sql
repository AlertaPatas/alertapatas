-- 91: un contacto de confianza que cuida de una mascota puede empezar su búsqueda («Se ha perdido»).
--   · Al escanear la placa sale el teléfono del contacto, si acepta mostrarlo, en vez del de la persona titular, que puede
--     no estar en condiciones de contestar. Si sí puede atender llamadas, salen los dos.
--   · Los avisos de quien la encuentre llegan al contacto, también el del escaneo, y la familia recibe los mismos.
--   · Solo puede cambiar o finalizar la búsqueda que ha empezado, nunca la ficha. Queda apuntado quién la empezó y quién la cerró.
--   · Al terminar se borra su teléfono de la búsqueda. Si deja de ser contacto, deja de mostrarse al momento.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 90 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if position('solo_movil' in pg_get_functiondef('public.planificar_evento_v2(uuid)'::regprocedure))=0 then raise exception 'Falta el SQL 90'; end if;
end $$;

create table if not exists public.busquedas_contacto_v2(
  mascota_id uuid not null references public.mascotas(id) on delete cascade,
  perdida_desde timestamptz not null,
  usuario_id uuid not null references auth.users(id) on delete cascade,
  telefono text check (char_length(telefono)<=30),          -- null = no lo muestra
  titular_atiende boolean not null default false,           -- true = se ve también el de la persona titular
  terminada_en timestamptz,
  cerrada_por uuid references auth.users(id) on delete set null,
  primary key(mascota_id,perdida_desde)
);
create index if not exists busquedas_contacto_usuario_idx on public.busquedas_contacto_v2(usuario_id);
create index if not exists busquedas_contacto_cerrada_idx on public.busquedas_contacto_v2(cerrada_por);
alter table public.busquedas_contacto_v2 enable row level security;   -- sin permisos: solo se llega por las funciones de abajo
revoke all on public.busquedas_contacto_v2 from public,anon,authenticated;

-- La búsqueda en marcha que ha empezado un contacto que lo sigue siendo
create or replace function public.busqueda_de_contacto_v2(p_mascota uuid) returns setof public.busquedas_contacto_v2
language sql stable security definer set search_path='' as $$
  select b.* from public.busquedas_contacto_v2 b join public.mascotas m on m.id=b.mascota_id
  where b.mascota_id=p_mascota and m.modo_perdida and b.perdida_desde=m.perdida_desde and b.terminada_en is null
    and exists(select 1 from public.contactos_vigentes_mascota_v2(p_mascota) c where c.usuario_id=b.usuario_id); $$;

create or replace function public.nombre_de_quien_busca_v2(p_mascota uuid,p_usuario uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce((select nullif(btrim(p.nombre),'') from public.propietarios p where p.id=p_usuario),
    (select pc.nombre from public.personas_confianza pc join public.confianza_mascotas cm on cm.persona_id=pc.id
      where pc.usuario_id=p_usuario and cm.mascota_id=p_mascota order by pc.id limit 1)); $$;

create or replace function public.telefono_de_busqueda_v2(p_telefono text) returns text
language plpgsql immutable set search_path='' as $$
declare t text:=nullif(btrim(p_telefono),'');
begin
  if t is not null and (char_length(t)>30 or t !~ '^[+0-9 ()-]+$'
    or char_length(regexp_replace(t,'[^0-9]','','g')) not between 9 and 15) then raise exception 'TELEFONO_NO_VALIDO'; end if;
  return t;
end $$;

-- «Se ha perdido», pulsado por un contacto. Devuelve «empezada», «ya_estaba» (la había empezado él) u «otra» (ya la busca otra persona).
create or replace function public.empezar_busqueda_contacto_v2(p_mascota uuid,p_latitud double precision,p_longitud double precision,
  p_avisar boolean,p_mensaje text,p_telefono text,p_titular_atiende boolean) returns text
language plpgsql security definer set search_path='' as $$
declare yo uuid:=auth.uid(); m public.mascotas; tel text:=public.telefono_de_busqueda_v2(p_telefono);
begin
  if yo is null or p_mascota is null then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if (p_latitud is null)<>(p_longitud is null) then raise exception 'UBICACION_NO_VALIDA'; end if;
  select * into m from public.mascotas where id=p_mascota for update;
  if not found or not public.cuido_de_mascota(p_mascota::text) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if exists(select 1 from auth.users u where u.id=yo and coalesce(u.is_anonymous,false)) then raise exception 'CUENTA_PROVISIONAL'; end if;
  if m.modo_perdida then
    return case when exists(select 1 from public.busqueda_de_contacto_v2(p_mascota) b where b.usuario_id=yo) then 'ya_estaba' else 'otra' end;
  end if;
  update public.mascotas set modo_perdida=true,busqueda_latitud=p_latitud,busqueda_longitud=p_longitud,
    avisar_comunidad=coalesce(p_avisar,false) and p_latitud is not null,mensaje_perdida=left(nullif(btrim(p_mensaje),''),500)
    where id=p_mascota returning * into m;
  insert into public.busquedas_contacto_v2(mascota_id,perdida_desde,usuario_id,telefono,titular_atiende)
    values(m.id,m.perdida_desde,yo,tel,coalesce(p_titular_atiende,false));
  return 'empezada';
end $$;

-- Mientras dure: nuevo avistamiento, mensaje y teléfonos. Solo cambia lo que venga en p_cambios.
create or replace function public.cambiar_busqueda_contacto_v2(p_mascota uuid,p_cambios jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare b public.busquedas_contacto_v2; m public.mascotas; tel text;
begin
  select * into m from public.mascotas where id=p_mascota for update;
  select x.* into b from public.busqueda_de_contacto_v2(p_mascota) x where x.usuario_id=auth.uid();
  if not found then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if (p_cambios ? 'latitud')<>(p_cambios ? 'longitud') or (p_cambios ? 'latitud' and (p_cambios->>'latitud' is null or p_cambios->>'longitud' is null))
    then raise exception 'UBICACION_NO_VALIDA'; end if;
  if p_cambios ? 'telefono' or p_cambios ? 'titular_atiende' then
    tel:=case when p_cambios ? 'telefono' then public.telefono_de_busqueda_v2(p_cambios->>'telefono') else b.telefono end;
    update public.busquedas_contacto_v2 set telefono=tel,titular_atiende=coalesce((p_cambios->>'titular_atiende')::boolean,titular_atiende)
      where mascota_id=b.mascota_id and perdida_desde=b.perdida_desde;
  end if;
  if p_cambios ?| array['latitud','avisar','mensaje'] then
    update public.mascotas set
      busqueda_latitud=case when p_cambios ? 'latitud' then (p_cambios->>'latitud')::double precision else busqueda_latitud end,
      busqueda_longitud=case when p_cambios ? 'latitud' then (p_cambios->>'longitud')::double precision else busqueda_longitud end,
      avisar_comunidad=coalesce((p_cambios->>'avisar')::boolean,avisar_comunidad),
      mensaje_perdida=case when p_cambios ? 'mensaje' then left(nullif(btrim(p_cambios->>'mensaje'),''),500) else mensaje_perdida end
      where id=p_mascota returning * into m;
  end if;
  return m.avisar_comunidad;
end $$;

-- La persona titular sí puede atender: que se vea también su teléfono (o que deje de verse)
create or replace function public.mostrar_telefono_titular_v2(p_mascota uuid,p_mostrar boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.mascotas m where m.id=p_mascota and m.propietario_id=auth.uid()) then raise exception 'TELEFONO_SOLO_TITULAR'; end if;
  update public.busquedas_contacto_v2 b set titular_atiende=coalesce(p_mostrar,false)
    from public.busqueda_de_contacto_v2(p_mascota) x where b.mascota_id=x.mascota_id and b.perdida_desde=x.perdida_desde;
  return found;
end $$;

-- Quién lleva la búsqueda, para quien puede ver esa mascota
create or replace function public.busquedas_de_contactos_v2()
returns table(mascota_id uuid,soy_yo boolean,nombre text,telefono text,titular_atiende boolean,comunidad text)
language sql stable security definer set search_path='' as $$
  select b.mascota_id,b.usuario_id=(select auth.uid()),public.nombre_de_quien_busca_v2(b.mascota_id,b.usuario_id),b.telefono,b.titular_atiende,
    (select s.estado from public.solicitudes_comunidad_v2 s where s.mascota_id=b.mascota_id and s.perdida_desde=b.perdida_desde)
  from public.busquedas_contacto_v2 t cross join lateral public.busqueda_de_contacto_v2(t.mascota_id) b
  where t.terminada_en is null and t.perdida_desde=b.perdida_desde and (select auth.uid()) is not null
    and (public.es_mi_mascota(t.mascota_id::text) or public.cuido_de_mascota(t.mascota_id::text)); $$;

-- Al terminar, la cierre quien la cierre: su teléfono se borra y queda quién la cerró
create or replace function public.cerrar_busqueda_contacto_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.busquedas_contacto_v2 set telefono=null,terminada_en=now(),cerrada_por=(select u.id from auth.users u where u.id=auth.uid())
    where mascota_id=new.id and terminada_en is null;
  return new;
end $$;
drop trigger if exists al_terminar_busqueda_contacto_v2 on public.mascotas;
create trigger al_terminar_busqueda_contacto_v2 after update of modo_perdida on public.mascotas for each row
  when (old.modo_perdida and not new.modo_perdida) execute function public.cerrar_busqueda_contacto_v2();

-- Apuntar el fin y avisar, sin comprobar permisos: eso lo hacen las dos funciones siguientes
CREATE OR REPLACE FUNCTION public.anotar_fin_busqueda_v2(p_mascota_id uuid, p_volvio boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_mascota public.mascotas%rowtype;
  v_perdida timestamptz;
  v_fin timestamptz;
begin
  perform public.apuntar('busqueda_resultado', case when p_volvio then 'volvio' else 'otro' end);

  select * into v_mascota from public.mascotas where id = p_mascota_id;
  if v_mascota.modo_perdida then
    return;   -- sigue en búsqueda: no hay nada que celebrar todavía
  end if;
  select max(creado_en) into v_perdida from public.avisos where mascota_id = p_mascota_id and tipo = 'perdida';
  select max(creado_en) into v_fin from public.avisos
    where mascota_id = p_mascota_id and tipo in ('en_casa', 'busqueda_quitada');
  if v_perdida is null or (v_fin is not null and v_fin >= v_perdida) then
    return;   -- nunca se les dijo que se había perdido, o ya se les dijo que terminó
  end if;
  insert into public.avisos (propietario_id, mascota_id, tipo, creado_por)
  values (v_mascota.propietario_id, p_mascota_id,
          case when p_volvio then 'en_casa' else 'busqueda_quitada' end, auth.uid());
end;
$function$;
create or replace function public.registrar_fin_busqueda(p_mascota_id uuid,p_volvio boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if public.es_mi_mascota(p_mascota_id::text) then perform public.anotar_fin_busqueda_v2(p_mascota_id,p_volvio); end if;
end $$;
-- Como en el SQL 85, y también quien empezó la búsqueda como contacto
CREATE OR REPLACE FUNCTION public.finalizar_busqueda_v2(p_mascota uuid, p_volvio boolean, p_desde timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.mascotas;
begin
  if p_mascota is null or p_volvio is null then raise exception 'NO_ES_TU_MASCOTA'; end if;
  select * into m from public.mascotas where id=p_mascota for update;
  if not found or not (public.es_mi_mascota(p_mascota::text) or (public.cuido_de_mascota(p_mascota::text)
    and coalesce(auth.uid()=(select b.usuario_id from public.busquedas_contacto_v2 b where b.mascota_id=p_mascota
      and (not m.modo_perdida or (b.perdida_desde=m.perdida_desde and b.terminada_en is null)) order by b.perdida_desde desc limit 1),false))) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if m.modo_perdida then
    if p_desde is not null and m.perdida_desde is distinct from p_desde then return 'otra'; end if;
    update public.mascotas set modo_perdida=false where id=p_mascota;
  elsif coalesce((select a.tipo<>'perdida' from public.avisos a where a.mascota_id=p_mascota
      and a.tipo in ('perdida','en_casa','busqueda_quitada') order by a.creado_en desc,a.tipo='perdida' limit 1),true) then
    return 'ya_estaba';
  end if;
  perform public.anotar_fin_busqueda_v2(p_mascota,p_volvio);
  return 'finalizada';
end $function$;
-- Como en el SQL 63, y también quien lleva la búsqueda
CREATE OR REPLACE FUNCTION public.renovar_mapa_busqueda_v2(p_mascota uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare m public.mascotas; yo uuid:=auth.uid();
begin
  if yo is null or not (public.es_mi_mascota(p_mascota::text) or exists(select 1 from public.busqueda_de_contacto_v2(p_mascota) b where b.usuario_id=yo)) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  select * into m from public.mascotas where id=p_mascota for update;
  if not found or not (public.es_mi_mascota(p_mascota::text) or exists(select 1 from public.busqueda_de_contacto_v2(p_mascota) b where b.usuario_id=yo)) then raise exception 'NO_ES_TU_MASCOTA'; end if;
  if not m.modo_perdida or not m.avisar_comunidad or m.zona_latitud is null or m.zona_longitud is null or m.perdida_desde is null
    then raise exception 'MAPA_NO_DISPONIBLE'; end if;
  if m.difusion_bloqueada_en is not null then raise exception 'DIFUSION_RETIRADA'; end if;
  if not exists(select 1 from auth.users u where u.id=yo and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false))
    then raise exception 'DIFUSION_CONFIRMA_EMAIL'; end if;
  -- Solo cerca de caducar; repetir la petición no extiende otra vez.
  if coalesce(m.mapa_renovado_en,m.perdida_desde)>now()-interval '25 days' then
    return coalesce(m.mapa_renovado_en,m.perdida_desde);
  end if;
  update public.mascotas set mapa_renovado_en=now() where id=m.id;
  return now();
end $function$;
-- Como en el SQL 34, con el teléfono de quien lleva la búsqueda
CREATE OR REPLACE FUNCTION public.ver_placa(p_codigo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  m public.mascotas;
  tel text;
  tel_titular text;
  b public.busquedas_contacto_v2;
  datos jsonb := '[]'::jsonb;
  campo text;
  valor text;
  con_marca boolean;
  compartido boolean := exists (select 1 from public.mascotas where codigo_compartir = upper(p_codigo));
  niveles text[];
begin
  select * into m from public.mascotas where codigo_placa = public.codigo_real(p_codigo, 'placa');
  if not found then
    return null;
  end if;
  -- Qué niveles se enseñan ahora: Público siempre; Modo búsqueda solo si está en búsqueda
  niveles := case when m.modo_perdida then array['todos', 'busqueda'] else array['todos'] end;

  foreach campo in array array['sexo', 'raza', 'fecha_nacimiento', 'senas', 'alergias',
      'veterinario_nombre', 'veterinario_telefono', 'dieta', 'cuidados', 'medicacion', 'microchip'] loop
    if m.visibilidad ->> campo = any (niveles) then
      valor := to_jsonb(m) ->> campo;
      if valor is not null and valor <> '' then
        datos := datos || jsonb_build_object('campo', campo, 'valor', valor);
      end if;
    end if;
  end loop;

  -- El teléfono solo se ve al escanear la placa, nunca desde un enlace compartido o el mapa
  -- Si la busca el contacto que la cuidaba, el suyo; el de la persona titular, solo si puede atender
  select * into b from public.busqueda_de_contacto_v2(m.id);
  if not compartido and (m.telefono_en_placa = 'siempre' or (m.telefono_en_placa = 'perdida' and m.modo_perdida))
     and (b.usuario_id is null or b.titular_atiende) then
    select telefono into tel_titular from public.propietarios where id = m.propietario_id;
  end if;
  tel := coalesce(case when not compartido then b.telefono end, tel_titular);

  con_marca := exists (select 1 from jsonb_array_elements(m.fotos) f where f ? 'perfil');

  return jsonb_build_object(
    'nombre', m.nombre,
    'especie', m.especie,
    'modo_perdida', m.modo_perdida,
    'perdida_desde', case when m.modo_perdida then m.perdida_desde end,
    'mensaje_perdida', case when m.modo_perdida then m.mensaje_perdida end,
    'zona', case when m.modo_perdida and m.zona_latitud is not null
                 then jsonb_build_object('latitud', round(m.zona_latitud::numeric, 4),
                                         'longitud', round(m.zona_longitud::numeric, 4), 'radio_m', 500) end,
    'telefono', tel,
    'la_busca_un_contacto', b.usuario_id is not null,
    'telefono_titular', case when tel is distinct from tel_titular then tel_titular end,   -- solo cuando salen los dos
    'compartido', compartido,
    'datos', datos,
    'extras', coalesce((select jsonb_agg(jsonb_build_object('nombre', e ->> 'nombre', 'valor', e ->> 'valor'))
                        from jsonb_array_elements(m.campos_extra) e
                        where e ->> 'visibilidad' = any (niveles)), '[]'::jsonb),
    'fotos', coalesce((select jsonb_agg(jsonb_build_object('ruta', f ->> 'ruta', 'descripcion', f ->> 'descripcion',
                                                           'tipo', f ->> 'tipo',
                                                           'principal', case when con_marca
                                                                             then coalesce((f ->> 'perfil')::boolean, false)
                                                                             else n = 1 end) order by n)
                       from jsonb_array_elements(m.fotos) with ordinality as x(f, n)
                       where f ->> 'visibilidad' = any (niveles)), '[]'::jsonb)
  );
end;
$function$;
-- Como en el SQL 54 y siguientes, y el escaneo llega también a quien lleva la búsqueda
CREATE OR REPLACE FUNCTION public.destinatarios_evento_v2(p_evento uuid)
 RETURNS TABLE(destinatario text, usuario_id uuid, persona_id uuid, alcance text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with contexto as (
    select e.id evento,e.tipo evento_tipo,e.cadena_id,e.ronda,e.creado_en evento_en,
      a.id aviso,a.tipo aviso_tipo,a.propietario_id,a.mascota_id,a.ronda_cadena,
      a.terminado_en,a.resuelto_en,a.cadena_agotada_en,a.creado_por,a.cobertura_individual,a.es_prueba,a.creado_en aviso_en,
      (e.tipo='nuevo' and a.mascota_id is not null and a.tipo in ('perdida','en_casa','busqueda_quitada','encontrada')) aviso_de_mascota
    from public.eventos_aviso_v2 e join public.avisos a on a.id=e.aviso_id
    where e.id=p_evento and e.caduca_en>now()
      and (e.tipo in ('nuevo','estoy_bien') or (a.terminado_en is null and (e.tipo='aportacion' or e.ronda=a.ronda_cadena)))
      and not (e.tipo='nuevo' and a.tipo='accidente' and a.terminado_en is not null)
      and (e.tipo<>'sin_respuesta' or (a.cadena_agotada_en is not null and e.clave=a.id||':sin_respuesta:'||a.ronda_cadena||':'||(select coalesce(max(ac.paso),0) from public.avisos_cadena ac where ac.aviso_id=a.id)))
      and (e.tipo<>'me_encargo' or a.resuelto_en is not null)
      and (e.tipo<>'cobertura_perdida' or a.resuelto_en is null)
  ), mascotas_afectadas as (
    select c.evento,m.id mascota,m.propietario_id titular
    from contexto c join public.mascotas m on
      m.id=c.mascota_id
      or (c.aviso_tipo='accidente' and exists(
        select 1 from public.avisos_mascotas am where am.aviso_id=c.aviso and am.mascota_id=m.id))
      or (c.aviso_tipo='casa' and (m.propietario_id=c.propietario_id or exists(
        select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id)))
    -- El propietario original debe conservar acceso a la mascota, también al reintentar.
    where m.propietario_id=c.propietario_id or exists(
      select 1 from public.mascota_propietarios mp where mp.mascota_id=m.id and mp.usuario_id=c.propietario_id)
  ), candidatos as (
    select c.propietario_id usuario,null::uuid persona,'propietario' rol,1 prioridad
      from contexto c where c.evento_tipo<>'paso'
    union all
    select ma.titular,null::uuid,'copropietario',2
      from contexto c join mascotas_afectadas ma on ma.evento=c.evento
      where c.evento_tipo<>'paso' and c.aviso_tipo<>'confianza_baja' and ma.titular<>c.propietario_id
    union all
    select mp.usuario_id,null::uuid,'copropietario',2
      from contexto c join mascotas_afectadas ma on ma.evento=c.evento
      join public.mascota_propietarios mp on mp.mascota_id=ma.mascota
      where c.evento_tipo<>'paso' and c.aviso_tipo<>'confianza_baja' and mp.usuario_id<>c.propietario_id
    union all
    select pc.usuario_id,pc.id,'contacto',3
      from contexto c join public.personas_confianza pc on pc.estado='aceptada' and (pc.propietario_id=c.propietario_id
        or (c.aviso_de_mascota and exists(select 1 from public.contactos_vigentes_mascota_v2(c.mascota_id) cm where cm.id=pc.id)))
      where (pc.usuario_id is not null or nullif(btrim(pc.email),'') is not null)
      and (
        (c.evento_tipo='paso' and c.terminado_en is null and c.resuelto_en is null and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.id=c.cadena_id and ac.persona_id=pc.id and ac.respuesta is null
            and am.cubierta_por is null and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)))
        or (c.evento_tipo in ('sin_respuesta','me_encargo','estoy_bien') and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.aviso_id=c.aviso and ac.persona_id=pc.id and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)
            and (c.evento_tipo='estoy_bien'
              or (c.evento_tipo='me_encargo' and ac.respuesta is null)
              or (c.evento_tipo='sin_respuesta' and ac.ronda=c.ronda and not ac.repregunta and ac.respuesta is null and am.cubierta_por is null))))
        -- Información nueva: a quien tiene mascotas a su cargo o aún puede ayudar. Pasadas doce
        -- horas puede ser otro accidente: también a quien dijo que no podía.
        or (c.evento_tipo='aportacion' and exists(
          select 1 from public.avisos_cadena ac join public.avisos_mascotas am on am.aviso_id=c.aviso
          where ac.aviso_id=c.aviso and ac.persona_id=pc.id and am.mascota_id=any(ac.mascotas_ofrecidas)
            and public.cuidador_elegible_aviso(c.aviso,pc.id,am.mascota_id)
            and (c.evento_en>c.aviso_en+interval '12 hours' or am.cubierta_por=ac.id
              or (am.cubierta_por is null and ac.respuesta is null))))
        or (c.evento_tipo='nuevo' and exists(
          select 1 from mascotas_afectadas ma join public.confianza_mascotas cm on cm.mascota_id=ma.mascota
          join public.mascotas m on m.id=ma.mascota
          where ma.evento=c.evento and cm.persona_id=pc.id
            and (not c.aviso_de_mascota or exists(select 1 from public.contactos_vigentes_mascota_v2(ma.mascota) cv where cv.id=pc.id))
            and (c.aviso_tipo in ('casa','perdida','en_casa','busqueda_quitada')
              or (c.aviso_tipo='encontrada' and m.modo_perdida))))
      )
    union all
    -- Han escaneado su placa: también a quien lleva la búsqueda, si la empezó como contacto (SQL 91)
    select pc.usuario_id,pc.id,'contacto',3
      from contexto c cross join lateral public.busqueda_de_contacto_v2(c.mascota_id) b
      join public.contactos_vigentes_mascota_v2(c.mascota_id) cv on cv.usuario_id=b.usuario_id
      join public.personas_confianza pc on pc.id=cv.id
      where c.evento_tipo='nuevo' and c.aviso_tipo='escaneo'
    union all
    -- Le llegó el aviso, pero ya no puede ver las mascotas (dejó de ser contacto, o se borraron): solo se le dice que ha terminado.
    select distinct t.usuario_id,pc.id,'contacto',4
      from contexto c join public.eventos_aviso_v2 pe on pe.aviso_id=c.aviso and pe.tipo in ('paso','sin_respuesta')
      join public.entregas_aviso_v2 t on t.evento_id=pe.id and t.alcance='contacto' and t.estado='aceptada'
      left join public.personas_confianza pc on pc.id=t.persona_id and pc.propietario_id=c.propietario_id and pc.estado='aceptada'
      where c.evento_tipo='estoy_bien' and c.aviso_tipo='accidente' and (t.usuario_id is not null or nullif(btrim(pc.email),'') is not null)
  ), identificados as (
    select coalesce('u:'||usuario,'p:'||persona) identidad,usuario,persona,rol,prioridad
    from candidatos cross join contexto c
    where (usuario is not null or persona is not null)
      -- En un simulacro solo se avisa a los contactos. Quien pulsa «Estoy bien» ya lo sabe.
      and (rol='contacto' or not c.es_prueba)
      and not (rol='propietario' and c.evento_tipo='estoy_bien')
      and not (rol='copropietario' and c.evento_tipo='aportacion')
  ), por_identidad as (
    select distinct on (i.identidad) i.identidad,i.usuario,i.persona,i.rol,i.prioridad
    from identificados i cross join contexto c
    where not (c.aviso_tipo in ('perdida','en_casa','busqueda_quitada')
      and i.usuario is not distinct from c.creado_por and c.creado_por is not null)
    order by i.identidad,i.prioridad,i.persona nulls first
  ), por_correo as (
    select i.*, case when c.aviso_de_mascota and i.usuario is null
      then 'e:'||encode(extensions.digest(lower(btrim(pc.email)),'sha256'),'hex') else i.identidad end agrupacion
    from por_identidad i cross join contexto c
    left join public.personas_confianza pc on pc.id=i.persona
    where not (c.aviso_de_mascota and i.usuario is null and exists(
      select 1 from auth.users u
      where u.email_confirmed_at is not null and lower(btrim(u.email))=lower(btrim(pc.email))
        and ((c.aviso_tipo in ('perdida','en_casa','busqueda_quitada') and u.id=c.creado_por)
          or exists(select 1 from por_identidad j where j.usuario=u.id))))
  )
  select distinct on (i.agrupacion) i.agrupacion,i.usuario,i.persona,i.rol
  from por_correo i
  order by i.agrupacion,i.prioridad,i.persona nulls first;
$function$;
-- Como en el SQL 90, con quién lleva la búsqueda
CREATE OR REPLACE FUNCTION public.contexto_envio_v2(p_entrega uuid, p_lease uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c jsonb; e public.eventos_aviso_v2; a public.avisos; b public.busquedas_contacto_v2;
begin
  c:=public.contexto_entrega_v2(p_entrega,p_lease);
  if c is null then return null; end if;
  select x.* into e from public.eventos_aviso_v2 x join public.entregas_aviso_v2 t on t.evento_id=x.id where t.id=p_entrega;
  select * into a from public.avisos where id=e.aviso_id;
  if a.tipo='perdida' and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida and m.perdida_desde<=a.creado_en+interval '1 minute') then return null; end if;
  if a.tipo='escaneo' and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida) then return null; end if;
  -- Quién lleva la búsqueda, si la empezó un contacto: cambia lo que se dice a cada persona
  if a.tipo in ('encontrada','escaneo','perdida','en_casa','busqueda_quitada') then
    select x.* into b from public.busquedas_contacto_v2 x where x.mascota_id=a.mascota_id
      and x.perdida_desde<=a.creado_en+interval '1 minute' and coalesce(x.terminada_en,'infinity')>=a.creado_en
      and (x.terminada_en is not null or exists(select 1 from public.busqueda_de_contacto_v2(a.mascota_id)))
      order by x.perdida_desde desc limit 1;
    if found then
      c:=c||jsonb_build_object('busca',jsonb_build_object('nombre',public.nombre_de_quien_busca_v2(b.mascota_id,b.usuario_id),'telefono',b.telefono,
        'soy_yo',exists(select 1 from public.entregas_aviso_v2 t where t.id=p_entrega and t.usuario_id=b.usuario_id),
        'cerrada',a.tipo in ('en_casa','busqueda_quitada') and a.creado_por is not distinct from b.usuario_id));
    end if;
  end if;
  return c||jsonb_build_object(
    -- Lo de una misma búsqueda va junto, aunque «se ha perdido» y «ya está en casa» sean alertas distintas
    'grupo',case when a.tipo in ('perdida','en_casa','busqueda_quitada') then 'busqueda-'||a.mascota_id else 'aviso-'||a.id end,
    'version',floor(extract(epoch from e.creado_en)*1000)::bigint,
    'segundos',greatest(60,least(case when a.es_prueba then 3600 else 86400 end,floor(extract(epoch from e.caduca_en-now()))))::integer);
end $function$;

-- Permisos
revoke all on function public.busqueda_de_contacto_v2(uuid),public.nombre_de_quien_busca_v2(uuid,uuid),public.telefono_de_busqueda_v2(text),
  public.cerrar_busqueda_contacto_v2(),public.anotar_fin_busqueda_v2(uuid,boolean) from public,anon,authenticated;
revoke all on function public.empezar_busqueda_contacto_v2(uuid,double precision,double precision,boolean,text,text,boolean),
  public.cambiar_busqueda_contacto_v2(uuid,jsonb),public.mostrar_telefono_titular_v2(uuid,boolean),public.busquedas_de_contactos_v2() from public,anon;
grant execute on function public.empezar_busqueda_contacto_v2(uuid,double precision,double precision,boolean,text,text,boolean),
  public.cambiar_busqueda_contacto_v2(uuid,jsonb),public.mostrar_telefono_titular_v2(uuid,boolean),public.busquedas_de_contactos_v2() to authenticated;
commit;

-- Para volver atrás: publica la web anterior. El SQL puede quedarse: sin la web nueva nadie puede empezar una búsqueda así.
