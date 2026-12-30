#!/usr/bin/env bash
# Ejecuta .github/workflows/ci.yml con act, como si fuera un pull request.
# Trabaja sobre una copia del repo: "npm ci" no toca los node_modules que estás usando.
# El trabajo "publicar" solo corre al subir a main, así que aquí nunca se publica.
set -euo pipefail

# Con menos memoria, Docker empieza a reiniciar los pods de los labs.
libre=$(docker run --rm busybox:1.38.0 free -m | awk '/^Mem:/ {print $NF}')
if [ "$libre" -lt 1400 ]; then
  echo "Docker tiene $libre MB libres y el CI necesita 1400. Apaga algún lab que no estés usando, por ejemplo:"
  echo "  kubectl -n observabilidad scale deployment --all --replicas=0"
  echo "Para volver a encenderlo: make desplegar LAB=observabilidad"
  exit 1
fi
cd "$(dirname "$0")/.."

ACT_VERSION=v0.2.99
ACT_SHA256=244abf6b011257ae959be907d618a8243863991020190c9107e151b545e32cdd
ACT=.herramientas/act-$ACT_VERSION

mkdir -p .herramientas
if [ ! -x "$ACT" ]; then
  curl -fsSLo .herramientas/act.tar.gz "https://github.com/nektos/act/releases/download/$ACT_VERSION/act_Linux_x86_64.tar.gz"
  echo "$ACT_SHA256  .herramientas/act.tar.gz" | sha256sum -c -
  tar -xzf .herramientas/act.tar.gz -C .herramientas act
  mv .herramientas/act "$ACT"
  rm .herramientas/act.tar.gz
fi

COPIA=$PWD/.herramientas/copia
rm -rf "$COPIA"
mkdir -p "$COPIA"
git ls-files -z --cached --others --exclude-standard | while IFS= read -r -d '' f; do [ -e "$f" ] && printf '%s\0' "$f"; done |
  tar --null -cf - -T - | tar -xf - -C "$COPIA"
git -C "$COPIA" init -q -b prueba
git -C "$COPIA" add -A
git -C "$COPIA" -c user.name=ci -c user.email=ci@localhost commit -qm copia

# act no lee el contexto de Docker; sin esto falla con Docker Desktop.
export DOCKER_HOST=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}

RUNNER=catthehacker/ubuntu:act-24.04

# Los trabajos se pasan la imagen por un servidor de act. El porqué del relevo está en ese archivo.
if [ "$(docker info --format '{{.OperatingSystem}}')" = "Docker Desktop" ]; then
  docker rm -f bitacora-relevo >/dev/null 2>&1 || true
  docker run -d --rm --name bitacora-relevo --network host --entrypoint node \
    -v "$PWD/cluster/relevo-act.js:/relevo.js:ro" "$RUNNER" /relevo.js >/dev/null
  trap 'docker rm -f bitacora-relevo >/dev/null 2>&1' EXIT
else
  echo "Aviso: sin Docker Desktop, act puede fallar al traspasar la imagen entre trabajos (nektos/act#6114)."
fi

# Compilar el SDK de AWS pide más de 1 GB. Con el clúster encendido no hay tanto, así que Go compila
# de a un paquete y guarda el resultado en volúmenes: solo la primera vez es lenta.
"$PWD/$ACT" pull_request ${1:+--job "$1"} --directory "$COPIA" --bind --rm --no-cache-server \
  --container-daemon-socket unix:///var/run/docker.sock \
  --action-cache-path "$PWD/.herramientas/acciones" \
  --artifact-server-path "$PWD/.herramientas/artefactos" \
  --env GOFLAGS=-p=1 --env GOMEMLIMIT=500MiB --env GOMAXPROCS=2 \
  --container-options "-v bitacora-go-build:/root/.cache/go-build -v bitacora-go-mod:/root/go/pkg/mod" \
  --platform ubuntu-24.04="$RUNNER"
