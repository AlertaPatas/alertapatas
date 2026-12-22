-- =====================================================================
-- 09. AVISOS POR EMAIL
-- Cada vez que se crea un aviso de "He encontrado a…" (placa) o de
-- "Le ha pasado algo" (tarjeta), la base de datos llama a la función
-- enviar-aviso, que manda el email con Resend.
-- Se puede ejecutar varias veces sin problema.
-- =====================================================================

-- La función enviar-aviso entra como "service_role": necesita poder leer estos datos
-- y marcar el aviso como enviado (en este proyecto no tiene permisos por defecto)
grant select, update (enviado_en) on public.avisos to service_role;
grant select on public.propietarios, public.mascotas, public.personas_confianza to service_role;

-- pg_net permite a la base de datos hacer llamadas a internet sin esperar
create extension if not exists pg_net with schema extensions;

create or replace function public.avisar_por_email()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://cvuveafeczdcgclzkqoy.supabase.co/functions/v1/enviar-aviso',
    body := jsonb_build_object('aviso_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json'),
    timeout_milliseconds := 10000
  );
  return new;
exception when others then
  -- Si falla la llamada, el aviso se guarda igual (se ve en Mi cuenta)
  raise warning 'avisar_por_email: %', sqlerrm;
  return new;
end;
$$;
revoke execute on function public.avisar_por_email() from public, anon, authenticated;

drop trigger if exists al_crear_aviso_enviar_email on public.avisos;
create trigger al_crear_aviso_enviar_email
  after insert on public.avisos
  for each row
  when (new.tipo in ('encontrada', 'accidente'))
  execute function public.avisar_por_email();
