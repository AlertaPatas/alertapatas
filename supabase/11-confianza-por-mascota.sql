-- =====================================================================
--  AlertaPatas · 11. Personas de confianza POR MASCOTA
--  Cópialo entero en Supabase → SQL Editor → Run. Se puede ejecutar
--  varias veces sin problema.
--
--  Antes: una persona de confianza veía TODAS las mascotas del dueño.
--  Ahora: el dueño elige qué mascotas cuida cada persona (el caballo del
--  pueblo con tu prima, el perro de la ciudad con tu vecino…).
--
--  · Nadie pierde nada: las personas que ya había quedan con todas las
--    mascotas que tenía el dueño.
--  · La persona de confianza puede dejar de cuidar una mascota o todas.
--    Entonces el dueño recibe una alerta (y un email) para elegir a otra.
--  · Si usas tu tarjeta, se avisa a todas tus personas de confianza,
--    pero cada una solo ve las mascotas que cuida.
-- =====================================================================


-- ---------- 1. QUÉ MASCOTAS CUIDA CADA PERSONA ----------
create table if not exists public.confianza_mascotas (
  persona_id  uuid not null references public.personas_confianza (id) on delete cascade,
  mascota_id  uuid not null references public.mascotas (id) on delete cascade,
  creado_en   timestamptz not null default now(),
  primary key (persona_id, mascota_id)
);
create index if not exists confianza_mascotas_mascota_idx on public.confianza_mascotas (mascota_id);

alter table public.confianza_mascotas enable row level security;
revoke all on public.confianza_mascotas from anon, authenticated;
grant select, insert, delete on public.confianza_mascotas to authenticated;
grant select on public.confianza_mascotas to service_role;

-- ¿Esta persona de confianza es mía? (sin pasar por las reglas de la tabla)
create or replace function public.persona_es_mia(p_persona uuid)
returns boolean
language sql stable
security definer set search_path = ''
as $$
  select exists (select 1 from public.personas_confianza
                 where id = p_persona and propietario_id = (select auth.uid()));
$$;
revoke execute on function public.persona_es_mia(uuid) from public, anon;
grant  execute on function public.persona_es_mia(uuid) to authenticated;

-- ¿Soy yo esta persona de confianza?
create or replace function public.persona_soy_yo(p_persona uuid)
returns boolean
language sql stable
security definer set search_path = ''
as $$
  select exists (select 1 from public.personas_confianza
                 where id = p_persona and usuario_id = (select auth.uid()));
$$;
revoke execute on function public.persona_soy_yo(uuid) from public, anon;
grant  execute on function public.persona_soy_yo(uuid) to authenticated;

-- Lo ven el dueño y la propia persona de confianza
drop policy if exists "Ver qué mascotas cuida cada persona" on public.confianza_mascotas;
create policy "Ver qué mascotas cuida cada persona"
  on public.confianza_mascotas for select to authenticated
  using (public.persona_es_mia(persona_id) or public.persona_soy_yo(persona_id));

-- Solo el dueño marca mascotas, y solo las suyas
drop policy if exists "Confiar una mascota" on public.confianza_mascotas;
create policy "Confiar una mascota"
  on public.confianza_mascotas for insert to authenticated
  with check (public.persona_es_mia(persona_id)
              and exists (select 1 from public.mascotas m
                          where m.id = mascota_id and m.propietario_id = (select auth.uid())));

-- El dueño desmarca. (La persona de confianza usa dejar_de_cuidar, que avisa al dueño.)
drop policy if exists "Desmarcar una mascota" on public.confianza_mascotas;
create policy "Desmarcar una mascota"
  on public.confianza_mascotas for delete to authenticated
  using (public.persona_es_mia(persona_id));


-- ---------- 2. PASAR LO QUE YA HABÍA: CADA PERSONA, CON TODAS LAS MASCOTAS ----------
insert into public.confianza_mascotas (persona_id, mascota_id)
select pc.id, m.id
from public.personas_confianza pc
join public.mascotas m on m.propietario_id = pc.propietario_id
where not exists (select 1 from public.confianza_mascotas cm where cm.persona_id = pc.id)
on conflict do nothing;


-- ---------- 3. ¿CUIDO DE ESTA MASCOTA? / ¿CUIDO DE ALGUNA DE ESTE DUEÑO? ----------
create or replace function public.cuido_de_mascota(p_mascota text)
returns boolean
language sql stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.confianza_mascotas cm
    join public.personas_confianza pc on pc.id = cm.persona_id
    where cm.mascota_id::text = p_mascota
      and pc.usuario_id = (select auth.uid())
      and pc.estado = 'aceptada'
  );
$$;
revoke execute on function public.cuido_de_mascota(text) from public, anon;
grant  execute on function public.cuido_de_mascota(text) to authenticated;

-- Ahora "ser de confianza" de un dueño = cuidar al menos una de sus mascotas
create or replace function public.es_de_confianza(propietario text)
returns boolean
language sql stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.personas_confianza pc
    join public.confianza_mascotas cm on cm.persona_id = pc.id
    where pc.propietario_id::text = propietario
      and pc.usuario_id = (select auth.uid())
      and pc.estado = 'aceptada'
  );
$$;


