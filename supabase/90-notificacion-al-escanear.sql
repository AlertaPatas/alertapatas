-- 90: notificación al móvil cuando alguien escanea la placa de una mascota que se está buscando.
--   · Hasta ahora esa alerta solo se veía al entrar en Alertas. Ahora llega a su familia (quien la gestiona y quien la comparte),
--     sin email. Los contactos de confianza no la reciben.
--   · Sigue habiendo como mucho una cada 10 minutos por mascota (ajuste «placa_minutos_entre_escaneos»).
--   · Si ya ha vuelto a casa cuando toca enviarla, no sale.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 89 y DESPUÉS de desplegar «procesar-avisos»:
-- la función anterior diría «Han encontrado a…» en vez de «Han escaneado…». Se puede repetir.
begin;
do $$ begin
  if to_regclass('public.enlaces_confianza_v2') is null then raise exception 'Falta el SQL 89'; end if;
end $$;

-- Como en el SQL 83, con «solo_movil».
CREATE OR REPLACE FUNCTION public.planificar_evento_v2(p_evento uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare e public.eventos_aviso_v2; callado boolean; solo_movil boolean;
begin
  select * into e from public.eventos_aviso_v2 where id=p_evento for update;
  if not found or e.planificado_en is not null then return; end if;
  -- Lo que no corre prisa, en básico, solo se ve al entrar en la cuenta (se cambia en el panel). Una emergencia, nunca.
  select exists(select 1 from public.avisos a where a.id=e.aviso_id and a.tipo='objeto_encontrado' and not (public.derechos_aviso_v2(a.id)->>'completo')::boolean)
    and public.ajuste('basico_no_urgentes',0)=0 into callado;
  -- Han escaneado su placa: solo notificación, sin email (Jon, 28-dic)
  select exists(select 1 from public.avisos a where a.id=e.aviso_id and a.tipo='escaneo') into solo_movil;
  insert into public.entregas_aviso_v2(evento_id,destinatario,usuario_id,persona_id,alcance,canal,suscripcion_id,clave)
  select e.id,d.destinatario,d.usuario_id,d.persona_id,d.alcance,'email',null,e.id||':'||d.destinatario||':email'
    from public.destinatarios_evento_v2(e.id) d where not callado and not solo_movil
  union all
  select e.id,d.destinatario,d.usuario_id,d.persona_id,d.alcance,'push',s.id,e.id||':'||d.destinatario||':push:'||s.id
    from public.destinatarios_evento_v2(e.id) d join public.suscripciones_push s on s.usuario_id=d.usuario_id
    where not callado
  on conflict(clave) do nothing;
  -- Contacto sin email ni móvil con notificaciones: no hacer esperar a los siguientes.
  if e.tipo='paso' and not exists(select 1 from public.entregas_aviso_v2 t where t.evento_id=e.id) then
    update public.avisos_cadena set sin_entrega_en=now() where id=e.cadena_id and respuesta is null and sin_entrega_en is null;
  end if;
  update public.eventos_aviso_v2 set planificado_en=now() where id=e.id;
end $function$;
-- Como en el SQL 85, y un escaneo atrasado no sale si ya no se busca.
create or replace function public.contexto_envio_v2(p_entrega uuid,p_lease uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c jsonb; e public.eventos_aviso_v2; a public.avisos;
begin
  c:=public.contexto_entrega_v2(p_entrega,p_lease);
  if c is null then return null; end if;
  select x.* into e from public.eventos_aviso_v2 x join public.entregas_aviso_v2 t on t.evento_id=x.id where t.id=p_entrega;
  select * into a from public.avisos where id=e.aviso_id;
  if a.tipo='perdida' and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida and m.perdida_desde<=a.creado_en+interval '1 minute') then return null; end if;
  if a.tipo='escaneo' and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida) then return null; end if;
  return c||jsonb_build_object(
    -- Lo de una misma búsqueda va junto, aunque «se ha perdido» y «ya está en casa» sean alertas distintas
    'grupo',case when a.tipo in ('perdida','en_casa','busqueda_quitada') then 'busqueda-'||a.mascota_id else 'aviso-'||a.id end,
    'version',floor(extract(epoch from e.creado_en)*1000)::bigint,
    'segundos',greatest(60,least(case when a.es_prueba then 3600 else 86400 end,floor(extract(epoch from e.caduca_en-now()))))::integer);
end $$;

revoke all on function public.planificar_evento_v2(uuid),public.contexto_envio_v2(uuid,uuid) from public,anon,authenticated;
grant execute on function public.contexto_envio_v2(uuid,uuid) to service_role;

drop trigger if exists al_crear_aviso_enviar_email on public.avisos;
create trigger al_crear_aviso_enviar_email after insert on public.avisos for each row
  when (new.tipo in ('encontrada','accidente','casa','perdida','en_casa','busqueda_quitada',
                     'confianza_baja','objeto_encontrado','traspaso_mascota','escaneo'))
  execute function public.avisar_por_email();
commit;

-- Para volver atrás: pega otra vez del SQL 51 el disparador «al_crear_aviso_enviar_email». Lo demás puede quedarse.
