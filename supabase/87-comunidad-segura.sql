-- 87: las alertas a la Comunidad no se pierden ni se repiten, y las denuncias son de una búsqueda concreta.
--   · Cada alerta queda «pendiente» hasta que el proveedor la acepta. Si falla, se vuelve a intentar sola (seis veces, un día como mucho).
--   · Un email no sale dos veces: cada lote tiene un número que no cambia, aunque alguien se dé de baja entre medias.
--   · Las notificaciones llevan su orden: la apertura de una búsqueda, su cierre y la siguiente. Una atrasada no tapa la última.
--   · «Ya está en casa» solo llega a quien recibió la alerta.
--   · Los topes (personas y emails por búsqueda, alertas al día) se cumplen aunque haya varias búsquedas a la vez o se mueva el punto.
--   · Descartar o retirar una denuncia no toca las de otra búsqueda de la misma mascota, y solo se restaura la que se retiró.
--   · La lista del kit tiene un límite por conexión y no dice si un correo ya estaba.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 86 y ANTES de publicar la web y la función alertar-comunidad.
-- La función ya publicada sigue funcionando igual mientras tanto. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.resumen_personas_aviso_v2(uuid)') is null then raise exception 'Aplica primero el SQL 85'; end if;
end $$;

-- ============ 1. Estado de cada alerta ============
alter table public.alertas_comunidad
  add column if not exists envio text not null default 'enviada' check (envio in ('pendiente','enviada','fallida')),   -- las anteriores ya se enviaron
  add column if not exists envio_intentos smallint not null default 0,
  add column if not exists envio_siguiente timestamptz,
  add column if not exists envio_lote integer,          -- los emails de un lote se repiten siempre juntos: el proveedor reconoce el envío y no lo duplica
  add column if not exists cierre text check (cierre in ('pendiente','enviada','fallida')),   -- «ya está en casa»
  add column if not exists cierre_intentos smallint not null default 0,
  add column if not exists cierre_siguiente timestamptz;
create index if not exists alertas_comunidad_por_enviar_v2 on public.alertas_comunidad(envio_siguiente) where envio='pendiente';
create index if not exists alertas_comunidad_por_cerrar_v2 on public.alertas_comunidad(cierre_siguiente) where cierre='pendiente';

-- Quien ya recibe la búsqueda por otro lado: su familia y sus contactos de confianza.
create or replace function public.es_de_la_mascota_v2(p_mascota uuid,p_usuario uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.mascotas m where m.id=p_mascota and m.propietario_id=p_usuario)
    or exists(select 1 from public.mascota_propietarios x where x.mascota_id=p_mascota and x.usuario_id=p_usuario)
    or exists(select 1 from public.contactos_vigentes_mascota_v2(p_mascota) c where c.usuario_id=p_usuario
      or (c.usuario_id is null and exists(select 1 from auth.users u where u.id=p_usuario and u.email_confirmed_at is not null
        and lower(btrim(u.email))=lower(btrim(c.email))))); $$;

-- El orden de cada paso: apertura 1 < cierre 1 < apertura 2… Sale de la propia búsqueda, así que repetirlo no lo cambia.
create or replace function public.version_comunidad_v2(p_desde timestamptz,p_tipo text) returns bigint
language sql immutable set search_path='' as $$
  select floor(extract(epoch from p_desde)*1000)::bigint*2+case p_tipo when 'en_casa' then 1 else 0 end; $$;

-- ¿Sigue teniendo sentido enviarla? Se mira al prepararla, al repetirla y justo antes de enviarla.
create or replace function public.alerta_comunidad_vigente_v2(p_id uuid,p_tipo text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.alertas_comunidad a join public.mascotas m on m.id=a.mascota_id
      join public.comunidad_miembros c on c.usuario_id=a.usuario_id and c.activo
    where a.id=p_id and m.difusion_bloqueada_en is null and not public.es_de_la_mascota_v2(a.mascota_id,a.usuario_id)
      and case p_tipo
        when 'busqueda' then a.envio='pendiente' and m.modo_perdida and m.avisar_comunidad and m.perdida_desde=a.perdida_desde
          and case when a.por_email then c.por_email else c.por_movil end
        when 'en_casa' then a.cierre='pendiente' and not m.modo_perdida and c.por_movil else false end); $$;
