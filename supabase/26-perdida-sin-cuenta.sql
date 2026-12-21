-- =====================================================================
-- 26. «HE PERDIDO A MI MASCOTA» SIN TENER CUENTA
--
-- Quien acaba de perder a su mascota no tiene que crear una cuenta antes de pedir ayuda:
-- la página perdida.html abre una cuenta provisional (sesión anónima de Supabase),
-- crea la ficha con el modo búsqueda ya activado y manda un email para confirmar la dirección.
-- Al confirmarlo, la cuenta provisional pasa a ser una cuenta normal (mismo usuario, mismos datos).
--
-- Para evitar abusos, una cuenta provisional solo puede tener UNA mascota.
-- Para que funcione, en Supabase: Authentication → Sign In / Providers → «Allow anonymous sign-ins».
--
-- Se puede ejecutar varias veces sin problema. Va después del 25.
-- =====================================================================

create or replace function public.limitar_mascotas_cuenta_provisional()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  if coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
     and exists (select 1 from public.mascotas where propietario_id = new.propietario_id) then
    raise exception 'CUENTA_PROVISIONAL_UNA_MASCOTA';
  end if;
  return new;
end;
$$;
revoke execute on function public.limitar_mascotas_cuenta_provisional() from public, anon, authenticated;

drop trigger if exists al_crear_mascota_cuenta_provisional on public.mascotas;
create trigger al_crear_mascota_cuenta_provisional
  before insert on public.mascotas
  for each row execute function public.limitar_mascotas_cuenta_provisional();
