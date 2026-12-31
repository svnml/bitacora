#!/bin/sh
# Copia completa de los archivos de la base, sin detenerla. Es el punto de partida para recuperar.
set -eu
nombre=$(date -u +%Y%m%d-%H%M%S) parcial=/archivo/base/.parcial
rm -rf "$parcial"
timeout 60 sh -c 'until pg_isready -q -h postgres; do sleep 1; done'
pg_basebackup -h postgres -U respaldador -D "$parcial" --format=tar --gzip --wal-method=none --checkpoint=fast
pg_verifybackup --no-parse-wal "$parcial"
mv "$parcial" "/archivo/base/$nombre"
echo "Copia lista: $nombre ($(du -sh "/archivo/base/$nombre" | cut -f1))"

# Quedan las siete últimas copias, y el diario desde la más antigua de ellas.
ls -1 /archivo/base | sort -r | tail -n +8 | while read -r vieja; do rm -rf "/archivo/base/$vieja"; done
marca=$(tar -xzOf "/archivo/base/$(ls -1 /archivo/base | sort | head -1)/base.tar.gz" backup_label)
primero=$(echo "$marca" | sed -n 's/^START WAL LOCATION.*file \([0-9A-F]*\))$/\1/p')
pg_archivecleanup -x .gz /archivo/wal "$primero"