create or replace function public.vigentes_comunidad_v2(p_ids uuid[],p_tipo text) returns setof uuid
language sql stable security definer set search_path='' as $$
  select x from unnest(p_ids) x where public.alerta_comunidad_vigente_v2(x,p_tipo); $$;

-- Una alerta que no salió no gasta sitio.
create or replace function public.emails_libres_comunidad_v2(p_mascota uuid, p_desde timestamptz)
returns integer language sql stable security definer set search_path='' as $$
  select greatest(0, public.ajuste('comunidad_emails_por_busqueda', 200)::int - (select count(*)::int
    from public.alertas_comunidad a where a.mascota_id=p_mascota and a.perdida_desde=p_desde and a.por_email and a.envio<>'fallida'));
$$;

-- ============ 2. A quién avisar ============
-- El mismo criterio que en el SQL 83, con un turno único: dos búsquedas a la vez no se saltan los topes.
drop function if exists public.elegir_alerta_comunidad_v2(uuid,text);
create function public.elegir_alerta_comunidad_v2(p_mascota uuid,p_envio text)
returns table(id uuid,usuario_id uuid,por_email boolean,distancia_km real,lote integer,version bigint)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare m public.mascotas; v_dia int:=public.ajuste('comunidad_alertas_dia_max',10)::int; v_personas int; v_km numeric; v_emails int; v_lote int;
begin
  perform pg_advisory_xact_lock(hashtextextended('comunidad',0));
  select * into m from public.mascotas where id=p_mascota;
  if not found or not m.modo_perdida or not m.avisar_comunidad
     or m.busqueda_latitud is null or m.perdida_desde is null or m.difusion_bloqueada_en is not null then return; end if;
  if exists(select 1 from public.solicitudes_comunidad_v2 s where s.mascota_id=m.id and s.perdida_desde=m.perdida_desde and s.estado<>'aprobada') then return; end if;
  if not (public.derechos_v2(m.propietario_id,'placa',m.id,m.perdida_desde)->>'completo')::boolean
     and not (public.derechos_v2(m.propietario_id,'placa',m.id)->>'completo')::boolean then v_km:=public.ajuste('basico_comunidad_km',5); end if;
  -- El tope es por búsqueda: mover el punto no lo pone a cero.
  select greatest(0,public.ajuste('comunidad_personas_por_busqueda',1000)::int-count(*) filter(where a.envio<>'fallida')),coalesce(max(a.envio_lote)+1,0)
    into v_personas,v_lote from public.alertas_comunidad a where a.mascota_id=m.id and a.perdida_desde=m.perdida_desde;
  v_emails:=public.emails_libres_comunidad_v2(m.id,m.perdida_desde);
  return query
  with dentro as (
    select z.usuario_id,min(public.distancia_km(z.latitud,z.longitud,m.busqueda_latitud,m.busqueda_longitud)) km
    from public.comunidad_zonas z
    where public.distancia_km(z.latitud,z.longitud,m.busqueda_latitud,m.busqueda_longitud)<=least(z.radio_km,v_km)
    group by z.usuario_id
  ), cerca as (
    select d.usuario_id,d.km,c.por_email,
      c.por_movil and exists(select 1 from public.suscripciones_push s where s.usuario_id=d.usuario_id) movil
    from dentro d join public.comunidad_miembros c on c.usuario_id=d.usuario_id
    where c.activo
      and not exists(select 1 from public.alertas_comunidad y where y.mascota_id=m.id and y.usuario_id=d.usuario_id and y.perdida_desde=m.perdida_desde)
      and not public.es_de_la_mascota_v2(m.id,d.usuario_id)
      and (select count(*) from public.alertas_comunidad a where a.usuario_id=d.usuario_id and a.envio<>'fallida' and a.enviada_en>now()-interval '24 hours')<least(c.max_al_dia,v_dia)
  ), elegidos as (
    select c.usuario_id,c.km,c.movil,row_number() over(partition by c.movil order by c.km,c.usuario_id) orden
    from cerca c where c.movil or c.por_email
  ), nuevos as (
    insert into public.alertas_comunidad(mascota_id,usuario_id,perdida_desde,distancia_km,por_email,envio,envio_intentos,envio_siguiente,envio_lote)
    select m.id,c.usuario_id,m.perdida_desde,c.km::real,not c.movil,p_envio,1,case when p_envio='pendiente' then now()+interval '3 minutes' end,
      case when not c.movil then v_lote+((c.orden-1)/100)::int end
    from elegidos c where c.movil or c.orden<=v_emails order by c.km,c.usuario_id limit v_personas
    on conflict(mascota_id,usuario_id,perdida_desde) do nothing
    returning alertas_comunidad.id,alertas_comunidad.usuario_id,alertas_comunidad.por_email,alertas_comunidad.distancia_km,alertas_comunidad.envio_lote
  ) select n.*,public.version_comunidad_v2(m.perdida_desde,'busqueda') from nuevos n;
