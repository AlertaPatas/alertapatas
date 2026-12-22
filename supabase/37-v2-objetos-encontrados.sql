-- 37 · V2: QR del propietario con un segundo recorrido, objetos encontrados.
-- Aplicar solo al proyecto V2 después de 35/36 y de validar regresiones.
-- NO habilita transportes externos; no crea ni toca avisos de emergencia.
begin;
do $$
begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists (select 1 from public.ap_v2_guard where project_ref = 'cvuveafeczdcgclzkqoy') then
    raise exception 'Proyecto V2 incorrecto';
  end if;
end $$;

alter table public.avisos add column if not exists email_contacto text check (char_length(email_contacto) <= 120);
alter table public.avisos add column if not exists solicitud_objeto uuid;
alter table public.avisos drop constraint if exists avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('encontrada','escaneo','accidente','confianza_baja','casa','perdida',
                  'en_casa','busqueda_quitada','objeto_encontrado'));
alter table public.avisos add constraint avisos_objeto_separado check (
  (tipo = 'objeto_encontrado' and mascota_id is null and solicitud_objeto is not null
    and (telefono is not null or email_contacto is not null))
  or (tipo <> 'objeto_encontrado' and solicitud_objeto is null and email_contacto is null)
);
create unique index if not exists avisos_objeto_solicitud_idx
  on public.avisos(propietario_id, solicitud_objeto) where tipo = 'objeto_encontrado';

-- El código no expone nombre, teléfono, email ni otros datos del propietario.
create or replace function public.ver_tarjeta(p_codigo text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'personas', (select count(*) from public.personas_confianza pc
                 where pc.propietario_id = p.id and pc.estado = 'aceptada'),
    'objetos', true)
  from public.propietarios p
  where p.codigo_tarjeta = public.codigo_real(p_codigo, 'tarjeta');
$$;

create function public.avisar_objeto_encontrado(
  p_codigo text, p_solicitud uuid, p_objeto text, p_mensaje text default null,
  p_lugar text default null, p_telefono text default null, p_email text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_propietario uuid;
  v_telefono text := nullif(btrim(coalesce(p_telefono,'')), '');
  v_email text := nullif(btrim(coalesce(p_email,'')), '');
  v_objeto text;
begin
  -- Mismo QR de tarjeta/llavero; bloquear esta fila serializa los límites y reintentos.
  select id into v_propietario from public.propietarios
    where codigo_tarjeta = public.codigo_real(p_codigo,'tarjeta') for update;
  if v_propietario is null then raise exception 'TARJETA_NO_VALIDA'; end if;
  if p_solicitud is null then raise exception 'SOLICITUD_NO_VALIDA'; end if;
  if v_telefono is null and v_email is null then raise exception 'CONTACTO_OBJETO_NECESARIO'; end if;
  if v_telefono is not null and (char_length(v_telefono)>30
     or v_telefono !~ '^[+0-9 ()-]+$'
     or char_length(regexp_replace(v_telefono,'[^0-9]','','g')) not between 9 and 15)
    then raise exception 'TELEFONO_NO_VALIDO'; end if;
  if v_email is not null and (char_length(v_email)>120
    or v_email !~ '^[A-Za-z0-9._+%-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$')
    then raise exception 'EMAIL_NO_VALIDO'; end if;
  v_objeto := case p_objeto when 'cartera' then 'Cartera' when 'llaves' then 'Llaves'
    when 'mochila' then 'Mochila o bolso' when 'tarjeta' then 'Tarjeta o llavero'
    when 'otro' then 'Otro objeto' else null end;
  if v_objeto is null then raise exception 'OBJETO_NO_VALIDO'; end if;
  -- Reintentar el mismo envío no duplica; tampoco se finge que cambios posteriores se guardaron.
  if exists (select 1 from public.avisos where propietario_id=v_propietario
      and tipo='objeto_encontrado' and solicitud_objeto=p_solicitud) then
    if not exists (select 1 from public.avisos where propietario_id=v_propietario
      and tipo='objeto_encontrado' and solicitud_objeto=p_solicitud
      and mensaje is not distinct from left(v_objeto || coalesce(': ' || nullif(btrim(p_mensaje),''),''),1000)
      and lugar is not distinct from left(nullif(btrim(p_lugar),''),200)
      and telefono is not distinct from v_telefono and email_contacto is not distinct from v_email)
      then raise exception 'OBJETO_YA_REGISTRADO'; end if;
    return;
  end if;
  if (select count(*) from public.avisos where propietario_id=v_propietario
    and tipo='objeto_encontrado' and creado_en > now()-interval '1 hour') >= 5
    then raise exception 'DEMASIADOS_OBJETOS'; end if;
  insert into public.avisos(propietario_id,tipo,mensaje,lugar,telefono,email_contacto,solicitud_objeto,es_prueba)
  values(v_propietario,'objeto_encontrado',left(v_objeto || coalesce(': ' || nullif(btrim(p_mensaje),''),''),1000),
    left(nullif(btrim(p_lugar),''),200),v_telefono,v_email,p_solicitud,true);
end $$;
revoke all on function public.avisar_objeto_encontrado(text,uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.avisar_objeto_encontrado(text,uuid,text,text,text,text,text) to anon, authenticated;
-- El SELECT existente de avisos solo deja ver este tipo al propietario (sin mascota_id).
-- No se amplía al_crear_aviso_enviar_email ni al_crear_accidente_cadena.
commit;
