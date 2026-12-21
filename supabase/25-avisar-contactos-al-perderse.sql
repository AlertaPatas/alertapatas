-- =====================================================================
-- 25. AVISAR A LOS CONTACTOS DE CONFIANZA CUANDO SE PIERDE UNA MASCOTA
--
-- Hasta ahora, al pulsar «Se ha perdido» solo se avisaba a la Comunidad (si se marcaba).
-- Los contactos de confianza de esa mascota no sabían nada hasta que alguien la encontraba.
-- Ahora, al activar el modo búsqueda se crea una alerta «perdida» y enviar-aviso la manda
-- (email + móvil) a los contactos de confianza de ESA mascota y a los demás propietarios,
-- nunca a quien la ha activado (avisos.creado_por).
--
-- Se puede ejecutar varias veces sin problema. Va después del 24. Después, redesplegar enviar-aviso.
-- =====================================================================

alter table public.avisos add column if not exists creado_por uuid default auth.uid();

alter table public.avisos drop constraint if exists avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('encontrada', 'escaneo', 'accidente', 'confianza_baja', 'casa', 'perdida'));

drop trigger if exists al_crear_aviso_enviar_email on public.avisos;
create trigger al_crear_aviso_enviar_email
  after insert on public.avisos
  for each row
  when (new.tipo in ('encontrada', 'accidente', 'casa', 'perdida'))
  execute function public.avisar_por_email();

-- Quien cuida de la mascota ve también la alerta «perdida» en su lista
drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos"
  on public.avisos for select to authenticated
  using (
    propietario_id = (select auth.uid())
    or (mascota_id is not null and public.es_mi_mascota(mascota_id::text))
    or (tipo = 'accidente' and public.me_han_avisado(id))
    or (tipo = 'casa' and public.es_de_confianza(propietario_id::text))
    or (tipo in ('encontrada', 'escaneo', 'perdida') and mascota_id is not null and public.cuido_de_mascota(mascota_id::text))
  );

-- Al pasar a modo búsqueda (de no a sí), se crea la alerta
create or replace function public.avisar_contactos_perdida()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if new.modo_perdida and not coalesce(old.modo_perdida, false) then
    insert into public.avisos (propietario_id, mascota_id, tipo, mensaje, creado_por)
    values (new.propietario_id, new.id, 'perdida', left(new.mensaje_perdida, 1000), auth.uid());
  end if;
  return new;
exception when others then
  raise warning 'avisar_contactos_perdida: %', sqlerrm;   -- que nunca impida activar la búsqueda
  return new;
end;
$$;
revoke execute on function public.avisar_contactos_perdida() from public, anon, authenticated;

drop trigger if exists al_perderse_avisar_contactos on public.mascotas;
create trigger al_perderse_avisar_contactos
  after update of modo_perdida on public.mascotas
  for each row execute function public.avisar_contactos_perdida();
