#!/bin/sh
# Corre antes que PostgreSQL. Si el disco está vacío pero hay respaldos, se niega a empezar de cero.
set -eu
mkdir -p /archivo/wal /archivo/base
if [ ! -s "$PGDATA/PG_VERSION" ] && [ -n "$(ls /archivo/base)" ]; then
  echo "El disco está vacío y hay respaldos. No voy a crear una base nueva: usa make recuperar"
  exit 1
fi
