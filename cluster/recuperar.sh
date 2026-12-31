#!/usr/bin/env bash
# Lab de Respaldo y recuperación: vuelve la base a un momento. Son los mismos pasos que harías a mano.
set -euo pipefail
hasta=${1:-}
k() { kubectl --context k3d-bitacora -n banco "$@"; }
sql() { k exec postgres-0 -c postgres -- psql -h 127.0.0.1 -U banco -qtAc "$1"; }
[[ -z $hasta || $hasta =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-9]{2}:[0-9]{2}:[0-9]{2}$ ]] || { echo 'Usa: make recuperar HASTA="2026-12-30 21:05:00", en UTC. Sin HASTA, recupera todo lo posible.'; exit 1; }
inicio=$SECONDS
# Deja en "estado" cómo terminó un Job.
esperar() {
  until estado=$(k get "job/$1" -o jsonpath='{.status.conditions[?(@.status=="True")].type}') && [[ $estado =~ Complete|Failed ]]; do sleep 0.5; done
}

echo "1. Apagar PostgreSQL"
k scale statefulset/postgres --replicas=0 >/dev/null
k wait --for=delete pod/postgres-0 --timeout=90s >/dev/null

echo "2. Poner la copia en el disco"
k create configmap objetivo --from-literal=hasta="$hasta" --dry-run=client -o yaml | k apply -f - >/dev/null
k delete job/restaurar --ignore-not-found >/dev/null
k apply -f "$(dirname "$0")/../labs/recuperacion/restaurar.yaml" >/dev/null
esperar restaurar
k logs job/restaurar | sed 's/^/   /'
[[ $estado =~ Complete ]] || { k scale statefulset/postgres --replicas=1 >/dev/null; echo "No se cambió nada, y PostgreSQL vuelve a encender como estaba."; exit 1; }

echo "3. Encender PostgreSQL, que repite el diario"
k scale statefulset/postgres --replicas=1 >/dev/null
for _ in $(seq 150); do
  if [ "$(sql 'select pg_is_in_recovery()' 2>/dev/null)" = f ]; then
    k wait --for=condition=ready pod/postgres-0 --timeout=30s >/dev/null
    echo "   Volvió el servicio en $((SECONDS - inicio)) s"
    # Desde aquí hay una línea de tiempo nueva. Sin su primer tramo y una copia propia, otro desastre
    # volvería a pasar por la antigua, con el error incluido.
    echo "4. Archivar lo nuevo y sacar otra copia"
    sql 'select pg_switch_wal()' >/dev/null
    copia=copia-$(date +%H%M%S)
    k create job --from=cronjob/copia "$copia" >/dev/null
    esperar "$copia"
    k logs "job/$copia" | tail -1 | sed 's/^/   /'
    [[ $estado =~ Complete ]] || { echo "La base volvió, pero la copia nueva falló. No lo dejes así."; exit 1; }
    echo "Listo. Mide lo que se perdió: make medir"
    exit 0
  fi
  if k logs postgres-0 -c postgres --tail=20 2>/dev/null | grep -m1 'FATAL:.*recovery'; then break; fi
  sleep 1
done
echo "PostgreSQL no terminó de recuperar. Mira: kubectl -n banco logs postgres-0"; exit 1