end $$;

-- La que usa la función ya publicada: sin seguimiento, como hasta ahora.
create or replace function public.preparar_alerta_comunidad(p_mascota_id uuid)
returns table (usuario_id uuid, por_email boolean, por_movil boolean, distancia_km real)
language sql security definer set search_path='' as $$
  select e.usuario_id,e.por_email,not e.por_email,e.distancia_km from public.elegir_alerta_comunidad_v2(p_mascota_id,'enviada') e; $$;
-- La nueva: quedan pendientes tres minutos, a la espera del resultado.
drop function if exists public.preparar_alerta_comunidad_v2(uuid);
create function public.preparar_alerta_comunidad_v2(p_mascota uuid)
returns table(id uuid,usuario_id uuid,por_email boolean,distancia_km real,lote integer,version bigint)
language sql security definer set search_path='' as $$ select * from public.elegir_alerta_comunidad_v2(p_mascota,'pendiente'); $$;

-- La notificación no ha llegado a ningún dispositivo: email de reserva, dentro del mismo tope. Solo de la búsqueda que sigue en marcha.
create or replace function public.reserva_comunidad_v2(p_ids uuid[]) returns table(id uuid,lote integer)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare m public.mascotas; v_lote int;
begin
  perform pg_advisory_xact_lock(hashtextextended('comunidad',0));
  select x.* into m from public.mascotas x join public.alertas_comunidad a on a.mascota_id=x.id and a.perdida_desde=x.perdida_desde
    where a.id=p_ids[1] and x.modo_perdida and x.difusion_bloqueada_en is null;
  if not found then return; end if;
  select coalesce(max(a.envio_lote)+1,0) into v_lote from public.alertas_comunidad a where a.mascota_id=m.id and a.perdida_desde=m.perdida_desde;
  return query
  update public.alertas_comunidad a set por_email=true,envio_intentos=1,envio_lote=v_lote+((e.n-1)/100)::int   -- el email empieza su propia cuenta
    from (select x.id,row_number() over(order by x.distancia_km,x.usuario_id) n from public.alertas_comunidad x
        join public.comunidad_miembros c on c.usuario_id=x.usuario_id and c.activo and c.por_email
      where x.mascota_id=m.id and x.perdida_desde=m.perdida_desde and x.id=any(p_ids) and not x.por_email and x.envio<>'fallida'
      order by n limit public.emails_libres_comunidad_v2(m.id,m.perdida_desde)) e
    where a.id=e.id returning a.id,a.envio_lote;
end $$;
-- La que usa la función ya publicada.
create or replace function public.emails_reserva_comunidad_v2(p_mascota_id uuid, p_usuarios uuid[])
returns table (usuario_id uuid, distancia_km real)
language sql security definer set search_path='' as $$
  select a.usuario_id,a.distancia_km from public.reserva_comunidad_v2(array(select x.id from public.alertas_comunidad x
      join public.mascotas m on m.id=x.mascota_id and m.perdida_desde=x.perdida_desde where x.mascota_id=p_mascota_id and x.usuario_id=any(p_usuarios))) r
    join public.alertas_comunidad a on a.id=r.id; $$;

-- Un número de lote nuevo para parte de un lote: el proveedor lo ha rechazado entero, o falta una dirección.
-- Se guarda ANTES de enviarlo. Sin respuesta si otro proceso ya lo ha cambiado o ya se envió: entonces no se toca.
create or replace function public.separar_lote_comunidad_v2(p_ids uuid[],p_lote integer) returns setof integer
language plpgsql security definer set search_path='' as $$
declare v_mascota uuid; v_desde timestamptz; v_nuevo int;
begin
  perform pg_advisory_xact_lock(hashtextextended('comunidad',0));
  select mascota_id,perdida_desde into v_mascota,v_desde from public.alertas_comunidad where id=p_ids[1];
  if (select count(*) from public.alertas_comunidad where id=any(p_ids) and mascota_id=v_mascota and perdida_desde=v_desde
    and envio='pendiente' and envio_lote=p_lote)<>cardinality(p_ids) then return; end if;
  select max(envio_lote)+1 into v_nuevo from public.alertas_comunidad where mascota_id=v_mascota and perdida_desde=v_desde;
  update public.alertas_comunidad set envio_lote=v_nuevo where id=any(p_ids);
  return next v_nuevo;
