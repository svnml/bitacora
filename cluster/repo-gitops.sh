#!/usr/bin/env bash
# Prepara tienda/, tu copia del repositorio que Argo CD vigila. Si el del clúster está vacío, sube la versión inicial.
# Git viaja por "kubectl exec", así que no hace falta abrir ningún puerto.
set -euo pipefail
cd "$(dirname "$0")/.."

URL='ext::kubectl --context k3d-bitacora -n gitops exec -i deployment/git -c git -- %S /repos/tienda.git'

if [ ! -d tienda/.git ]; then
  git -c protocol.ext.allow=always clone -q "$URL" tienda 2>/dev/null
  # Git desactiva este transporte porque ejecuta programas. Se permite solo en esta copia.
  git -C tienda config protocol.ext.allow always
  git -C tienda config pull.rebase true
fi
if [ -z "$(git -C tienda ls-remote --heads origin main)" ]; then
  # Si recreaste el clúster, tu copia ya tiene la historia: se sube esa.
  if ! git -C tienda rev-parse -q --verify HEAD >/dev/null; then
    git -C tienda symbolic-ref HEAD refs/heads/main
    cp labs/gitops/repo/*.yaml tienda/
    git -C tienda add -A
    git -C tienda -c user.name=Bitácora -c user.email=bitacora@localhost commit -qm "Primera versión de la tienda"
  fi
  git -C tienda push -q -u origin main
fi
echo "Tu copia del repositorio está en tienda/"
