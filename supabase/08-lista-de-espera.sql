-- =====================================================================
--  AlertaPatas · Lista de espera de productos (placa, tarjeta, cartel)
--  Cópialo entero en Supabase → SQL Editor → Run. Se puede ejecutar
--  varias veces sin problema.
--
--  Antes la recogía Netlify Forms. Ahora se guarda aquí.
--  Cualquiera puede APUNTARSE (insertar), pero nadie puede leer, cambiar
--  ni borrar la lista desde la web. Solo Jon la ve, en Supabase →
--  Table Editor → lista_espera.
-- =====================================================================

create table if not exists public.lista_espera (
  id          bigint generated always as identity primary key,
  creado      timestamptz not null default now(),
  nombre      text not null check (char_length(nombre) between 1 and 100),
  email       text not null check (char_length(email) between 3 and 200 and email like '%_@_%'),
  servicio    text not null default 'todos' check (servicio in ('placa', 'tarjeta', 'cartel', 'todos')),
  acepta_privacidad boolean not null check (acepta_privacidad)
);

-- Un mismo email solo se apunta una vez (da igual mayúsculas o minúsculas)
create unique index if not exists lista_espera_email_unico
  on public.lista_espera (lower(email));

alter table public.lista_espera enable row level security;
revoke all on public.lista_espera from anon, authenticated;
grant insert (nombre, email, servicio, acepta_privacidad) on public.lista_espera to anon, authenticated;

drop policy if exists "Cualquiera puede apuntarse" on public.lista_espera;
create policy "Cualquiera puede apuntarse"
  on public.lista_espera for insert to anon, authenticated
  with check (true);
