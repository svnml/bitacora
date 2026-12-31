#!/bin/sh
# Deja en $PGDATA la última copia anterior a $HASTA. PostgreSQL hace el resto al arrancar.
set -eu
tope=99999999-999999
if [ -n "${HASTA:-}" ]; then
  tope=$(date -u -d "$HASTA" +%Y%m%d-%H%M%S)
fi
base=$(ls -1 /archivo/base | sort | awk -v tope="$tope" '$0 <= tope' | tail -1)
if [ -z "$base" ]; then
  echo "No hay ninguna copia anterior a $HASTA UTC. La más antigua es $(ls -1 /archivo/base | sort | head -1)"
  exit 1
fi

# Lo que había se aparta, no se borra: puede ser lo único que quede.
if [ -d "$PGDATA" ]; then
  mv "$PGDATA" "$PGDATA.antes-$(date -u +%H%M%S)"
fi
mkdir -p "$PGDATA"
chmod 700 "$PGDATA"
tar -xzf "/archivo/base/$base/base.tar.gz" -C "$PGDATA"

cat >> "$PGDATA/postgresql.auto.conf" <<CONF
restore_command = 'gunzip -c /archivo/wal/%f.gz > %p'
recovery_target_time = '${HASTA:+$HASTA+00}'
recovery_target_action = 'promote'
CONF
touch "$PGDATA/recovery.signal"
echo "Copia $base en su lugar. Falta repetir el diario hasta ${HASTA:-el final}"
