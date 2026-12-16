-- =====================================================================
--  AlertaPatas · "NUEVO" y "borrar" también para las personas de confianza
--  Cópialo entero en Supabase → SQL Editor → Run. Se puede ejecutar
--  varias veces sin problema.
--
--  Los avisos son del dueño de la mascota: solo él los marca como leídos
--  o los borra de verdad. Las personas de confianza también los ven, así
--  que cada una guarda aquí SU propio estado:
--    · leido  → ya lo ha visto (se quita la etiqueta NUEVO)
--    · oculto → lo ha quitado de SU lista (al dueño no le afecta)
-- =====================================================================

create table if not exists public.avisos_personales (
  aviso_id    uuid not null references public.avisos (id) on delete cascade,
  usuario_id  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  leido       boolean not null default false,
  oculto      boolean not null default false,
  primary key (aviso_id, usuario_id)
);

alter table public.avisos_personales enable row level security;
revoke all on public.avisos_personales from anon, authenticated;
grant select, insert, update, delete on public.avisos_personales to authenticated;

-- Cada persona solo ve y cambia su propio estado, y solo de avisos que puede ver
drop policy if exists "Mi estado de los avisos" on public.avisos_personales;
create policy "Mi estado de los avisos"
  on public.avisos_personales for all to authenticated
  using (usuario_id = (select auth.uid()))
  with check (usuario_id = (select auth.uid())
              and exists (select 1 from public.avisos a where a.id = aviso_id));
