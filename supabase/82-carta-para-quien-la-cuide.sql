-- 82: una carta por mascota, para quien la cuide si te pasa algo.
--   · La escriben y la leen las personas propietarias de la mascota. No sale en ningún QR.
--   · Un contacto solo la lee en una emergencia real, cuando ha aceptado cuidar de esa mascota. En un simulacro, no.
--   · No caduca a los 3 días como la alerta: la lee hasta que digas «Estoy bien», deje de ser su contacto o quites la carta.
--   · Va en su propia tabla: quien puede leer la ficha de una mascota no puede leer su carta.
--   · Si quien la escribió elimina su cuenta, se elimina con ella.
-- Se pega entero en Supabase, SQL Editor, DESPUÉS del 81 y ANTES de publicar la web. Se puede repetir.
begin;
do $$ begin
  if to_regclass('public.casas_v2') is null then raise exception 'Aplica primero el SQL 81'; end if;
end $$;

create table if not exists public.cartas_v2(
  mascota_id uuid primary key references public.mascotas(id) on delete cascade,
  texto text not null check(char_length(texto) between 1 and 6000),
  autor_id uuid not null references public.propietarios(id) on delete cascade,
  actualizada_en timestamptz not null default clock_timestamp()
);
create index if not exists cartas_autor_idx on public.cartas_v2(autor_id);
alter table public.cartas_v2 enable row level security;
revoke all on public.cartas_v2 from public,anon,authenticated;
grant select on public.cartas_v2 to authenticated;
drop policy if exists "Leer las cartas de mis mascotas" on public.cartas_v2;
create policy "Leer las cartas de mis mascotas" on public.cartas_v2 for select to authenticated using (public.es_mi_mascota(mascota_id::text));

-- p_version: la fecha de la carta que se estaba cambiando (vacía si no había). Así dos personas no se pisan.
-- Un texto vacío la elimina.
create or replace function public.guardar_carta_v2(p_mascota uuid,p_texto text,p_version timestamptz default null) returns timestamptz
language plpgsql security definer set search_path='' as $$
declare c public.cartas_v2; limpio text:=btrim(coalesce(p_texto,''),E' \n\r\t'); fecha timestamptz;
begin
  if auth.uid() is null then raise exception 'HAY_QUE_ENTRAR'; end if;
  perform 1 from public.mascotas where id=p_mascota for update;
  if not found or not public.es_mi_mascota(p_mascota::text) then raise exception 'CARTA_NO_DISPONIBLE'; end if;
  if char_length(limpio)>6000 then raise exception 'CARTA_LARGA'; end if;
  select * into c from public.cartas_v2 where mascota_id=p_mascota;
  if coalesce(c.texto,'')=limpio then return c.actualizada_en; end if;   -- repetir la petición no cambia nada
  if c.actualizada_en is distinct from p_version then raise exception 'CARTA_CAMBIADA'; end if;
  if limpio='' then delete from public.cartas_v2 where mascota_id=p_mascota; return null; end if;
  insert into public.cartas_v2 as k(mascota_id,texto,autor_id) values(p_mascota,limpio,auth.uid())
    on conflict(mascota_id) do update set texto=excluded.texto,autor_id=excluded.autor_id,actualizada_en=excluded.actualizada_en
    returning k.actualizada_en into fecha;
  return fecha;
end $$;

-- El enlace personal del contacto es la llave, igual que en ver_alerta.
create or replace function public.leer_cartas_v2(p_token text) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('nombre',m.nombre,'especie',m.especie,'texto',k.texto,'actualizada_en',k.actualizada_en,'de',p.nombre) order by m.nombre),'[]'::jsonb)
  from public.avisos_cadena c
    join public.avisos a on a.id=c.aviso_id and a.tipo='accidente' and not a.es_prueba and a.terminado_en is null
    join public.avisos_mascotas am on am.aviso_id=a.id
    join public.avisos_cadena x on x.id=am.cubierta_por and x.persona_id=c.persona_id   -- se encarga esta misma persona
    join public.cartas_v2 k on k.mascota_id=am.mascota_id
    join public.mascotas m on m.id=k.mascota_id
    join public.propietarios p on p.id=k.autor_id
  where c.token=p_token and public.cuidador_elegible_aviso(a.id,c.persona_id,am.mascota_id); $$;

revoke all on function public.guardar_carta_v2(uuid,text,timestamptz),public.leer_cartas_v2(text) from public,anon,authenticated;
grant execute on function public.guardar_carta_v2(uuid,text,timestamptz) to authenticated;
grant execute on function public.leer_cartas_v2(text) to anon,authenticated;
commit;

-- Para volver atrás: drop function public.leer_cartas_v2(text), public.guardar_carta_v2(uuid,text,timestamptz); drop table public.cartas_v2;
