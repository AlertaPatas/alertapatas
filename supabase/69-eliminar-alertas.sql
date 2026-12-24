-- 69: eliminar alertas ya cerradas.
--   · Papelera en «Anteriores»: si la alerta es de tu mascota o de tu plan, se elimina para todo
--     el mundo; si eres contacto de confianza, solo desaparece de tu lista.
--   · Eliminación automática al cabo de 1, 3, 6 o 12 meses, lo que elija cada persona en Ajustes.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 68 y ANTES de publicar la web. Se puede repetir.
begin;

alter table public.propietarios add column if not exists alertas_meses smallint not null default 12;
alter table public.propietarios drop constraint if exists propietarios_alertas_meses_check;
alter table public.propietarios add constraint propietarios_alertas_meses_check check (alertas_meses in (1,3,6,12));
grant update(alertas_meses) on public.propietarios to authenticated;

alter table public.avisos add column if not exists eliminada_en timestamptz;
alter table public.avisos_personales add column if not exists eliminada boolean not null default false;

-- Una alerta eliminada no la ve nadie. Se suma a las reglas de lectura que ya había.
drop policy if exists "Las eliminadas no se ven" on public.avisos;
create policy "Las eliminadas no se ven" on public.avisos as restrictive for select to authenticated
  using (eliminada_en is null);