end $$;

-- ============ 3. «Ya está en casa» ============
create or replace function public.preparar_alerta_en_casa(p_mascota_id uuid, p_perdida_desde timestamptz)
returns table (usuario_id uuid, por_email boolean, por_movil boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(hashtextextended('comunidad',0));
  if exists (select 1 from public.mascotas where id=p_mascota_id and (modo_perdida or difusion_bloqueada_en is not null)) then return; end if;
  return query
  with avisados as (
    update public.alertas_comunidad a set en_casa_en=now(),envio=case a.envio when 'pendiente' then 'fallida' else a.envio end   -- lo que no había salido ya no sale
    where a.mascota_id=p_mascota_id and a.perdida_desde=p_perdida_desde and a.en_casa_en is null returning a.usuario_id,a.envio
  )
  select v.usuario_id,false,true from avisados x join public.comunidad_miembros v on v.usuario_id=x.usuario_id
  where x.envio='enviada' and v.activo and v.por_movil
    and exists(select 1 from public.suscripciones_push s where s.usuario_id=v.usuario_id)
    and not public.es_de_la_mascota_v2(p_mascota_id,v.usuario_id);
end $$;
drop function if exists public.preparar_alerta_en_casa_v2(uuid,timestamptz);
create function public.preparar_alerta_en_casa_v2(p_mascota uuid,p_perdida_desde timestamptz)
returns table(id uuid,usuario_id uuid,version bigint) language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare quienes uuid[];
begin
  select array_agg(e.usuario_id) into quienes from public.preparar_alerta_en_casa(p_mascota,p_perdida_desde) e;
  return query update public.alertas_comunidad a set cierre='pendiente',cierre_intentos=1,cierre_siguiente=now()+interval '3 minutes'
    where a.mascota_id=p_mascota and a.perdida_desde=p_perdida_desde and a.usuario_id=any(quienes) returning a.id,a.usuario_id,public.version_comunidad_v2(a.perdida_desde,'en_casa');
end $$;

-- ============ 4. Qué ha pasado con cada envío ============
create or replace function public.resultado_alerta_comunidad_v2(p_ids uuid[],p_tipo text,p_resultado text) returns void
language plpgsql security definer set search_path='' as $$
begin
  if p_tipo not in ('busqueda','en_casa') or p_resultado not in ('enviada','reintento','fallida') then raise exception 'DATOS_NO_VALIDOS'; end if;
  perform pg_advisory_xact_lock(hashtextextended('comunidad',0));
  if p_tipo='busqueda' then
    -- Si terminó la búsqueda mientras salía, quien la ha recibido también recibe la buena noticia.
    update public.alertas_comunidad a set envio=r.nuevo,
        envio_siguiente=case r.nuevo when 'pendiente' then now()+(array[2,5,15,60,180])[least(a.envio_intentos,5)]*interval '1 minute' end,
        cierre=case when r.nuevo='enviada' and a.en_casa_en is not null then 'pendiente' else a.cierre end,
        cierre_siguiente=case when r.nuevo='enviada' and a.en_casa_en is not null then now() else a.cierre_siguiente end
      from (select x.id,case when p_resultado='enviada' then 'enviada' when p_resultado='fallida' or x.envio_intentos>=6 or x.en_casa_en is not null then 'fallida' else 'pendiente' end nuevo
        from public.alertas_comunidad x where x.id=any(p_ids) and (x.envio='pendiente' or (x.envio='fallida' and p_resultado='enviada')) for update) r
      where a.id=r.id;
  else
    update public.alertas_comunidad a set cierre=case when p_resultado='enviada' then 'enviada' when p_resultado='fallida' or a.cierre_intentos>=6 then 'fallida' else 'pendiente' end,
        cierre_siguiente=now()+(array[2,5,15,60,180])[least(a.cierre_intentos,5)]*interval '1 minute'
      where a.id=any(p_ids) and a.cierre='pendiente';
  end if;
end $$;

create or replace function public.hay_comunidad_por_reintentar_v2() returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.alertas_comunidad where envio='pendiente' and envio_siguiente<=now())
    or exists(select 1 from public.alertas_comunidad where cierre='pendiente' and cierre_siguiente<=now()); $$;

