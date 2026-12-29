-- 92: las cuentas provisionales («He perdido a mi mascota», sin confirmar el email) que no se usan se eliminan solas.
--   · Vacía (sin mascota, sin Comunidad y sin ser contacto de nadie): a los 7 días sin uso.
--   · Las demás: a los 90 días sin uso, o a los 6 meses si la búsqueda sigue activa. Nunca con una emergencia abierta.
--   · «Uso» es abrir la web con esa cuenta, cambiar su ficha o recibir un aviso sobre su mascota.
--   · Se van con ella su ficha, sus avisos, su teléfono y sus fotos (las fotos, por la limpieza de cada hora del SQL 67).
--   · Una cuenta con el email confirmado no se toca nunca.
-- Se pega entero en Supabase, SQL Editor, al publicar la web que lo explica. Se puede repetir. No elimina nada en el momento:
-- la revisión pasa cada noche. Para ver antes a quién le tocaría: select * from public.provisionales_caducadas_v2();
begin;
do $$ begin
  if to_regprocedure('public.revisar_limpieza_v2()') is null then raise exception 'Falta el SQL 67'; end if;
end $$;

create or replace function public.provisionales_caducadas_v2(p_usuario uuid default null)
returns table(usuario_id uuid,mascotas bigint,ultimo_uso timestamptz)
language sql stable security definer set search_path='' as $$
  select x.id,x.cuantas,x.uso from (
    select u.id,(select count(*) from public.mascotas m where m.propietario_id=u.id) cuantas,
      -- La fecha de entrada no cambia al volver: lo que dice cuándo se usó por última vez es la sesión
      greatest(u.created_at,u.updated_at,u.last_sign_in_at,
        (select max(greatest(s.created_at,s.updated_at,s.refreshed_at at time zone 'utc')) from auth.sessions s where s.user_id=u.id),
        (select max(m.actualizado_en) from public.mascotas m where m.propietario_id=u.id),
        (select max(a.creado_en) from public.avisos a where a.propietario_id=u.id)) uso,
      -- Vacía del todo: ni mascotas, ni Comunidad, ni nadie que cuente con ella como contacto
      not exists(select 1 from public.mascotas m where m.propietario_id=u.id)
        and not exists(select 1 from public.mascota_propietarios mp where mp.usuario_id=u.id)
        and not exists(select 1 from public.personas_confianza pc where pc.usuario_id=u.id)
        and not exists(select 1 from public.comunidad_miembros c where c.usuario_id=u.id and c.activo) vacia,
      exists(select 1 from public.mascotas m where m.propietario_id=u.id and m.modo_perdida) buscando
    from auth.users u
    where u.is_anonymous and u.email_confirmed_at is null and (p_usuario is null or u.id=p_usuario)
      and not exists(select 1 from public.avisos a where a.propietario_id=u.id and a.tipo='accidente' and a.terminado_en is null)
      and not exists(select 1 from public.administradores a where a.usuario_id=u.id)
  ) x where x.uso<now()-case when x.vacia then interval '7 days' when x.buscando then interval '6 months' else interval '90 days' end;
$$;

create or replace function public.borrar_provisionales_caducadas_v2(p_limite integer default 200) returns integer
language plpgsql security definer set search_path='' as $$
declare u uuid; hechas integer:=0;
begin
  for u in select c.usuario_id from public.provisionales_caducadas_v2() c order by c.ultimo_uso limit p_limite loop
    begin
      -- Si en este momento está entrando, confirmando su email o añadiendo su mascota, se deja para otro día.
      if not pg_try_advisory_xact_lock(hashtextextended('baja-cuenta:'||u::text,0)) then continue; end if;
      perform 1 from public.propietarios p where p.id=u for update skip locked;
      if not found and exists(select 1 from public.propietarios p where p.id=u) then continue; end if;
      perform 1 from auth.users a where a.id=u for update skip locked;
      if not found then continue; end if;
      -- Y se vuelve a mirar, ya con la cuenta reservada.
      if not exists(select 1 from public.provisionales_caducadas_v2(u))
        or exists(select 1 from public.bajas_cuenta_v2 b where b.usuario_id=u and b.completada_en is null and b.reserva_hasta>now()) then continue; end if;
      -- Todas sus fotos, también las que subió y no llegó a guardar en una ficha
      insert into public.fotos_pendientes_borrado_v2(ruta)
        select o.name from storage.objects o where o.bucket_id='fotos-mascotas' and (o.owner_id=u::text or split_part(o.name,'/',1)=u::text)
        union select c.destino from public.copias_baja_v2 c where c.usuario_id=u
        on conflict(ruta) do update set retirada_en=now(),limpiada_en=null;
      delete from auth.users a where a.id=u;
      update public.bajas_cuenta_v2 set completada_en=now(),trabajador=null,reserva_hasta=null,actualizada_en=now()
        where usuario_id=u and completada_en is null;
      hechas:=hechas+1;
    exception when others then
      raise warning 'borrar_provisionales_caducadas_v2: %',sqlstate;   -- una que falla no frena a las demás
    end;
  end loop;
  return hechas;
end $$;
-- Solo la base de datos: ni la web ni sus funciones pueden llamarlas.
revoke all on function public.provisionales_caducadas_v2(uuid),public.borrar_provisionales_caducadas_v2(integer) from public,anon,authenticated,service_role;

select cron.schedule('borrar-provisionales','43 3 * * *','select public.borrar_provisionales_caducadas_v2()');
commit;

-- Para volver atrás: select cron.unschedule('borrar-provisionales');