-- ---------- 4. LO QUE VE UNA PERSONA DE CONFIANZA ----------
-- Solo las mascotas que cuida
drop policy if exists "Ver mascotas que cuido" on public.mascotas;
create policy "Ver mascotas que cuido"
  on public.mascotas for select to authenticated
  using (public.cuido_de_mascota(id::text));

-- Al dueño lo sigue viendo (nombre y teléfono) si cuida alguna de sus mascotas:
-- la regla "Ver al propietario que me eligió" no cambia.

-- Fotos: las de las mascotas que cuida (carpeta dueño/mascota/…) y la foto de perfil del dueño
drop policy if exists "Ver fotos de mascotas que cuido" on storage.objects;
create policy "Ver fotos de mascotas que cuido"
  on storage.objects for select to authenticated
  using (bucket_id = 'fotos-mascotas'
         and case when (storage.foldername(name))[2] is null
                  then public.es_de_confianza((storage.foldername(name))[1])
                  else public.cuido_de_mascota((storage.foldername(name))[2]) end);

-- Alertas: las de sus mascotas, y las de la tarjeta del dueño (accidente).
-- Las de "ya no puedo cuidar de…" son solo para el dueño.
drop policy if exists "Ver mis avisos" on public.avisos;
create policy "Ver mis avisos"
  on public.avisos for select to authenticated
  using (propietario_id = (select auth.uid())
         or (tipo = 'accidente' and public.es_de_confianza(propietario_id::text))
         or (tipo in ('encontrada', 'escaneo') and mascota_id is not null
             and public.cuido_de_mascota(mascota_id::text)));


-- ---------- 5. DEJAR DE CUIDAR UNA MASCOTA (O TODAS) ----------
-- Nuevo tipo de alerta para el dueño
alter table public.avisos drop constraint if exists avisos_tipo_check;
alter table public.avisos add constraint avisos_tipo_check
  check (tipo in ('encontrada', 'escaneo', 'accidente', 'confianza_baja'));

-- p_mascota vacío = todas. Si ya no le queda ninguna, deja de ser persona de confianza.
create or replace function public.dejar_de_cuidar(p_persona uuid, p_mascota uuid default null)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  pc public.personas_confianza;
  m  record;
begin
  select * into pc from public.personas_confianza
  where id = p_persona and usuario_id = auth.uid();
  if not found then
    raise exception 'NO_ERES_DE_CONFIANZA';
  end if;

  for m in
    delete from public.confianza_mascotas
    where persona_id = pc.id and (p_mascota is null or mascota_id = p_mascota)
    returning mascota_id
  loop
    -- Una alerta para el dueño por cada mascota que se queda sin esta persona
    insert into public.avisos (propietario_id, mascota_id, tipo, mensaje)
    values (pc.propietario_id, m.mascota_id, 'confianza_baja', left(pc.nombre, 80));
  end loop;

  if not exists (select 1 from public.confianza_mascotas where persona_id = pc.id) then
    delete from public.personas_confianza where id = pc.id;
  end if;
end;
$$;
revoke execute on function public.dejar_de_cuidar(uuid, uuid) from public, anon;
grant  execute on function public.dejar_de_cuidar(uuid, uuid) to authenticated;

-- El email al dueño también sale para este tipo de alerta (función enviar-aviso)
drop trigger if exists al_crear_aviso_enviar_email on public.avisos;
create trigger al_crear_aviso_enviar_email
  after insert on public.avisos
  for each row
  when (new.tipo in ('encontrada', 'accidente', 'confianza_baja'))
  execute function public.avisar_por_email();


-- ---------- 6. LA INVITACIÓN DICE QUÉ MASCOTAS ----------
drop function if exists public.ver_invitacion(text);
create function public.ver_invitacion(p_codigo text)
returns table (propietario_nombre text, persona_nombre text, estado text, mascotas text)
language sql stable
security definer set search_path = ''
as $$
  select p.nombre, pc.nombre, pc.estado,
         (select string_agg(m.nombre, ', ' order by m.nombre)
          from public.confianza_mascotas cm join public.mascotas m on m.id = cm.mascota_id
          where cm.persona_id = pc.id)
  from public.personas_confianza pc
  join public.propietarios p on p.id = pc.propietario_id
  where pc.codigo = p_codigo;
$$;
revoke execute on function public.ver_invitacion(text) from public;
grant  execute on function public.ver_invitacion(text) to anon, authenticated;


-- ---------- 7. POR DEFECTO, TODAS MARCADAS ----------
-- Al añadir una persona de confianza, cuida de todas tus mascotas (luego puedes desmarcar)
create or replace function public.confiar_todas_las_mascotas()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.confianza_mascotas (persona_id, mascota_id)
  select new.id, m.id from public.mascotas m where m.propietario_id = new.propietario_id
  on conflict do nothing;
  return new;
end;
$$;
revoke execute on function public.confiar_todas_las_mascotas() from public, anon, authenticated;

drop trigger if exists al_anadir_persona_confiar_mascotas on public.personas_confianza;
create trigger al_anadir_persona_confiar_mascotas
  after insert on public.personas_confianza
  for each row execute function public.confiar_todas_las_mascotas();

-- Al añadir una mascota nueva NO se confía a nadie automáticamente: en su ficha
-- salen tus personas de confianza sin marcar y eliges tú (decidido por Jon).
drop trigger if exists al_anadir_mascota_confiarla on public.mascotas;
drop function if exists public.confiar_mascota_nueva();