-- Lo que toca repetir, reservado tres minutos. Lo que ya no tiene sentido enviar se descarta.
-- Un lote de emails se coge entero o se deja para la siguiente vez: el proveedor lo reconoce por su número.
drop function if exists public.reintentar_alerta_comunidad_v2();
create function public.reintentar_alerta_comunidad_v2()
returns table(tipo text,mascota_id uuid,id uuid,usuario_id uuid,por_email boolean,distancia_km real,lote integer,version bigint,intento smallint)
language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
begin
  perform pg_advisory_xact_lock(hashtextextended('comunidad',0));
  update public.alertas_comunidad a set envio='fallida' where a.envio='pendiente' and a.envio_siguiente<=now()
    and (a.envio_intentos>=6 or a.enviada_en<now()-interval '24 hours' or not public.alerta_comunidad_vigente_v2(a.id,'busqueda'));
  update public.alertas_comunidad a set cierre='fallida' where a.cierre='pendiente' and a.cierre_siguiente<=now()
    and (a.cierre_intentos>=6 or a.en_casa_en<now()-interval '24 hours' or not public.alerta_comunidad_vigente_v2(a.id,'en_casa'));
  return query
  with lotes as (
    select a.mascota_id,a.perdida_desde,a.envio_lote from public.alertas_comunidad a where a.envio='pendiente' and a.por_email
      group by 1,2,3 having max(a.envio_siguiente)<=now() order by min(a.envio_siguiente),1,2,3 limit 4
  ), x as (
    select a.id from public.alertas_comunidad a join lotes l using(mascota_id,perdida_desde,envio_lote) where a.envio='pendiente' and a.por_email
    union all (select a.id from public.alertas_comunidad a where a.envio='pendiente' and not a.por_email and a.envio_siguiente<=now() order by a.envio_siguiente,a.id limit 400)
  )
  update public.alertas_comunidad a set envio_intentos=a.envio_intentos+1,envio_siguiente=now()+interval '3 minutes' from x where a.id=x.id
    returning 'busqueda'::text,a.mascota_id,a.id,a.usuario_id,a.por_email,a.distancia_km,a.envio_lote,public.version_comunidad_v2(a.perdida_desde,'busqueda'),a.envio_intentos;
  return query
  with x as (select a.id from public.alertas_comunidad a where a.cierre='pendiente' and a.cierre_siguiente<=now() order by a.cierre_siguiente,a.id limit 400)
  update public.alertas_comunidad a set cierre_intentos=a.cierre_intentos+1,cierre_siguiente=now()+interval '3 minutes' from x where a.id=x.id
    returning 'en_casa'::text,a.mascota_id,a.id,a.usuario_id,false,a.distancia_km,null::int,public.version_comunidad_v2(a.perdida_desde,'en_casa'),a.cierre_intentos;
end $$;

create or replace function public.revisar_envios_v2() returns void
language plpgsql security definer set search_path='' as $$
begin
  if public.hay_envios_pendientes_v2() then perform public.despertar_trabajador_v2(); end if;
  if public.hay_comunidad_por_reintentar_v2() then perform public.llamar_funcion_v2('alertar-comunidad','{"tipo":"reintentos"}'::jsonb,60000); end if;
end $$;

-- ============ 5. Denuncias, por búsqueda ============
-- Qué búsqueda se retiró. La retirada sigue valiendo para la mascota hasta que se restaura, también si se pierde otra vez.
alter table public.mascotas add column if not exists difusion_bloqueada_desde timestamptz;
create or replace function public.anotar_busqueda_retirada_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.difusion_bloqueada_en is null then new.difusion_bloqueada_desde:=null;
  elsif new.difusion_bloqueada_desde is null then
    new.difusion_bloqueada_desde:=coalesce(new.perdida_desde,(select max(d.perdida_desde) from public.denuncias_busqueda_v2 d where d.mascota_id=new.id),new.difusion_bloqueada_en);
  end if;
  return new;