-- Al eliminarla se vacían en el momento el mensaje, el lugar, el teléfono y la ubicación. La fila
-- vacía espera 8 días, porque de ella dependen los envíos en curso y el límite de una prueba del
-- plan cada 7 días, y después la quita limpiar_alertas_v2().
create or replace function public.eliminar_alerta_v2(p_aviso uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.avisos; yo uuid := auth.uid(); mia boolean;
begin
  if yo is null then raise exception 'NO_AUTORIZADO'; end if;
  select * into a from public.avisos where id=p_aviso and eliminada_en is null for update;
  if not found then return 'eliminada'; end if;   -- ya no estaba: repetir no es un error

  mia := a.propietario_id=yo or (a.mascota_id is not null and public.es_mi_mascota(a.mascota_id::text));

  -- «Ya está en casa» es lo que cierra las alertas anteriores de esa mascota: antes de quitarla se
  -- marcan como resueltas para quien deja de verla, y así no vuelven a «Pendientes».
  if a.tipo in ('en_casa','busqueda_quitada') and (mia or public.cuido_de_mascota(a.mascota_id::text)) then
    insert into public.avisos_personales(aviso_id,usuario_id,leido,oculto)
    select b.id,u.id,true,true from public.avisos b
    cross join (
      select yo id
      union select a.propietario_id where mia
      union select x.usuario_id from public.mascota_propietarios x where mia and x.mascota_id=a.mascota_id
      union select pc.usuario_id from public.personas_confianza pc join public.confianza_mascotas c on c.persona_id=pc.id
        where mia and c.mascota_id=a.mascota_id and pc.estado='aceptada'
    ) u
    where b.mascota_id=a.mascota_id and b.tipo='encontrada' and b.creado_en<a.creado_en and b.eliminada_en is null
      and u.id is not null and exists(select 1 from auth.users z where z.id=u.id)
    on conflict(aviso_id,usuario_id) do update set leido=true,oculto=true;
  end if;

  if mia then
    if a.tipo='accidente' and a.terminado_en is null then raise exception 'ALERTA_ABIERTA'; end if;
    if a.tipo='objeto_encontrado' then   -- sin teléfono ni email no puede existir
      delete from public.avisos where id=a.id;
    else
      delete from public.aportaciones_emergencia_v2 where aviso_id=a.id;
      update public.avisos set eliminada_en=now(),mensaje=null,lugar=null,telefono=null,latitud=null,longitud=null
        where id=a.id;
    end if;
    return 'eliminada';
  end if;

  -- Contacto de confianza: las mismas alertas que puede leer
  if (a.tipo='accidente' and public.me_han_avisado(a.id))
    or (a.tipo='casa' and public.es_de_confianza(a.propietario_id::text))
    or (a.mascota_id is not null and a.tipo in ('encontrada','escaneo','perdida','en_casa','busqueda_quitada')
      and public.cuido_de_mascota(a.mascota_id::text)) then
    if a.tipo='accidente' and a.terminado_en is null then raise exception 'ALERTA_ABIERTA'; end if;
    insert into public.avisos_personales(aviso_id,usuario_id,leido,oculto,eliminada) values(a.id,yo,true,true,true)
      on conflict(aviso_id,usuario_id) do update set eliminada=true;
    return 'quitada';
  end if;
  raise exception 'NO_AUTORIZADO';
end $$;
revoke all on function public.eliminar_alerta_v2(uuid) from public,anon;
grant execute on function public.eliminar_alerta_v2(uuid) to authenticated;

-- Eliminación automática. Manda el plazo de la persona titular. Nunca se tocan una emergencia abierta
-- ni las alertas de una mascota en búsqueda, y lo que sigue pendiente se guarda hasta 12 meses.
drop function if exists public.limpiar_alertas_v2();
create or replace function public.limpiar_alertas_v2(solo uuid default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  delete from public.avisos a using public.propietarios d
  where d.id=a.propietario_id and (solo is null or d.id=solo) and (
    a.eliminada_en<now()-interval '8 days'
    or (a.eliminada_en is null
      and not (a.tipo='accidente' and a.terminado_en is null)
      and not exists(select 1 from public.mascotas m where m.id=a.mascota_id and m.modo_perdida)
      and (coalesce(a.terminado_en,a.creado_en)<now()-interval '12 months'
        or (coalesce(a.terminado_en,a.creado_en)<now()-make_interval(months=>d.alertas_meses::int)
          and (a.tipo='accidente'
            or (a.tipo='encontrada' and exists(select 1 from public.avisos b where b.mascota_id=a.mascota_id
              and b.tipo in ('en_casa','busqueda_quitada') and b.creado_en>a.creado_en))
            or exists(select 1 from public.avisos_personales x where x.aviso_id=a.id and x.usuario_id=d.id and x.oculto)
            or (a.tipo<>'confianza_baja' and (a.leido or exists(
              select 1 from public.avisos_personales x where x.aviso_id=a.id and x.usuario_id=d.id and x.leido)))
            -- «Ya no puede cuidar de…»: cuando cada mascota tiene a alguien elegido después
            or (a.tipo='confianza_baja' and not exists(
              select 1 from public.mascotas m where m.propietario_id=d.id
                and (m.id=a.mascota_id or (a.mascota_id is null and m.nombre=any(string_to_array(a.lugar,', '))))
                and not exists(select 1 from public.confianza_mascotas c where c.mascota_id=m.id and c.creado_en>a.creado_en))))))));
  get diagnostics n=row_count;
  return n;
end $$;
revoke all on function public.limpiar_alertas_v2(uuid) from public,anon,authenticated;

-- Al elegir un plazo más corto en Ajustes, lo que ya lo ha cumplido se elimina en ese momento.
create or replace function public.al_acortar_alertas_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform public.limpiar_alertas_v2(new.id);
  return null;
end $$;
revoke all on function public.al_acortar_alertas_v2() from public,anon,authenticated;
drop trigger if exists acortar_alertas_v2 on public.propietarios;
create trigger acortar_alertas_v2 after update of alertas_meses on public.propietarios
for each row when (new.alertas_meses<old.alertas_meses) execute function public.al_acortar_alertas_v2();

-- Contactos de confianza gratis: dos (los límites siguen sin aplicarse).
update public.ajustes set valor_gratis=2 where clave='plan_confianza_max' and valor_gratis=1;

-- Aprovecha la limpieza que ya se hace cada hora (tarea «limpiar-fotos»): no hace falta otra tarea.
create or replace function public.revisar_limpieza_v2() returns void
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.fotos_pendientes_borrado_v2 where limpiada_en is null and retirada_en<now()-interval '1 hour')
    or exists(select 1 from public.bajas_cuenta_v2 where completada_en<now()-interval '7 days') then
    perform public.llamar_funcion_v2('eliminar-cuenta','{"accion":"limpiar"}'::jsonb);
  end if;
  delete from public.confirmaciones_email_v2 where caduca_en<now()-interval '7 days';
  begin
    perform public.limpiar_alertas_v2();
  exception when others then raise warning 'limpiar_alertas_v2: %',sqlerrm;   -- que no impida lo anterior
  end;
end $$;

commit;
