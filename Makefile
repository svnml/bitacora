# La versión de la imagen se lee del manifiesto, para no escribirla en dos lugares.
IMAGEN  := $(shell sed -n 's/.*image: \(bitacora-web:.*\)/\1/p' labs/deployment/manifests/deployment.yaml)
KUBECTL := kubectl --context k3d-bitacora

LAB ?= deployment
NS_deployment    := bitacora
CARGA_deployment := deployment/web
NS_daemonset     := monitoreo
CARGA_daemonset  := daemonset/node-exporter
NS_observabilidad    := observabilidad
CARGA_observabilidad := deployment/prometheus deployment/blackbox deployment/grafana
NS    := $(NS_$(LAB))
CARGA := $(CARGA_$(LAB))

.PHONY: ayuda dev test probar-alertas arriba cluster imagen desplegar abrir estado pausa abajo

ayuda: ## Muestra los comandos disponibles
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | sed 's/:.*## /\t/' | expand -t 17

dev: ## Abre la web en modo desarrollo, sin clúster
	cd web && npm install && npm run dev

test: ## Ejecuta las pruebas de la web y de las anotaciones
	cd web && npm test

probar-alertas: ## Prueba las alertas de Observabilidad con promtool, sin clúster
	docker run --rm -v $(CURDIR)/labs/observabilidad:/lab:ro --entrypoint promtool \
	  $$(sed -n 's/.*image: \(prom\/prometheus:.*\)/\1/p' labs/observabilidad/manifests/servidor.yaml) \
	  test rules /lab/pruebas/alertas.test.yml

arriba: cluster imagen desplegar ## Crea el clúster, construye la imagen y despliega

cluster: ## Crea el clúster k3d, o lo enciende si estaba detenido
	@if k3d cluster get bitacora >/dev/null 2>&1; then k3d cluster start bitacora; \
	else k3d cluster create --config cluster/k3d.yaml; fi

pausa: ## Detiene el clúster sin borrarlo
	k3d cluster stop bitacora

imagen: ## Construye la imagen y la carga en el clúster
	docker build -f web/Dockerfile -t $(IMAGEN) .
	k3d image import $(IMAGEN) -c bitacora

desplegar: ## Aplica los manifiestos de un lab, por ejemplo LAB=daemonset
	@test -n "$(NS)" || { echo "No existe el lab '$(LAB)'. Usa deployment, daemonset u observabilidad."; exit 1; }
	@if [ -f labs/$(LAB)/manifests/kustomization.yaml ]; then $(KUBECTL) apply -k labs/$(LAB)/manifests; \
	else $(KUBECTL) apply -f labs/$(LAB)/manifests/namespace.yaml && $(KUBECTL) apply -f labs/$(LAB)/manifests/; fi
	@for c in $(CARGA); do $(KUBECTL) -n $(NS) rollout status $$c --timeout=120s || exit 1; done

abrir: ## Publica la web en localhost:8088, o Grafana y Prometheus con LAB=observabilidad
ifeq ($(LAB),observabilidad)
	@echo "Grafana:    http://localhost:3000"; echo "Prometheus: http://localhost:9090"; echo "Ctrl+C para cerrar."
	@trap 'trap - INT TERM; kill 0' INT TERM; \
	$(KUBECTL) -n $(NS) port-forward service/grafana 3000 >/dev/null & \
	$(KUBECTL) -n $(NS) port-forward service/prometheus 9090 >/dev/null & wait
else
	$(KUBECTL) -n bitacora port-forward service/web 8088:80
endif

estado: ## Muestra los objetos de un lab, por ejemplo LAB=daemonset
	$(KUBECTL) -n $(NS) get deployments,replicasets,daemonsets,pods,endpointslices -o wide

abajo: ## Borra el clúster completo
	k3d cluster delete bitacora