end $$;
revoke all on function public.anotar_busqueda_retirada_v2() from public,anon,authenticated;
drop trigger if exists anotar_busqueda_retirada_v2 on public.mascotas;
create trigger anotar_busqueda_retirada_v2 before insert or update of difusion_bloqueada_en,difusion_bloqueada_desde on public.mascotas
for each row execute function public.anotar_busqueda_retirada_v2();
update public.mascotas set difusion_bloqueada_desde=null where difusion_bloqueada_en is not null and difusion_bloqueada_desde is null;   -- las de antes: lo rellena el disparador

-- Una fila por búsqueda con denuncias pendientes, y la de la búsqueda retirada aunque no le quede ninguna.
create or replace function public.admin_denuncias_busqueda_v2()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.actual desc,x.pendientes desc,x.bloqueada desc,x.ultima desc nulls last) from (
    select m.id,m.nombre,m.codigo_compartir as codigo,m.modo_perdida,q.perdida_desde,
      m.difusion_bloqueada_en is not null and m.difusion_bloqueada_desde=q.perdida_desde as bloqueada,   -- esta es la búsqueda retirada
      m.difusion_bloqueada_en is not null as retirada,                                                    -- la mascota no se difunde, por esta u otra
      coalesce(m.modo_perdida and m.perdida_desde=q.perdida_desde,false) as actual,                       -- la búsqueda denunciada es la de ahora
      coalesce(d.pendientes,0) as pendientes,d.ultima,coalesce(d.motivos,'[]'::jsonb) as motivos
    from (select mascota_id,perdida_desde from public.denuncias_busqueda_v2 where resuelta_en is null
        union select id,difusion_bloqueada_desde from public.mascotas where difusion_bloqueada_en is not null) q
      join public.mascotas m on m.id=q.mascota_id
      left join lateral (select count(*) pendientes,max(y.creada_en) ultima,jsonb_agg(y.motivo) motivos
        from public.denuncias_busqueda_v2 y where y.mascota_id=q.mascota_id and y.perdida_desde=q.perdida_desde and y.resuelta_en is null) d on true
    order by actual desc,pendientes desc,bloqueada desc,ultima desc nulls last limit 100
  ) x),'[]'::jsonb);
