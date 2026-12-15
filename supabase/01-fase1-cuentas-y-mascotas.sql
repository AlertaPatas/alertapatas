-- =====================================================================
--  AlertaPatas · Fase 1: cuentas de propietarios y fichas de mascotas
-- =====================================================================
--  CÓMO USARLO: en Supabase, abre "SQL Editor" → "New query",
--  pega TODO este archivo y pulsa "Run". Si lo ejecutas dos veces no pasa nada.
--
--  Piensa en cada "table" como una hoja de Excel:
--    · propietarios → una fila por cada persona con cuenta
--    · mascotas     → una fila por cada mascota
--
--  Las "políticas" (policy) son las reglas de quién puede ver qué.
--  Con ellas, cada propietario SOLO puede ver y cambiar sus cosas.
-- =====================================================================


-- ---------- 1. PROPIETARIOS ----------
-- Supabase ya guarda el email y la contraseña (cifrada) en su sistema
-- de cuentas. Aquí guardamos el resto de datos del propietario.
create table if not exists public.propietarios (
  id                    uuid primary key references auth.users (id) on delete cascade,
  nombre                text not null default '',
  telefono              text,
  acepta_privacidad_en  timestamptz,               -- cuándo aceptó la política (RGPD)
  creado_en             timestamptz not null default now()
);

alter table public.propietarios enable row level security;
grant select, update on public.propietarios to authenticated;

drop policy if exists "Cada propietario ve su perfil" on public.propietarios;
create policy "Cada propietario ve su perfil"
  on public.propietarios for select to authenticated
  using (id = (select auth.uid()));

drop policy if exists "Cada propietario cambia su perfil" on public.propietarios;
create policy "Cada propietario cambia su perfil"
  on public.propietarios for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));


-- Cuando alguien crea una cuenta, se crea automáticamente su fila
-- en "propietarios" con el nombre y la fecha en que aceptó la privacidad.
create or replace function public.crear_propietario()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.propietarios (id, nombre, acepta_privacidad_en)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'nombre', ''),
    (new.raw_user_meta_data ->> 'acepta_privacidad_en')::timestamptz
  );
  return new;
end;
$$;

drop trigger if exists al_crear_cuenta on auth.users;
create trigger al_crear_cuenta
  after insert on auth.users
  for each row execute function public.crear_propietario();


-- ---------- 2. MASCOTAS ----------
create table if not exists public.mascotas (
  id                    uuid primary key default gen_random_uuid(),
  propietario_id        uuid not null default auth.uid()
                        references public.propietarios (id) on delete cascade,
  nombre                text not null,
  especie               text not null default 'perro'
                        check (especie in ('perro', 'gato', 'otro')),
  raza                  text,
  fecha_nacimiento      date,
  senas                 text,   -- color y señas para reconocerla

  -- Lo que podrá ver CUALQUIERA que escanee la placa (fase 3)
  alergias              text,
  veterinario_nombre    text,
  veterinario_telefono  text,

  -- Lo que solo verán tus PERSONAS DE CONFIANZA (fase 2)
  dieta                 text,
  cuidados              text,
  medicacion            text,

  modo_perdida          boolean not null default false,
  creado_en             timestamptz not null default now(),
  actualizado_en        timestamptz not null default now()
);

create index if not exists mascotas_propietario_idx on public.mascotas (propietario_id);

alter table public.mascotas enable row level security;
grant select, insert, update, delete on public.mascotas to authenticated;

drop policy if exists "Ver mis mascotas" on public.mascotas;
create policy "Ver mis mascotas"
  on public.mascotas for select to authenticated
  using (propietario_id = (select auth.uid()));

drop policy if exists "Añadir mis mascotas" on public.mascotas;
create policy "Añadir mis mascotas"
  on public.mascotas for insert to authenticated
  with check (propietario_id = (select auth.uid()));

drop policy if exists "Cambiar mis mascotas" on public.mascotas;
create policy "Cambiar mis mascotas"
  on public.mascotas for update to authenticated
  using (propietario_id = (select auth.uid()))
  with check (propietario_id = (select auth.uid()));

drop policy if exists "Borrar mis mascotas" on public.mascotas;
create policy "Borrar mis mascotas"
  on public.mascotas for delete to authenticated
  using (propietario_id = (select auth.uid()));

-- Apunta solo la fecha de la última modificación
create or replace function public.marcar_actualizado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizado_en = now();
  return new;
end;
$$;

drop trigger if exists al_cambiar_mascota on public.mascotas;
create trigger al_cambiar_mascota
  before update on public.mascotas
  for each row execute function public.marcar_actualizado();


-- ---------- 3. BORRAR MI CUENTA (derecho de supresión, RGPD) ----------
-- Borra la cuenta de quien lo pide y, en cadena, su perfil y sus mascotas.
create or replace function public.borrar_mi_cuenta()
returns void
language sql
security definer set search_path = ''
as $$
  delete from auth.users where id = (select auth.uid());
$$;

revoke execute on function public.borrar_mi_cuenta() from public, anon;
grant  execute on function public.borrar_mi_cuenta() to authenticated;
