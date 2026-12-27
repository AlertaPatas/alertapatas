-- Qué hay aplicado y si se puede seguir. Solo lee: no cambia nada. Se puede ejecutar antes y después de cada SQL.
select orden, comprobacion, case when bien then 'sí' else 'NO' end resultado from (values
  (0,'Base al día hasta el 70: existen las tablas de emergencias y de envíos',to_regclass('public.avisos_mascotas') is not null and to_regclass('public.entregas_aviso_v2') is not null),
  (0,'Postgres 15 o posterior',current_setting('server_version_num')::int>=150000),
  (0,'Todas las tablas públicas tienen RLS',not exists(select 1 from pg_class where relnamespace='public'::regnamespace and relkind='r' and not relrowsecurity)),
  (71,'Aplicado el 71',exists(select 1 from information_schema.columns where table_schema='public' and table_name='propietarios' and column_name='tarjeta_comprobada')),
  (72,'Aplicado el 72',to_regclass('public.confianza_consentimientos_v2') is not null),
  (73,'Aplicado el 73',to_regclass('public.avisos_historial_v2') is not null),
  (74,'Aplicado el 74',to_regclass('public.correos_cuenta_v2') is not null),
  (75,'Aplicado el 75',to_regprocedure('public.mis_encargos_v2()') is not null),
  (76,'Aplicado el 76 (un día después de la web)',not has_column_privilege('authenticated','public.avisos','mensaje','select')),
  (77,'Aplicado el 77',to_regclass('public.claves_activacion_v2') is not null),
  (78,'Aplicado el 78',to_regclass('public.comercial_v2') is not null),
  (79,'Aplicado el 79',to_regprocedure('public.admin_camino_v2()') is not null),
  (80,'Aplicado el 80',to_regclass('public.correos_rotos_v2') is not null)
) t(orden,comprobacion,bien) order by orden, comprobacion;