end $$;
drop function if exists public.admin_moderar_busqueda_v2(uuid,text);
-- p_desde: la búsqueda a la que se refiere. «Retirar» solo vale para la que está en marcha y «restaurar», para la que se retiró.
-- Sin ella (la web anterior): la que está en marcha o la que se retiró; y «descartar», todas las de la mascota si no se la busca.
create or replace function public.admin_moderar_busqueda_v2(p_mascota uuid,p_accion text,p_desde timestamptz default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare m public.mascotas; cual timestamptz;
begin
  if not public.es_admin() then raise exception 'SOLO_ADMIN'; end if;
  if p_accion is null or p_accion not in ('retirar','restaurar','descartar') then raise exception 'DENUNCIA_ACCION'; end if;
  select * into m from public.mascotas where id=p_mascota for update;
  if not found then return false; end if;
  cual:=coalesce(p_desde,case when p_accion='restaurar' then m.difusion_bloqueada_desde else m.perdida_desde end);
  if p_accion='retirar' then
    if not m.modo_perdida or m.perdida_desde is distinct from cual then return false; end if;
    update public.mascotas set difusion_bloqueada_en=coalesce(difusion_bloqueada_en,now()),difusion_bloqueada_desde=cual where id=m.id;
  elsif p_accion='restaurar' then
    if m.difusion_bloqueada_en is null or m.difusion_bloqueada_desde is distinct from cual then return false; end if;
    update public.mascotas set difusion_bloqueada_en=null where id=m.id;
  end if;
  update public.denuncias_busqueda_v2 set resuelta_en=now() where mascota_id=m.id and (perdida_desde=cual or cual is null) and resuelta_en is null;
  return true;
end $$;

-- ============ 6. Lista del kit ============
-- Nunca se guarda la dirección de internet: solo una huella que cambia cada día y se elimina.
create table if not exists public.lista_espera_intentos_v2(huella text not null,creado_en timestamptz not null default now());
create index if not exists lista_espera_intentos_idx_v2 on public.lista_espera_intentos_v2(creado_en,huella);
create table if not exists public.lista_espera_sal_v2(dia date primary key,sal uuid not null default gen_random_uuid());
alter table public.lista_espera_intentos_v2 enable row level security; alter table public.lista_espera_sal_v2 enable row level security;
revoke all on public.lista_espera_intentos_v2,public.lista_espera_sal_v2 from public,anon,authenticated;

create or replace function public.frenar_lista_espera_v2() returns trigger
language plpgsql security definer set search_path='' as $$
declare cabeceras jsonb:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb; origen text; marca text;
begin
  if coalesce(auth.role(),'') not in ('anon','authenticated') then return new; end if;   -- desde el panel de Supabase no se limita
  perform pg_advisory_xact_lock(hashtextextended('lista_espera',0));
  delete from public.lista_espera_intentos_v2 where creado_en<now()-interval '1 day';
  delete from public.lista_espera_sal_v2 where dia<current_date;
  insert into public.lista_espera_sal_v2(dia) values(current_date) on conflict do nothing;
  origen:=coalesce(cabeceras->>'cf-connecting-ip',btrim(split_part(cabeceras->>'x-forwarded-for',',',1)),'sin origen');
  select encode(sha256(convert_to(s.sal::text||origen,'UTF8')),'hex') into marca from public.lista_espera_sal_v2 s where s.dia=current_date;
  if (select count(*) from public.lista_espera_intentos_v2 where huella=marca and creado_en>now()-interval '1 hour')>=5
    or (select count(*) from public.lista_espera_intentos_v2 where creado_en>now()-interval '1 hour')>=300 then raise exception 'LISTA_DEMASIADAS'; end if;
  insert into public.lista_espera_intentos_v2(huella) values(marca);
  -- Ya estaba: misma respuesta, para que nadie averigüe qué correos hay.
  if exists(select 1 from public.lista_espera where lower(email)=lower(new.email)) then return null; end if;
  return new;
end $$;
drop trigger if exists frenar_lista_espera_v2 on public.lista_espera;
create trigger frenar_lista_espera_v2 before insert on public.lista_espera for each row execute function public.frenar_lista_espera_v2();

-- ============ 7. Permisos ============
revoke all on function public.es_de_la_mascota_v2(uuid,uuid),public.elegir_alerta_comunidad_v2(uuid,text),public.preparar_alerta_comunidad(uuid),public.preparar_alerta_comunidad_v2(uuid),
  public.emails_reserva_comunidad_v2(uuid,uuid[]),public.reserva_comunidad_v2(uuid[]),public.separar_lote_comunidad_v2(uuid[],integer),
  public.version_comunidad_v2(timestamptz,text),public.alerta_comunidad_vigente_v2(uuid,text),public.vigentes_comunidad_v2(uuid[],text),
  public.preparar_alerta_en_casa(uuid,timestamptz),public.preparar_alerta_en_casa_v2(uuid,timestamptz),
  public.resultado_alerta_comunidad_v2(uuid[],text,text),public.hay_comunidad_por_reintentar_v2(),public.reintentar_alerta_comunidad_v2(),
  public.revisar_envios_v2(),public.emails_libres_comunidad_v2(uuid,timestamptz),public.frenar_lista_espera_v2(),
  public.admin_denuncias_busqueda_v2(),public.admin_moderar_busqueda_v2(uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.preparar_alerta_comunidad(uuid),public.preparar_alerta_comunidad_v2(uuid),public.emails_reserva_comunidad_v2(uuid,uuid[]),
  public.reserva_comunidad_v2(uuid[]),public.separar_lote_comunidad_v2(uuid[],integer),public.vigentes_comunidad_v2(uuid[],text),
  public.preparar_alerta_en_casa(uuid,timestamptz),public.preparar_alerta_en_casa_v2(uuid,timestamptz),public.resultado_alerta_comunidad_v2(uuid[],text,text),
  public.reintentar_alerta_comunidad_v2() to service_role;
grant execute on function public.admin_denuncias_busqueda_v2(),public.admin_moderar_busqueda_v2(uuid,text,timestamptz) to authenticated;
commit;

-- Para volver atrás: función alertar-comunidad anterior; preparar_alerta_comunidad del SQL 83; las de email y «en casa» del 70;
-- revisar_envios_v2 del 67; las de denuncias del 62; y quitar los disparadores frenar_lista_espera_v2 y anotar_busqueda_retirada_v2. Las columnas pueden quedarse.
