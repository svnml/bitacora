VERSION ?= 1.0.0
IMAGEN  := bitacora-web:$(VERSION)
KUBECTL := kubectl --context k3d-bitacora

.PHONY: ayuda dev test arriba cluster imagen desplegar abrir estado pausa abajo

ayuda: ## Muestra los comandos disponibles
	@grep -E '^[a-z]+:.*##' $(MAKEFILE_LIST) | sed 's/:.*## /\t/' | expand -t 14

dev: ## Abre la web en modo desarrollo, sin clúster
	cd web && npm install && npm run dev

test: ## Ejecuta las pruebas de la web y de las anotaciones
	cd web && npm test

arriba: cluster imagen desplegar ## Crea el clúster, construye la imagen y despliega

cluster: ## Crea el clúster k3d, o lo enciende si estaba detenido
	@if k3d cluster get bitacora >/dev/null 2>&1; then k3d cluster start bitacora; \
	else k3d cluster create --config cluster/k3d.yaml; fi

pausa: ## Detiene el clúster sin borrarlo
	k3d cluster stop bitacora

imagen: ## Construye la imagen y la carga en el clúster
	docker build -f web/Dockerfile -t $(IMAGEN) .
	k3d image import $(IMAGEN) -c bitacora

desplegar: ## Aplica los manifiestos del lab de Deployment
	$(KUBECTL) apply -f labs/deployment/manifests/namespace.yaml
	$(KUBECTL) apply -f labs/deployment/manifests/
	$(KUBECTL) -n bitacora rollout status deployment/web --timeout=90s

abrir: ## Publica la web en http://localhost:8088
	$(KUBECTL) -n bitacora port-forward service/web 8088:80

estado: ## Muestra Deployment, ReplicaSets, pods y endpoints
	$(KUBECTL) -n bitacora get deployment,replicaset,pods,endpointslices -o wide

abajo: ## Borra el clúster completo
	k3d cluster delete bitacora
