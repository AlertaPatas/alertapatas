#!/bin/bash
# Aplica todas las migraciones en un PostgreSQL local vacío y pasa las pruebas de esta carpeta.
# Con CRLF=1 las aplica como quedan en producción al pegarlas desde el navegador (saltos de línea \r\n).
#   Uso: PGHOST=… PGPORT=… PGUSER=postgres .github/pruebas-sql/probar.sh [nombre-de-prueba]
# Cada vez crea bases nuevas («ap_prueba_…»); no borra ninguna. No usa la red ni ningún proyecto de Supabase.
set -u
aqui=$(cd "$(dirname "$0")" && pwd); base=ap_prueba_$$; mal=0
sql() { psql -qX -v ON_ERROR_STOP=1 "$@"; }
createdb $base || exit 1
sql -d $base -f "$aqui/00-entorno.sql" 2>/dev/null || exit 1
for f in "$aqui"/../../supabase/[0-9]*.sql; do
  n=$(basename "$f" | cut -c1-2)
  # Las migraciones 35 a 66 llevan una guarda del proyecto de ensayo
  [ "$n" = 35 ] && sql -d $base -c "create table public.ap_v2_guard(project_ref text primary key); insert into public.ap_v2_guard values('cvuveafeczdcgclzkqoy')"
  veces=1; [ "$n" -ge 71 ] 2>/dev/null && veces=2   # desde la 71, se pueden repetir
  for v in $(seq $veces); do
    sed -E "/^create extension/I d${CRLF:+;s/\$/\r/}" "$f" | sql -d $base >/dev/null 2>/tmp/ap-$$-sql.txt || { echo "Falla al aplicar $(basename "$f")"; grep -v NOTICE /tmp/ap-$$-sql.txt | head; exit 1; }
  done
done
sql -d $base -f "$aqui/01-ayudas.sql" || exit 1
for t in "$aqui"/prueba-${1:-*}.sql; do
  copia=${base}_$(basename "$t" .sql | tr -c "a-z0-9\n" _); createdb -T $base "$copia"
  if sql -d "$copia" -f "$t" >/dev/null 2>/tmp/ap-$$-sql.txt; then
    echo "bien  $(basename "$t") · $(psql -d "$copia" -Atc 'select count(*) from prueba.hechas') comprobaciones"
  else echo "MAL   $(basename "$t")"; grep -v NOTICE /tmp/ap-$$-sql.txt | head -4; mal=1; fi
done
# Dos conexiones a la vez y la función de la Comunidad con su base de datos de verdad (proveedores fingidos)
if [ -z "${1:-}" ]; then
  esperar=()
  for t in a-la-vez comunidad-completa; do for i in 1 2 3 4; do
    copia=${base}_$(tr -- - _ <<<"$t")_$i; createdb -T $base "$copia"
    PGDATABASE=$copia PARTE=$i/4 node "$aqui/$t.mjs" >"/tmp/ap-$$-$t-$i.txt" 2>&1 & esperar+=("$!:$t-$i")
  done; done
  for e in "${esperar[@]}"; do
    if wait "${e%%:*}"; then tail -1 "/tmp/ap-$$-${e#*:}.txt"; else echo "MAL   ${e#*:}"; tail -8 "/tmp/ap-$$-${e#*:}.txt"; mal=1; fi
  done
fi
exit $mal
