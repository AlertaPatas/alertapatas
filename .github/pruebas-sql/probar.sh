#!/bin/bash
# Aplica todas las migraciones en un PostgreSQL local vacío y pasa las pruebas de esta carpeta.
#   Uso: PGHOST=… PGPORT=… PGUSER=postgres .github/pruebas-sql/probar.sh [nombre-de-prueba]
# Crea y borra la base «ap_prueba». No usa la red ni ningún proyecto de Supabase.
set -u
aqui=$(cd "$(dirname "$0")" && pwd); base=ap_prueba; mal=0
sql() { psql -qX -v ON_ERROR_STOP=1 "$@"; }
dropdb --if-exists -f $base 2>/dev/null; createdb $base || exit 1
sql -d $base -f "$aqui/00-entorno.sql" 2>/dev/null || exit 1
for f in "$aqui"/../../supabase/[0-9]*.sql; do
  n=$(basename "$f" | cut -c1-2)
  # Las migraciones 35 a 66 llevan una guarda del proyecto de ensayo
  [ "$n" = 35 ] && sql -d $base -c "create table public.ap_v2_guard(project_ref text primary key); insert into public.ap_v2_guard values('cvuveafeczdcgclzkqoy')"
  veces=1; [ "$n" -ge 71 ] 2>/dev/null && veces=2   # desde la 71, se pueden repetir
  for v in $(seq $veces); do
    sed -E '/^create extension/I d' "$f" | sql -d $base >/dev/null 2>/tmp/ap-sql.txt || { echo "Falla al aplicar $(basename "$f")"; grep -v NOTICE /tmp/ap-sql.txt | head; exit 1; }
  done
done
sql -d $base -f "$aqui/01-ayudas.sql" || exit 1
for t in "$aqui"/prueba-${1:-*}.sql; do
  dropdb --if-exists -f ap_prueba_t 2>/dev/null; createdb -T $base ap_prueba_t
  if sql -d ap_prueba_t -f "$t" >/dev/null 2>/tmp/ap-sql.txt; then
    echo "bien  $(basename "$t") · $(psql -d ap_prueba_t -Atc 'select count(*) from prueba.hechas') comprobaciones"
  else echo "MAL   $(basename "$t")"; grep -v NOTICE /tmp/ap-sql.txt | head -4; mal=1; fi
done
dropdb --if-exists -f ap_prueba_t; dropdb --if-exists -f $base
exit $mal
