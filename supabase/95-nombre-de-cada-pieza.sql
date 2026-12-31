-- 95: decir qué es cada pieza comprada (tarjeta o llavero) y dónde se lleva («Mochila», «Llaves de casa»…).
--   · Todas salen de fábrica como «tarjeta o llavero». Con varias en la cuenta no se sabía cuál era cuál.
--   · Solo lo ve y lo cambia quien la activó. Si la pieza cambia de dueño, se borra.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 94 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regprocedure('public.quitar_placa_v2(text)') is null then raise exception 'Falta el SQL 94'; end if;
end $$;

alter table public.codigos_fisicos add column if not exists forma text, add column if not exists nombre text;
alter table public.codigos_fisicos drop constraint if exists pieza_descrita_v2;
alter table public.codigos_fisicos add constraint pieza_descrita_v2 check (
  (forma is null or (tipo='tarjeta' and forma in ('tarjeta','llavero'))) and (nombre is null or (tipo='tarjeta' and char_length(nombre) between 1 and 30)));

create or replace function public.olvidar_pieza_v2() returns trigger language plpgsql set search_path='' as $$
begin new.forma:=null; new.nombre:=null; return new; end $$;
drop trigger if exists al_cambiar_dueno_olvidar_pieza_v2 on public.codigos_fisicos;
create trigger al_cambiar_dueno_olvidar_pieza_v2 before update on public.codigos_fisicos
  for each row when (old.usuario_id is distinct from new.usuario_id and (old.forma is not null or old.nombre is not null)) execute function public.olvidar_pieza_v2();

create or replace function public.describir_pieza_v2(p_codigo text, p_forma text, p_nombre text) returns boolean
language plpgsql security definer set search_path='' as $$
declare limpio text:=nullif(btrim(regexp_replace(coalesce(p_nombre,''),'\s+',' ','g')),'');
begin
  if auth.uid() is null then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  if p_forma is null or p_forma not in ('tarjeta','llavero') or char_length(limpio)>30 then raise exception 'PIEZA_NO_VALIDA'; end if;
  update public.codigos_fisicos set forma=p_forma,nombre=limpio
    where codigo=upper(p_codigo) and tipo='tarjeta' and usuario_id=auth.uid() and activado_en is not null and revocado_en is null;
  if not found then raise exception 'PRODUCTO_NO_DISPONIBLE'; end if;
  return true;
end $$;
revoke all on function public.describir_pieza_v2(text,text,text) from public,anon,authenticated;
grant execute on function public.describir_pieza_v2(text,text,text) to authenticated;
commit;

-- Para volver atrás: drop function public.describir_pieza_v2(text,text,text);
--   drop trigger al_cambiar_dueno_olvidar_pieza_v2 on public.codigos_fisicos; drop function public.olvidar_pieza_v2();
--   alter table public.codigos_fisicos drop column forma, drop column nombre;
