-- =====================================================================
-- 24. ENTRAR CON GOOGLE
--
-- Al crear una cuenta con Google no se rellena nuestro formulario: el nombre viene de Google
-- («full_name» o «name») y la aceptación de la privacidad es el texto que hay junto al botón
-- («Al continuar con Google, aceptas la política de privacidad»), así que se guarda la fecha
-- de ese momento. Las cuentas con email y contraseña siguen igual que antes.
--
-- Se puede ejecutar varias veces sin problema. No depende de los anteriores (19-23).
-- =====================================================================
create or replace function public.crear_propietario()
returns trigger
language plpgsql
security definer set search_path = ''
as $$
begin
  insert into public.propietarios (id, nombre, acepta_privacidad_en)
  values (
    new.id,
    left(coalesce(nullif(new.raw_user_meta_data ->> 'nombre', ''),
                  new.raw_user_meta_data ->> 'full_name',
                  new.raw_user_meta_data ->> 'name', ''), 80),
    coalesce((new.raw_user_meta_data ->> 'acepta_privacidad_en')::timestamptz,
             case when coalesce(new.raw_app_meta_data ->> 'provider', 'email') <> 'email' then now() end)
  );
  return new;
end;
$$;
