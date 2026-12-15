-- =====================================================================
--  AlertaPatas · Avisos al momento (sin refrescar la página)
--  Cópialo entero en Supabase → SQL Editor → Run. Se puede ejecutar
--  varias veces sin problema.
--
--  Activa "Realtime" en la tabla de avisos: cuando se crea un aviso,
--  Supabase se lo manda al momento a quien tenga la web abierta.
--  Las reglas de quién ve qué (RLS) se siguen aplicando: cada persona
--  solo recibe los avisos que ya podía ver.
-- =====================================================================

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'avisos'
  ) then
    alter publication supabase_realtime add table public.avisos;
  end if;
end $$;
