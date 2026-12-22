-- =====================================================================
-- 33. ALERTA «YA ESTÁ EN CASA» (Y «YA NO SE BUSCA») A LA FAMILIA Y A LOS CONTACTOS
--
-- Al activar el modo búsqueda se avisa a los contactos de confianza de esa mascota y a los
-- demás propietarios (SQL 25, alerta «perdida»). Hasta ahora, al desactivarlo no se les
-- decía nada: seguían creyendo que la mascota estaba perdida.
-- Ahora, al desactivar el modo búsqueda la web llama a registrar_fin_busqueda (como antes,
-- para las estadísticas) y, además, se crea una alerta para las mismas personas:
--   · «en_casa»          → ha vuelto a casa
--   · «busqueda_quitada» → se ha quitado el modo búsqueda por otro motivo
-- Solo si de verdad se les avisó de que se había perdido (hay una alerta «perdida» posterior
-- a la última de fin de búsqueda), así nunca reciben un «ya está en casa» sin saber nada.
-- enviar-aviso la manda (email + móvil), nunca a quien la ha desactivado (creado_por).
--
-- Se puede ejecutar varias veces sin problema. Va después del 32. Después, redesplegar enviar-aviso.
-- =====================================================================

alter table public.avisos drop constraint if exists avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('encontrada', 'escaneo', 'accidente', 'confianza_baja', 'casa', 'perdida',
                  'en_casa', 'busqueda_quitada'));

drop trigger if exists al_crear_aviso_enviar_email on public.avisos;
create trigger al_crear_aviso_enviar_email
  after insert on public.avisos
  for each row
  when (new.tipo in ('encontrada', 'accidente', 'casa', 'perdida', 'en_casa', 'busqueda_quitada'))
  execute function public.avisar_por_email();

-- Quien cuida de la mascota ve también estas alertas en su lista
drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos"
  on public.avisos for select to authenticated
  using (
    propietario_id = (select auth.uid())
    or (mascota_id is not null and public.es_mi_mascota(mascota_id::text))
    or (tipo = 'accidente' and public.me_han_avisado(id))
    or (tipo = 'casa' and public.es_de_confianza(propietario_id::text))
    or (tipo in ('encontrada', 'escaneo', 'perdida', 'en_casa', 'busqueda_quitada')
        and mascota_id is not null and public.cuido_de_mascota(mascota_id::text))
  );

create or replace function public.registrar_fin_busqueda(p_mascota_id uuid, p_volvio boolean)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_mascota public.mascotas%rowtype;
  v_perdida timestamptz;
  v_fin timestamptz;
begin
  if not public.es_mi_mascota(p_mascota_id::text) then
    return;
  end if;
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
$$;
revoke all on function public.registrar_fin_busqueda(uuid, boolean) from public, anon;
grant execute on function public.registrar_fin_busqueda(uuid, boolean) to authenticated;
