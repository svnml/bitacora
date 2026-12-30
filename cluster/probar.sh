#!/usr/bin/env bash
# Despliega la imagen en un clúster temporal y comprueba que responde.
# Usa el kubectl que viene dentro de k3s: así solo hace falta Docker y k3d.
set -euo pipefail
cd "$(dirname "$0")/.."

CLUSTER=bitacora-ci   # Nunca "bitacora": ese es el clúster de estudio.
K3D_VERSION=v5.9.0
K3D_SHA256=06d8f25bc3a971c4eb29e0ff08429b180402db0f4dec838c9eac427e296800a0
IMAGEN=$(make -s nombre-imagen)
k() { docker exec -i "k3d-$CLUSTER-server-0" kubectl "$@"; }

instalar_k3d() {
  mkdir -p .herramientas
  export PATH="$PWD/.herramientas:$PATH"
  command -v k3d >/dev/null && return
  curl -fsSLo .herramientas/k3d "https://github.com/k3d-io/k3d/releases/download/$K3D_VERSION/k3d-linux-amd64"
  echo "$K3D_SHA256  .herramientas/k3d" | sha256sum -c - || { rm .herramientas/k3d; exit 1; }
  chmod +x .herramientas/k3d
}

case "${1:-}" in
  probar)
    instalar_k3d
    [ -f imagen.tar.gz ] && docker load -i imagen.tar.gz
    k3d cluster create "$CLUSTER" --no-lb --k3s-arg "--disable=traefik,metrics-server@server:0" \
      --image "$(sed -n 's/^image: //p' cluster/k3d.yaml)" --kubeconfig-update-default=false --wait --timeout 120s
    k3d image import "$IMAGEN" -c "$CLUSTER"
    for f in namespace deployment service; do k apply -f - < "labs/deployment/manifests/$f.yaml"; done
    k -n bitacora rollout status deployment/web --timeout=90s
    # Desde un pod y por el nombre del Service: prueba el DNS, el Service y la aplicación.
    for i in 1 2 3 4 5; do
      [ "$(k -n bitacora exec deployment/web -- wget -qO- -T 3 http://web/healthz)" = ok ] && { echo "Responde: ok"; exit 0; }
      sleep 2
    done
    echo "El Service no respondió"; exit 1 ;;
  diagnosticar)
    k -n bitacora get pods -o wide || true
    k -n bitacora get events --sort-by=.lastTimestamp | tail -15 || true
    k -n bitacora logs deployment/web --tail=20 || true ;;
  borrar)
    instalar_k3d
    k3d cluster delete "$CLUSTER" ;;
  *) echo "Uso: $0 probar|diagnosticar|borrar"; exit 1 ;;
esac
