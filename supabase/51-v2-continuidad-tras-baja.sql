-- 51 · V2: continuidad de la búsqueda y aviso de pérdida de contacto.
-- No borra objetos de Storage ni activa transportes.
begin;
do $$ begin
  if to_regclass('public.ap_v2_guard') is null then raise exception 'Solo proyecto V2 aislado'; end if;
  if not exists(select 1 from public.ap_v2_guard where project_ref='cvuveafeczdcgclzkqoy') then raise exception 'Proyecto V2 incorrecto'; end if;
  if to_regclass('public.aportaciones_emergencia_v2') is null then raise exception 'Aplica primero la migración 50'; end if;
end $$;

alter table public.avisos drop constraint avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check(tipo in ('encontrada','escaneo','accidente','confianza_baja','casa','perdida',
                 'en_casa','busqueda_quitada','objeto_encontrado','traspaso_mascota'));

-- Nuevo tipo de aviso: se conserva en la bandeja y en la cola durable.
drop trigger al_crear_aviso_enviar_email on public.avisos;
create trigger al_crear_aviso_enviar_email after insert on public.avisos for each row
  when (new.tipo in ('encontrada','accidente','casa','perdida','en_casa','busqueda_quitada',
                     'confianza_baja','objeto_encontrado','traspaso_mascota'))
  execute function public.avisar_por_email();

-- El aviso de retirada de un contacto es privado de la persona que lo designó.
-- El resto de avisos de mascota conserva los permisos de familia/contactos.
drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos" on public.avisos for select to authenticated
using (
  propietario_id=(select auth.uid())
  or (mascota_id is not null and tipo in ('encontrada','escaneo','perdida','en_casa','busqueda_quitada','traspaso_mascota')
      and public.es_mi_mascota(mascota_id::text))
  or (tipo='accidente' and public.me_han_avisado(id))
  or (tipo='casa' and public.es_de_confianza(propietario_id::text))
  or (tipo in ('encontrada','escaneo','perdida','en_casa','busqueda_quitada')
      and mascota_id is not null and public.cuido_de_mascota(mascota_id::text))
);

-- Solo la persona cuyo número se muestra puede modificar su visibilidad.
create function public.proteger_telefono_placa_v2()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.telefono_en_placa is distinct from old.telefono_en_placa and auth.uid() is not null
      and old.propietario_id<>auth.uid() and new.propietario_id=old.propietario_id then
    raise exception 'TELEFONO_SOLO_TITULAR';
  end if;
  return new;
end $$;
revoke all on function public.proteger_telefono_placa_v2() from public,anon,authenticated;
create trigger proteger_telefono_placa_v2 before update of telefono_en_placa on public.mascotas
  for each row execute function public.proteger_telefono_placa_v2();

-- Invocada por dejar_mascota y por la baja del titular. Serializa la transferencia
-- con edición, alta y revocación de copropietarios. Conserva id, fotos y códigos.
create or replace function public.pasar_mascota(p_mascota uuid,p_quien uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare m public.mascotas; siguiente uuid; inicio_busqueda timestamptz;
  transferidos uuid[];
begin
  select * into m from public.mascotas where id=p_mascota and propietario_id=p_quien for update;
  if not found then return false; end if;
  select usuario_id into siguiente from public.mascota_propietarios
    where mascota_id=m.id and usuario_id<>p_quien order by creado_en,usuario_id limit 1 for update;
  if not found then return false; end if;

  -- El nuevo titular no ha consentido mostrar SU número en una placa pública.
  update public.mascotas set propietario_id=siguiente,telefono_en_placa='nunca'
    where id=m.id;
  delete from public.mascota_propietarios where mascota_id=m.id and usuario_id=siguiente;
  delete from public.invitaciones_propietario where mascota_id=m.id and invitado_por=p_quien;

  -- Conservar solo los avisos operativos de la búsqueda en curso. Los detalles
  -- personales del antiguo titular, accidentes, objetos y bajas de contactos no pasan.
  if m.modo_perdida then
    inicio_busqueda:=coalesce(m.perdida_desde,(select max(creado_en) from public.avisos
      where mascota_id=m.id and tipo='perdida'));
    with afectados as (
      update public.avisos set propietario_id=siguiente,leido=false,
        creado_por=case when creado_por=p_quien then null else creado_por end
      where mascota_id=m.id and propietario_id=p_quien
        and tipo in ('encontrada','escaneo','perdida')
        and (inicio_busqueda is null or creado_en>=inicio_busqueda)
      returning id
    ) select coalesce(array_agg(id),'{}'::uuid[]) into transferidos from afectados;
    -- No reenviar entregas del titular anterior tras el cambio. La nueva alerta
    -- informa de la transferencia, y el historial de la búsqueda sigue accesible.
    update public.eventos_aviso_v2 set caduca_en=least(caduca_en,now())
      where aviso_id=any(transferidos);
    update public.avisos_personales set leido=false,oculto=false
      where usuario_id=siguiente and aviso_id=any(transferidos);
  end if;
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,creado_por)
    values(siguiente,m.id,'traspaso_mascota',
      'La ficha y sus cuidados se conservan. Revisa los contactos de confianza y el teléfono que deseas mostrar en la placa.',null);
  return true;
end $$;
revoke all on function public.pasar_mascota(uuid,uuid) from public,anon,authenticated;

-- Antes de que la cascada borre el contacto aceptado, dejar constancia para
-- cada familia y mascota afectada. Si la baja falla, también se revierte el aviso.
create function public.avisar_baja_cuenta_contacto_v2()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.avisos(propietario_id,mascota_id,tipo,mensaje,creado_por)
  select pc.propietario_id,cm.mascota_id,'confianza_baja',left(pc.nombre,80),null
    from public.personas_confianza pc join public.confianza_mascotas cm on cm.persona_id=pc.id
    where pc.usuario_id=old.id and pc.estado='aceptada' and pc.propietario_id<>old.id;
  return old;
end $$;
revoke all on function public.avisar_baja_cuenta_contacto_v2() from public,anon,authenticated;
create trigger al_borrar_cuenta_avisar_familias_v2
  before delete on auth.users for each row execute function public.avisar_baja_cuenta_contacto_v2();

commit;
