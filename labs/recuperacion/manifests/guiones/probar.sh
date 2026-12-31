#!/bin/sh
# Restaura en un disco temporal, enciende la base y mira qué tan al día quedó.
set -eu
sh /guiones/restaurar.sh
pg_ctl start -D "$PGDATA" -w -t 300 -l /tmp/registro \
  -o "-c archive_mode=off -c listen_addresses='' -c unix_socket_directories=/tmp -c shared_buffers=16MB" >/dev/null || {
  tail -5 /tmp/registro
  exit 1
}
consulta() { psql -h /tmp -U banco -d banco -qtAc "$1"; }
until [ "$(consulta 'select pg_is_in_recovery()')" = f ]; do sleep 1; done
filas=$(consulta 'select count(*) from movimientos')
atraso=$(consulta "select coalesce(extract(epoch from now() - max(hecho))::int, 999999) from movimientos")
pg_ctl stop -D "$PGDATA" -m fast >/dev/null
echo "Recuperadas $filas filas. La última es de hace $atraso s"
if [ "$atraso" -gt "$ATRASO_MAXIMO" ]; then
  echo "FALLA: el respaldo está atrasado. El máximo aceptado es $ATRASO_MAXIMO s"
  exit 1
fi
