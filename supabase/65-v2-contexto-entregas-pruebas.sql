-- 65 · V2: contexto privado y autorización de una petición de transporte por reserva.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.transporte_ventana_v2') is null then raise exception 'Aplica primero la migración 64'; end if;
end $$;
alter table public.entregas_aviso_v2 add column huella_envio text check(huella_envio is null or huella_envio~'^[0-9a-f]{64}$');

-- Solo devuelve destinos expresamente autorizados y una reserva actual.
-- No incluye el relato, coordenadas, teléfonos de terceros ni email del informante.
create function public.contexto_entrega_prueba_v2(p_entrega uuid,p_lease uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare t public.entregas_aviso_v2; e public.eventos_aviso_v2; a public.avisos; d record;
  v_email text; v_token text; v_movil jsonb; resultado jsonb;
begin
  select * into t from public.entregas_aviso_v2 where id=p_entrega and lease_id=p_lease
    and estado='en_proceso' and lease_hasta>now()+interval '15 seconds';
  if not found or not public.evento_en_ventana_prueba_v2(t.evento_id)
    or not exists(select 1 from public.transporte_ventana_v2 v where v.hasta>now()+interval '15 seconds')
    then return null; end if;
  select * into d from public.destino_vigente_entrega_v2(t.id);
  if not found then return null; end if;
  select * into e from public.eventos_aviso_v2 where id=t.evento_id;
  select * into a from public.avisos where id=e.aviso_id;
  if d.usuario_id is not null then
    select lower(btrim(u.email)) into v_email from auth.users u
      where u.id=d.usuario_id and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false);
  elsif d.persona_id is not null then
    select lower(btrim(p.email)) into v_email from public.personas_confianza p where p.id=d.persona_id and p.estado='aceptada';
  end if;
  if v_email is null or not exists(select 1 from public.transporte_emails_v2 x where x.email=v_email) then return null; end if;
  if t.canal='push' then
    select jsonb_build_object('endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth) into v_movil
      from public.suscripciones_push s join public.transporte_dispositivos_v2 x on x.suscripcion_id=s.id
      where s.id=t.suscripcion_id and s.usuario_id=d.usuario_id;
    if v_movil is null then return null; end if;
  end if;
  -- El token personal solo se entrega al contacto que tiene ese paso.
  if t.alcance='contacto' and a.tipo='accidente' then
    select p.token::text into v_token from public.avisos_cadena p
      where p.aviso_id=a.id and p.persona_id=d.persona_id and (e.cadena_id is null or p.id=e.cadena_id)
        and (e.tipo='estoy_bien' or p.ronda=e.ronda)
      order by p.paso desc limit 1;
    if e.tipo='paso' and v_token is null then return null; end if;
  end if;
  resultado:=jsonb_build_object(
    'entrega',t.id,'evento',e.id,'aviso',a.id,'tipo_evento',e.tipo,'tipo_aviso',a.tipo,
    'alcance',t.alcance,'canal',t.canal,'email',v_email,'movil',v_movil,
    'token',v_token,'creado_en',e.creado_en);
  return resultado||jsonb_build_object('huella_contexto',encode(extensions.digest(resultado::text,'sha256'),'hex'));
end $$;

-- Vuelve a verificar autorización y contenido inmediatamente antes de llamar al proveedor.
-- Una respuesta perdida puede repetirse con la misma identidad y el mismo cuerpo,
-- nunca enviarse a una dirección nueva con la identidad anterior.
create function public.autorizar_envio_prueba_v2(p_entrega uuid,p_lease uuid,p_contexto text,p_huella text)
returns text language plpgsql security definer set search_path='' as $$
declare t public.entregas_aviso_v2; v_contexto jsonb;
begin
  if p_contexto is null or p_contexto!~'^[0-9a-f]{64}$' or p_huella is null or p_huella!~'^[0-9a-f]{64}$'
    then raise exception 'HUELLA_NO_VALIDA'; end if;
  select * into t from public.entregas_aviso_v2 where id=p_entrega and lease_id=p_lease
    and estado='en_proceso' and lease_hasta>now()+interval '15 seconds' for update;
  if not found then return 'ya_no_vigente'; end if;
  v_contexto:=public.contexto_entrega_prueba_v2(p_entrega,p_lease);
  if v_contexto is null then return 'ya_no_vigente'; end if;
  if v_contexto->>'huella_contexto' is distinct from p_contexto or (t.huella_envio is not null and t.huella_envio<>p_huella)
    then return 'contenido_cambiado'; end if;
  update public.entregas_aviso_v2 set huella_envio=p_huella where id=t.id;
  return 'autorizada';
end $$;
revoke all on function public.contexto_entrega_prueba_v2(uuid,uuid),public.autorizar_envio_prueba_v2(uuid,uuid,text,text)
  from public,anon,authenticated;
grant execute on function public.contexto_entrega_prueba_v2(uuid,uuid),public.autorizar_envio_prueba_v2(uuid,uuid,text,text) to service_role;
commit;
