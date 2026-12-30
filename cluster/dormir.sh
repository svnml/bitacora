#!/usr/bin/env bash
# Apaga los pods de un lab sin borrar nada, y recuerda cuántos tenía para volver a encenderlos.
set -euo pipefail
orden=$1; shift
k() { kubectl --context k3d-bitacora "$@"; }
for ns in "$@"; do
  k -n "$ns" get deployments,statefulsets -o jsonpath='{range .items[*]}{.kind}/{.metadata.name} {.spec.replicas} {.metadata.annotations.bitacora/replicas}{"\n"}{end}' |
  while read -r objeto ahora antes; do
    if [ "$orden" = dormir ] && [ "$ahora" -gt 0 ]; then
      k -n "$ns" annotate --overwrite "$objeto" "bitacora/replicas=$ahora" >/dev/null </dev/null
      k -n "$ns" scale "$objeto" --replicas=0 </dev/null
    elif [ "$orden" = despertar ] && [ "$ahora" -eq 0 ] && [ -n "$antes" ]; then
      k -n "$ns" scale "$objeto" --replicas="$antes" </dev/null
    fi
  done
done
