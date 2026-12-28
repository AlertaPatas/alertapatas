-- Qué hay aplicado del 83 al 88 y si se puede seguir. Solo lee: no cambia nada. Se puede ejecutar antes y después.
-- Antes de pegar el SQL: las filas 0 en «sí» y las demás en «NO». Después: todas en «sí».
select orden, comprobacion, case when bien then 'sí' else 'NO' end resultado from (values
  (0,'Base al día hasta el 82',to_regclass('public.casas_v2') is not null and to_regclass('public.cartas_v2') is not null and to_regclass('public.correos_rotos_v2') is not null),
  (0,'Postgres 15 o posterior',current_setting('server_version_num')::int>=150000),
  (0,'Todas las tablas públicas tienen RLS',not exists(select 1 from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity)),
  (0,'Prueba, stock y recordatorios apagados',(select not activo and not hay_stock and not recordatorios from public.comercial_v2)),
  (0,'Ninguna emergencia abierta ahora mismo',not exists(select 1 from public.avisos where tipo='accidente' and terminado_en is null and eliminada_en is null)),
  (83,'Aplicado el 83',to_regprocedure('public.tiene_kit_v2(uuid,timestamptz)') is not null),
  (84,'Aplicado el 84',to_regclass('public.recogidas_v2') is not null),
  (85,'Aplicado el 85',to_regclass('public.correos_envios_v2') is not null and to_regprocedure('public.finalizar_busqueda_v2(uuid,boolean,timestamptz)') is not null),
  (86,'Aplicado el 86',exists(select 1 from information_schema.columns where table_schema='public' and table_name='codigos_fisicos' and column_name='casa_pendiente')),
  (87,'Aplicado el 87',exists(select 1 from information_schema.columns where table_schema='public' and table_name='alertas_comunidad' and column_name='envio') and to_regprocedure('public.reserva_comunidad_v2(uuid[])') is not null),
  (88,'Aplicado el 88',to_regprocedure('public.inicio_prueba_v2(uuid)') is not null)
) t(orden,comprobacion,bien) order by orden, comprobacion;
