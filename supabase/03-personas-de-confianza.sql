-- =====================================================================
--  AlertaPatas · Personas de confianza
-- =====================================================================
--  CÓMO USARLO: igual que los anteriores. Supabase → "SQL Editor" →
--  "New query", pega TODO este archivo y pulsa "Run".
--  Si lo ejecutas dos veces no pasa nada.
--
--  Cómo funciona:
--   1. El propietario añade a una persona (nombre, email, teléfono…).
--   2. La web crea un ENLACE DE INVITACIÓN con un código secreto.
--   3. El propietario se lo manda (WhatsApp, email…).
--   4. La persona abre el enlace, entra o crea su cuenta y ACEPTA.
--   5. Desde ese momento puede ver la ficha completa de sus mascotas.
--  Hasta que no acepta, nadie más que el propietario ve sus datos.
-- =====================================================================


-- ---------- 1. TABLA ----------
create table if not exists public.personas_confianza (
  id              uuid primary key default gen_random_uuid(),
  propietario_id  uuid not null default auth.uid()
                  references public.propietarios (id) on delete cascade,
  nombre          text not null check (char_length(nombre) between 1 and 80),
  email           text check (char_length(email) <= 120),
  telefono        text check (char_length(telefono) <= 30),
  relacion        text check (char_length(relacion) <= 60),   -- hermana, vecino…

  -- Código secreto del enlace de invitación (32 letras y números al azar)
  codigo          text not null unique default replace(gen_random_uuid()::text, '-', ''),
  estado          text not null default 'pendiente' check (estado in ('pendiente', 'aceptada')),
  usuario_id      uuid references auth.users (id) on delete cascade,  -- su cuenta, cuando acepta
  aceptada_en     timestamptz,
  creado_en       timestamptz not null default now(),

  unique (propietario_id, usuario_id)
);

create index if not exists personas_confianza_usuario_idx on public.personas_confianza (usuario_id);

alter table public.personas_confianza enable row level security;

-- El propietario solo puede cambiar estos datos (no el código ni el estado)
revoke all on public.personas_confianza from anon, authenticated;
grant select, delete on public.personas_confianza to authenticated;
grant insert (nombre, email, telefono, relacion) on public.personas_confianza to authenticated;
grant update (nombre, email, telefono, relacion) on public.personas_confianza to authenticated;

drop policy if exists "Ver mis personas de confianza" on public.personas_confianza;
create policy "Ver mis personas de confianza"
  on public.personas_confianza for select to authenticated
  using (propietario_id = (select auth.uid()) or usuario_id = (select auth.uid()));

drop policy if exists "Añadir personas de confianza" on public.personas_confianza;
create policy "Añadir personas de confianza"
  on public.personas_confianza for insert to authenticated
  with check (propietario_id = (select auth.uid()));

drop policy if exists "Cambiar mis personas de confianza" on public.personas_confianza;
create policy "Cambiar mis personas de confianza"
  on public.personas_confianza for update to authenticated
  using (propietario_id = (select auth.uid()))
  with check (propietario_id = (select auth.uid()));

-- La puede borrar el propietario o la propia persona (si ya no quiere serlo)
drop policy if exists "Quitar persona de confianza" on public.personas_confianza;
create policy "Quitar persona de confianza"
  on public.personas_confianza for delete to authenticated
  using (propietario_id = (select auth.uid()) or usuario_id = (select auth.uid()));


-- ---------- 2. ¿SOY PERSONA DE CONFIANZA DE ESTE PROPIETARIO? ----------
create or replace function public.es_de_confianza(propietario text)
returns boolean
language sql stable
security definer set search_path = ''
as $$
  select exists (
    select 1 from public.personas_confianza
    where propietario_id::text = propietario
      and usuario_id = (select auth.uid())
      and estado = 'aceptada'
  );
$$;
revoke execute on function public.es_de_confianza(text) from public, anon;
grant  execute on function public.es_de_confianza(text) to authenticated;


-- ---------- 3. LO QUE PUEDE VER UNA PERSONA DE CONFIANZA ----------
drop policy if exists "Ver mascotas que cuido" on public.mascotas;
create policy "Ver mascotas que cuido"
  on public.mascotas for select to authenticated
  using (public.es_de_confianza(propietario_id::text));

drop policy if exists "Ver al propietario que me eligió" on public.propietarios;
create policy "Ver al propietario que me eligió"
  on public.propietarios for select to authenticated
  using (public.es_de_confianza(id::text));

drop policy if exists "Ver fotos de mascotas que cuido" on storage.objects;
create policy "Ver fotos de mascotas que cuido"
  on storage.objects for select to authenticated
  using (bucket_id = 'fotos-mascotas'
         and public.es_de_confianza((storage.foldername(name))[1]));


-- ---------- 4. INVITACIONES ----------
-- Ver de quién es una invitación (la página de invitación lo usa
-- antes de que la persona entre en su cuenta). Solo da los nombres.
create or replace function public.ver_invitacion(p_codigo text)
returns table (propietario_nombre text, persona_nombre text, estado text)
language sql stable
security definer set search_path = ''
as $$
  select p.nombre, pc.nombre, pc.estado
  from public.personas_confianza pc
  join public.propietarios p on p.id = pc.propietario_id
  where pc.codigo = p_codigo;
$$;
revoke execute on function public.ver_invitacion(text) from public;
grant  execute on function public.ver_invitacion(text) to anon, authenticated;

-- Aceptar la invitación con la cuenta con la que se ha entrado
create or replace function public.aceptar_invitacion(p_codigo text)
returns void
language plpgsql
security definer set search_path = ''
as $$
declare
  v_propietario uuid;
begin
  select propietario_id into v_propietario
  from public.personas_confianza
  where codigo = p_codigo and estado = 'pendiente';

  if v_propietario is null then
    raise exception 'INVITACION_NO_VALIDA';
  end if;
  if v_propietario = auth.uid() then
    raise exception 'INVITACION_PROPIA';
  end if;
  if exists (select 1 from public.personas_confianza
             where propietario_id = v_propietario and usuario_id = auth.uid()) then
    raise exception 'YA_ERES_DE_CONFIANZA';
  end if;

  update public.personas_confianza
  set usuario_id = auth.uid(), estado = 'aceptada', aceptada_en = now()
  where codigo = p_codigo;
end;
$$;
revoke execute on function public.aceptar_invitacion(text) from public, anon;
grant  execute on function public.aceptar_invitacion(text) to authenticated;
