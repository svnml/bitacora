#!/bin/sh
# PostgreSQL lo llama con cada tramo de su diario (WAL). Si termina con error, lo guarda y reintenta.
set -eu
origen=$1 destino=/archivo/wal/$2.gz
if [ -f "$destino" ]; then
  gunzip -c "$destino" | cmp -s - "$origen" && exit 0
  echo "$2 ya existe y es distinto: no lo piso" >&2
  exit 1
fi
gzip -c "$origen" > "$destino.parcial"
sync "$destino.parcial"
mv "$destino.parcial" "$destino"
