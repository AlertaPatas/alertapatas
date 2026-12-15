-- =====================================================================
--  AlertaPatas · Ficha ampliada: sexo, más especies, quién ve cada dato,
--  datos extra y hasta 3 fotos por mascota
-- =====================================================================
--  CÓMO USARLO: igual que el anterior. Supabase → "SQL Editor" →
--  "New query", pega TODO este archivo y pulsa "Run".
--  Si lo ejecutas dos veces no pasa nada.
-- =====================================================================


-- ---------- 1. NUEVOS DATOS EN LA FICHA ----------
alter table public.mascotas
  -- Macho, hembra o no lo sabe
  add column if not exists sexo text
    check (sexo in ('macho', 'hembra', 'desconocido')),

  -- Quién puede ver cada dato. Ejemplo: {"alergias": "todos", "dieta": "confianza"}
  add column if not exists visibilidad jsonb not null default '{}'::jsonb,

  -- Datos que añade el propio usuario. Ejemplo:
  -- [{"nombre": "Nº de chip", "valor": "9410000...", "visibilidad": "confianza"}]
  add column if not exists campos_extra jsonb not null default '[]'::jsonb,

  -- Hasta 3 fotos. Ejemplo:
  -- [{"ruta": "id-usuario/id-mascota/foto.jpg", "descripcion": "Su pienso", "visibilidad": "todos"}]
  add column if not exists fotos jsonb not null default '[]'::jsonb;

-- Ya no limitamos la especie a perro/gato/otro: la lista está en la web
alter table public.mascotas drop constraint if exists mascotas_especie_check;
alter table public.mascotas drop constraint if exists mascotas_especie_largo;
alter table public.mascotas add constraint mascotas_especie_largo
  check (char_length(especie) between 1 and 40);

-- Límites para que nadie meta cosas raras
alter table public.mascotas drop constraint if exists mascotas_campos_extra_ok;
alter table public.mascotas add constraint mascotas_campos_extra_ok
  check (jsonb_typeof(campos_extra) = 'array' and jsonb_array_length(campos_extra) <= 20);

alter table public.mascotas drop constraint if exists mascotas_fotos_ok;
alter table public.mascotas add constraint mascotas_fotos_ok
  check (jsonb_typeof(fotos) = 'array' and jsonb_array_length(fotos) <= 3);

alter table public.mascotas drop constraint if exists mascotas_visibilidad_ok;
alter table public.mascotas add constraint mascotas_visibilidad_ok
  check (jsonb_typeof(visibilidad) = 'object');


-- ---------- 2. CARPETA PARA LAS FOTOS ----------
-- Una "carpeta" (bucket) PRIVADA: las fotos no se pueden ver con un
-- enlace normal, solo con un permiso temporal que da la web.
-- Máximo 5 MB por foto y solo imágenes.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-mascotas', 'fotos-mascotas', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Cada propietario guarda sus fotos dentro de una carpeta con su id.
-- Estas reglas hacen que SOLO pueda ver, subir y borrar las de su carpeta.
drop policy if exists "Ver mis fotos" on storage.objects;
create policy "Ver mis fotos"
  on storage.objects for select to authenticated
  using (bucket_id = 'fotos-mascotas'
         and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Subir mis fotos" on storage.objects;
create policy "Subir mis fotos"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos-mascotas'
              and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "Borrar mis fotos" on storage.objects;
create policy "Borrar mis fotos"
  on storage.objects for delete to authenticated
  using (bucket_id = 'fotos-mascotas'
         and (storage.foldername(name))[1] = (select auth.uid())::text);
