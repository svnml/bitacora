#!/bin/sh
# Escribe dos movimientos por segundo, y anota afuera de la base solo los que le confirmaron.
numero=$(date +%s)0
while true; do
  numero=$((numero + 1))
  if psql -qc "insert into movimientos (numero, monto) values ($numero, $((numero % 90 + 10)))" >/dev/null 2>&1; then
    echo "ok $numero"
  else
    echo "falla $numero"
  fi
  sleep 0.5
done
