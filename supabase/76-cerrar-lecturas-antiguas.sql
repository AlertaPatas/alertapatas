-- 76: cierra las lecturas que la web ya no usa (SQL 75).
--   · Nadie lee el perfil completo de otra persona (códigos personales, invitaciones, ajustes).
--   · Mensaje, lugar, teléfono y posición de las alertas solo salen por detalles_avisos_v2.
--   · El enlace personal de un contacto en una emergencia no lo lee nadie más.
-- Se pega en Supabase, SQL Editor, cuando la web nueva LLEVE PUBLICADA UN DÍA: con la anterior dejaría de
-- cargarse la lista de alertas. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.detalles_avisos_v2(uuid[])') is null then raise exception 'Aplica primero el SQL 75'; end if;
end $$;

drop policy if exists "Ver al propietario que me eligió" on public.propietarios;
drop policy if exists "Ver a quien comparte mascota conmigo" on public.propietarios;

revoke select on public.avisos,public.avisos_cadena from anon,authenticated;
do $$ declare t text; privadas text[]; columnas text;
begin
  foreach t in array array['avisos','avisos_cadena'] loop
    privadas:=case t when 'avisos' then array['mensaje','lugar','telefono','email_contacto','latitud','longitud'] else array['token'] end;
    select string_agg(quote_ident(attname),',') into columnas from pg_attribute
      where attrelid=('public.'||t)::regclass and attnum>0 and not attisdropped and attname<>all(privadas);
    execute format('revoke select (%s) on public.%I from anon,authenticated',(select string_agg(quote_ident(x),',') from unnest(privadas) x),t);
    execute format('grant select (%s) on public.%I to authenticated',columnas,t);
  end loop;
end $$;
commit;

-- Para volver atrás:
--   grant select on public.avisos,public.avisos_cadena to authenticated;
--   create policy "Ver al propietario que me eligió" on public.propietarios for select to authenticated using (public.es_de_confianza(id::text));
--   create policy "Ver a quien comparte mascota conmigo" on public.propietarios for select to authenticated using (public.comparto_mascota_con(id));
