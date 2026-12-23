-- 46 · V2: el consentimiento de un contacto no se transfiere a otra dirección.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regprocedure('public.quitar_copropietario_v2(uuid,uuid)') is null then raise exception 'Aplica primero 45'; end if;
end $$;

-- El cliente puede editar datos no vinculantes; el correo tiene una vía controlada.
-- El asistente antiguo puede editarlo mientras la invitación aún esté pendiente.
create function public.proteger_email_contacto_v2()
returns trigger language plpgsql set search_path='' as $$
begin
  if current_user in ('authenticated','anon') and
     lower(nullif(btrim(old.email),'')) is distinct from lower(nullif(btrim(new.email),'')) then
    if old.usuario_id is not null or old.estado='aceptada' then
      raise exception 'CONTACTO_EMAIL_REQUIERE_INVITACION';
    end if;
    new.codigo:=replace(gen_random_uuid()::text,'-','');
  end if;
  return new;
end $$;
revoke all on function public.proteger_email_contacto_v2() from public,anon,authenticated;
create trigger proteger_email_contacto_v2 before update of email on public.personas_confianza
  for each row execute function public.proteger_email_contacto_v2();

create function public.editar_contacto_v2(p_persona uuid,p_nombre text,p_relacion text,p_email text,p_telefono text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  yo uuid:=auth.uid(); anterior public.personas_confianza; destino uuid; elegidas uuid[];
  nombre_limpio text:=nullif(btrim(p_nombre),''); relacion_limpia text:=nullif(btrim(p_relacion),'');
  email_limpio text:=lower(nullif(btrim(p_email),'')); telefono_limpio text:=nullif(btrim(p_telefono),'');
begin
  if yo is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  if nombre_limpio is null or char_length(nombre_limpio)>80 or char_length(relacion_limpia)>60
    or char_length(email_limpio)>120 or char_length(telefono_limpio)>30
    or (email_limpio is not null and email_limpio !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
    then raise exception 'CONTACTO_DATOS_NO_VALIDOS'; end if;
  perform 1 from public.propietarios where id=yo for update;
  select * into anterior from public.personas_confianza where id=p_persona and propietario_id=yo for update;
  if not found then raise exception 'CONTACTO_NO_VALIDO'; end if;
  if lower(nullif(btrim(anterior.email),'')) is not distinct from email_limpio then
    update public.personas_confianza set nombre=nombre_limpio,relacion=relacion_limpia,telefono=telefono_limpio where id=anterior.id;
    return anterior.id;
  end if;
  if anterior.usuario_id is not null then raise exception 'CONTACTO_EMAIL_VINCULADO'; end if;
  if anterior.estado='pendiente' then
    update public.personas_confianza set nombre=nombre_limpio,relacion=relacion_limpia,telefono=telefono_limpio,
      email=email_limpio,codigo=replace(gen_random_uuid()::text,'-','') where id=anterior.id;
    return anterior.id;
  end if;
  -- Una identidad nueva, no solo estado pendiente: nunca reactivar enlaces de
  -- emergencia ni compromisos que correspondían a la dirección anterior.
  select coalesce(array_agg(cm.mascota_id order by cm.mascota_id),'{}'::uuid[]) into elegidas
  from public.confianza_mascotas cm where cm.persona_id=anterior.id
    and public.es_mi_mascota(cm.mascota_id::text);
  insert into public.personas_confianza(propietario_id,nombre,relacion,email,telefono,orden)
    values(yo,nombre_limpio,relacion_limpia,email_limpio,telefono_limpio,anterior.orden) returning id into destino;
  delete from public.confianza_mascotas where persona_id=destino;
  insert into public.confianza_mascotas(persona_id,mascota_id)
    select destino,m from unnest(elegidas) x(m);
  delete from public.personas_confianza where id=anterior.id;
  return destino;
end $$;
revoke all on function public.editar_contacto_v2(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.editar_contacto_v2(uuid,text,text,text,text) to authenticated;
commit;
