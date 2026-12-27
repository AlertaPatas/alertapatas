-- 78: base para los 60 días de prueba y el producto físico. APAGADA: no cambia nada para nadie.
--   · Un solo sitio decide qué incluye cada identificador, siempre en el servidor y con su reloj.
--   · Mientras «activo» sea falso, todo está incluido, no corre ningún plazo y no se envía ningún recordatorio.
--   · Lo esencial (fichas, contactos, emergencias, hallazgos, búsqueda, Comunidad, hogar, QR y PDF) no pasa por aquí: no se puede recortar.
--   · No usa los ajustes antiguos de suscripción ni guarda precios o pagos.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 77. Se puede repetir.
begin;
do $$ begin
  if to_regclass('public.claves_activacion_v2') is null then raise exception 'Aplica primero el SQL 77'; end if;
end $$;

create table if not exists public.comercial_v2(
  unica boolean primary key default true check(unica),
  activo boolean not null default false,
  activo_desde timestamptz,                               -- las cuentas anteriores conservan todo salvo que acepten las condiciones nuevas
  dias_prueba integer not null default 60 check(dias_prueba between 30 and 365),
  hay_stock boolean not null default false,               -- sin nada que comprar, la prueba se prorroga
  recordatorios boolean not null default false,
  -- Qué identificadores completa cada producto. La placa, solo su mascota. PENDIENTE de decidir para el kit completo.
  alcance jsonb not null default '{"placa":["placa"],"tarjeta":["tarjeta"],"cartel":["cartel"]}'::jsonb,
  check(not activo or activo_desde is not null)
);
insert into public.comercial_v2(unica) values(true) on conflict do nothing;
create table if not exists public.prueba_cuenta_v2(
  usuario_id uuid primary key references public.propietarios(id) on delete cascade,
  iniciada_en timestamptz, motivo text check(motivo in ('tarjeta','cartel','placa')),
  condiciones_aceptadas_en timestamptz
);
create table if not exists public.recordatorios_prueba_v2(
  usuario_id uuid not null references public.propietarios(id) on delete cascade, dia integer not null check(dia in (30,53,60)),
  enviado_en timestamptz not null default now(), primary key(usuario_id,dia)
);
alter table public.comercial_v2 enable row level security;
alter table public.prueba_cuenta_v2 enable row level security;
alter table public.recordatorios_prueba_v2 enable row level security;
revoke all on public.comercial_v2,public.prueba_cuenta_v2,public.recordatorios_prueba_v2 from public,anon,authenticated;

-- El reloj es de la cuenta y arranca una vez: al preparar por primera vez un identificador.
-- Otro PDF, otro QR, otra mascota, otro móvil u otra persona en la ficha no lo reinician.
create or replace function public.empezar_prueba_v2(p_usuario uuid,p_motivo text) returns void
language sql security definer set search_path='' as $$
  insert into public.prueba_cuenta_v2(usuario_id,iniciada_en,motivo)
    select p_usuario,now(),p_motivo from public.comercial_v2 where activo
  on conflict(usuario_id) do update set iniciada_en=excluded.iniciada_en,motivo=excluded.motivo where public.prueba_cuenta_v2.iniciada_en is null; $$;
create or replace function public.empezar_prueba_al_preparar_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='propietarios' then
    if new.tarjeta_preparada is not null and new.tarjeta_preparada is distinct from old.tarjeta_preparada then perform public.empezar_prueba_v2(new.id,'tarjeta');
    elsif new.cartel_mascotas is distinct from old.cartel_mascotas or new.cartel_qr is distinct from old.cartel_qr then perform public.empezar_prueba_v2(new.id,'cartel'); end if;
  elsif new.placa='impresa' and new.placa is distinct from old.placa then perform public.empezar_prueba_v2(new.propietario_id,'placa'); end if;
  return null;
end $$;
drop trigger if exists al_preparar_empezar_prueba_v2 on public.propietarios;
create trigger al_preparar_empezar_prueba_v2 after update of tarjeta_preparada,cartel_mascotas,cartel_qr on public.propietarios
  for each row execute function public.empezar_prueba_al_preparar_v2();
drop trigger if exists al_preparar_empezar_prueba_v2 on public.mascotas;
create trigger al_preparar_empezar_prueba_v2 after update of placa on public.mascotas
  for each row execute function public.empezar_prueba_al_preparar_v2();

-- Qué hay en ese momento. p_usuario = titular; p_tipo = 'tarjeta' | 'cartel' | 'placa' (con su mascota).
create or replace function public.derechos_v2(p_usuario uuid,p_tipo text,p_mascota uuid default null,p_momento timestamptz default now()) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('estado',e.estado,'completo',e.estado<>'basico','termina_en',case when e.estado='prueba' then e.fin end)
  from (select t.iniciada_en+make_interval(days=>c.dias_prueba) fin,case
      when not c.activo then 'sin_limites'
      when exists(select 1 from public.codigos_fisicos f where f.activado_en<=p_momento and (f.revocado_en is null or f.revocado_en>p_momento) and f.liberado_en is null
        and c.alcance->f.tipo ? p_tipo and case when f.tipo='placa' then f.mascota_id=p_mascota else f.usuario_id=p_usuario end) then 'fisico'
      when p.creado_en<c.activo_desde and t.condiciones_aceptadas_en is null then 'anterior'
      when t.iniciada_en is null then 'sin_empezar'
      when p_momento<t.iniciada_en+make_interval(days=>c.dias_prueba) then 'prueba'
      when not c.hay_stock then 'prorroga'
      else 'basico' end estado
    from public.comercial_v2 c join public.propietarios p on p.id=p_usuario left join public.prueba_cuenta_v2 t on t.usuario_id=p.id) e; $$;

