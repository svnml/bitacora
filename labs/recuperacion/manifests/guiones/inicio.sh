#!/bin/sh
# Corre una sola vez, al crear la base.
set -eu
psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v clave="$CLAVE_RESPALDO" <<'SQL'
CREATE TABLE movimientos (
  numero bigint PRIMARY KEY,
  monto  int NOT NULL,
  hecho  timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE ROLE respaldador LOGIN REPLICATION PASSWORD :'clave';
SQL
echo "host replication respaldador all scram-sha-256" >> "$PGDATA/pg_hba.conf"
