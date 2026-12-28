-- Ayudas para las pruebas: cambiar de persona, comprobar y esperar errores.
create schema prueba; grant usage on schema prueba to public;
create table prueba.hechas(id serial, texto text); 
create function prueba.usuario(p_nombre text,p_email text,p_confirmado boolean default true,p_anonimo boolean default false) returns uuid
language plpgsql security definer as $$ declare u uuid; begin
  insert into auth.users(email,email_confirmed_at,is_anonymous,raw_user_meta_data)
    values(p_email,case when p_confirmado then now() end,p_anonimo,jsonb_build_object('nombre',p_nombre)) returning id into u;
  update public.propietarios set nombre=coalesce(p_nombre,'') where id=u; return u; end $$;
create function prueba.mascota(p_dueno uuid,p_nombre text,p_especie text default 'perro') returns uuid
language plpgsql security definer as $$ declare m uuid; begin
  insert into public.mascotas(propietario_id,nombre,especie) values(p_dueno,p_nombre,p_especie) returning id into m; return m; end $$;
-- null = sin sesión; 'servidor' = volver a mandar como administración de la base de datos
create function prueba.como(p_usuario uuid) returns void language plpgsql as $$ begin
  perform set_config('role','none',false);
  perform set_config('request.jwt.claims',case when p_usuario is null then '{"role":"anon"}' else json_build_object('sub',p_usuario,'role','authenticated',
    'is_anonymous',(select is_anonymous from auth.users where id=p_usuario))::text end,false);
  perform set_config('role',case when p_usuario is null then 'anon' else 'authenticated' end,false); end $$;
create function prueba.servidor() returns void language plpgsql as $$ begin
  perform set_config('role','none',false); perform set_config('request.jwt.claims','',false); end $$;
create function prueba.anotar(p text) returns void language sql security definer as $$ insert into prueba.hechas(texto) values(p) $$;
create function prueba.igual(p_que text,p_sale text,p_esperado text) returns void language plpgsql as $$ begin
  if p_sale is distinct from p_esperado then raise exception 'MAL · %: sale «%», se esperaba «%»',p_que,p_sale,p_esperado; end if;
  perform prueba.anotar(p_que); end $$;
create function prueba.cierto(p_que text,p boolean) returns void language sql as $$ select prueba.igual(p_que,p::text,'true') $$;
-- Tiene que fallar con ese error, y sin dejar nada a medias
create function prueba.falla(p_que text,p_sql text,p_error text) returns void language plpgsql as $$ declare sale text; begin
  begin execute p_sql; sale:='(sin error)'; exception when others then sale:=sqlerrm; end;
  if position(p_error in sale)=0 then raise exception 'MAL · %: sale «%», se esperaba el error «%»',p_que,sale,p_error; end if;
  perform prueba.anotar(p_que); end $$;
-- Las pruebas preparan contactos ya aceptados escribiendo en la base de datos. Desde el SQL 89 cada mascota necesita su sí:
-- aquí se anota solo cuando escribe el servidor. Lo que hace una persona pasa por las reglas de verdad.
create function prueba.dar_por_aceptada() returns trigger language plpgsql security definer as $$ begin
  if auth.uid() is null then
    insert into public.confianza_consentimientos_v2(propietario_id,persona_id,mascota_id,usuario_id,huella_email,estado)
      select propietario_id,id,new.mascota_id,usuario_id,public.huella_email_v2(email),'aceptada' from public.personas_confianza where id=new.persona_id and estado='aceptada'
      on conflict do nothing;
  end if;
  return new; end $$;
create trigger a_prueba_dar_por_aceptada before insert on public.confianza_mascotas for each row execute function prueba.dar_por_aceptada();