-- Un aviso conserva lo que había cuando empezó, aunque el plazo termine a mitad.
create or replace function public.derechos_aviso_v2(p_aviso uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select public.derechos_v2(coalesce(m.propietario_id,a.propietario_id),
    case when a.tipo in ('accidente','objeto_encontrado') then 'tarjeta' when a.tipo='casa' then 'cartel' else 'placa' end,a.mascota_id,
    case when m.modo_perdida then least(a.creado_en,m.perdida_desde) else a.creado_en end)
  from public.avisos a left join public.mascotas m on m.id=a.mascota_id where a.id=p_aviso; $$;

create or replace function public.mis_derechos_v2() returns jsonb
language sql stable security definer set search_path='' as $$
  select case when not c.activo then '{"activo":false}'::jsonb else jsonb_build_object('activo',true,
    'tarjeta',public.derechos_v2((select auth.uid()),'tarjeta'),'cartel',public.derechos_v2((select auth.uid()),'cartel'),
    'placas',coalesce((select jsonb_object_agg(m.id,public.derechos_v2(m.propietario_id,'placa',m.id)) from public.mascotas m where public.es_mi_mascota(m.id::text)),'{}'::jsonb)) end
  from public.comercial_v2 c where (select auth.uid()) is not null; $$;

-- A quién tocaría recordárselo. No envía nada; nunca a quien tiene una emergencia o una búsqueda abierta.
create or replace function public.recordatorios_pendientes_v2() returns table(usuario_id uuid,dia integer)
language sql stable security definer set search_path='' as $$
  select t.usuario_id,max(d.dia)::integer from public.comercial_v2 c join public.prueba_cuenta_v2 t on t.iniciada_en is not null
    cross join (values(30),(53),(60)) d(dia)
  where c.activo and c.recordatorios and c.hay_stock and now()>=t.iniciada_en+make_interval(days=>d.dia) and now()<t.iniciada_en+make_interval(days=>d.dia+7)
    and public.derechos_v2(t.usuario_id,'tarjeta')->>'estado' in ('prueba','basico')
    and not exists(select 1 from public.recordatorios_prueba_v2 r where r.usuario_id=t.usuario_id and r.dia>=d.dia)
    and not exists(select 1 from public.avisos a where a.propietario_id=t.usuario_id and a.tipo='accidente' and a.terminado_en is null and a.eliminada_en is null)
    and not exists(select 1 from public.mascotas m where m.propietario_id=t.usuario_id and m.modo_perdida)
  group by t.usuario_id; $$;

-- La única diferencia preparada: en básico, un objeto encontrado llega por email y a la bandeja, sin notificación al móvil.
CREATE OR REPLACE FUNCTION public.planificar_evento_v2(p_evento uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.eventos_aviso_v2;
begin
  select * into e from public.eventos_aviso_v2 where id=p_evento for update;
  if not found or e.planificado_en is not null then return; end if;
  insert into public.entregas_aviso_v2(evento_id,destinatario,usuario_id,persona_id,alcance,canal,suscripcion_id,clave)
  select e.id,d.destinatario,d.usuario_id,d.persona_id,d.alcance,'email',null,e.id||':'||d.destinatario||':email'
    from public.destinatarios_evento_v2(e.id) d
  union all
  select e.id,d.destinatario,d.usuario_id,d.persona_id,d.alcance,'push',s.id,e.id||':'||d.destinatario||':push:'||s.id
    from public.destinatarios_evento_v2(e.id) d join public.suscripciones_push s on s.usuario_id=d.usuario_id
    where not exists(select 1 from public.avisos a where a.id=e.aviso_id and a.tipo='objeto_encontrado' and not (public.derechos_aviso_v2(a.id)->>'completo')::boolean)
  on conflict(clave) do nothing;
  -- Contacto sin email ni móvil con notificaciones: no hacer esperar a los siguientes.
  if e.tipo='paso' and not exists(select 1 from public.entregas_aviso_v2 t where t.evento_id=e.id) then
    update public.avisos_cadena set sin_entrega_en=now() where id=e.cadena_id and respuesta is null and sin_entrega_en is null;
  end if;
  update public.eventos_aviso_v2 set planificado_en=now() where id=e.id;
end $function$;

revoke all on function public.empezar_prueba_v2(uuid,text),public.empezar_prueba_al_preparar_v2(),public.derechos_v2(uuid,text,uuid,timestamptz),public.derechos_aviso_v2(uuid),public.mis_derechos_v2(),public.recordatorios_pendientes_v2() from public,anon,authenticated;
grant execute on function public.mis_derechos_v2() to authenticated;
commit;

-- Para comprobar que está apagado: select activo,hay_stock,recordatorios from public.comercial_v2;   -- f, f, f
-- Para volver atrás: repetir planificar_evento_v2 del SQL 67 y borrar los dos disparadores «al_preparar_empezar_prueba_v2».
