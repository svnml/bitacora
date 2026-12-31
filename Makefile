# La versión de la imagen se lee del manifiesto, para no escribirla en dos lugares.
IMAGEN  := $(shell sed -n 's/.*image: \(bitacora-web:.*\)/\1/p' labs/deployment/manifests/deployment.yaml)
IMAGEN_COLAS := $(shell sed -n 's/.*image: \(bitacora-colas:.*\)/\1/p' labs/colas/manifests/consumidor.yaml)
IMAGEN_API := $(shell sed -n 's/.*image: \(bitacora-entradas:.*\)/\1/p' labs/api/manifests/api.yaml | head -1)
IMAGEN_GIT := $(shell sed -n 's/.*image: \(bitacora-git:.*\)/\1/p' labs/gitops/manifests/git.yaml | head -1)
KUBECTL := kubectl --context k3d-bitacora

REPO ?= bitacora
LAB ?= deployment
NS_deployment    := bitacora
CARGA_deployment := deployment/web
NS_daemonset     := monitoreo
CARGA_daemonset  := daemonset/node-exporter
NS_observabilidad    := observabilidad
CARGA_observabilidad := deployment/prometheus deployment/blackbox deployment/grafana
NS_ingress    := ingress
CARGA_ingress := deployment/traefik
NS_colas    := colas
CARGA_colas := deployment/cola deployment/valkey deployment/consumidor
NS_statefulset    := datos
CARGA_statefulset := statefulset/postgres
NS_seguridad    := seguridad
CARGA_seguridad := deployment/api deployment/panel deployment/intruso
NS_autoescalado    := escala
CARGA_autoescalado := deployment/calculadora
NS_gitops    := gitops
CARGA_gitops := deployment/git
NS_diagnostico    := cafeteria
CARGA_diagnostico := deployment/almacen deployment/menu deployment/web deployment/cliente
NS_helm    := libreria-produccion
CARGA_helm := deployment/libreria
NS_api    := entradas
CARGA_api := statefulset/postgres deployment/api deployment/cliente
NS_trazas    := trazas
CARGA_trazas := deployment/loki deployment/tempo daemonset/recolector
NS_recuperacion    := banco
CARGA_recuperacion := statefulset/postgres deployment/cajero
NS_terraform    := terraform
CARGA_terraform :=
NS    := $(NS_$(LAB))
CARGA := $(CARGA_$(LAB))

CERT_MANAGER := https://github.com/cert-manager/cert-manager/releases/download/v1.22.0/cert-manager.yaml

.PHONY: pagina ayuda dev test probar-alertas arriba cluster imagen requisitos-ingress requisitos-statefulset requisitos-gitops requisitos-diagnostico requisitos-helm requisitos-terraform requisitos-api requisitos-trazas requisitos-recuperacion recuperar medir construir-api probar-api escanear-api api clave-api traza buscar-trazas registros revisar-chart probar-terraform caso pista comprobar rendirse probar-casos clave-argocd sql construir-colas requisitos-colas cola probar-colas desplegar abrir estado dormir despertar pausa abajo \
  nombre-imagen construir escanear escanear-colas guardar-imagen revisar revisar-workflows revisar-manifiestos \
  probar-despliegue diagnosticar-despliegue borrar-prueba ci-local

ayuda: ## Muestra los comandos disponibles
	@grep -E '^[a-z-]+:.*##' $(MAKEFILE_LIST) | sed 's/:.*## /\t/' | expand -t 17

# GitHub Pages sirve el sitio en /<repositorio>/. No sabe de rutas de React: para cualquier dirección
# que no sea un archivo entrega 404.html, que aquí es la misma página.
pagina: ## Construye la versión estática en web/dist, para GitHub Pages
	cd web && npm run build -- --base=/$(REPO)/
	cp web/dist/index.html web/dist/404.html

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
	$(MAKE) construir
	k3d image import $(IMAGEN) -c bitacora

# cert-manager valida sus propios objetos, así que debe estar listo antes de crear un certificado.
requisitos-ingress:
	@docker port k3d-bitacora-serverlb 443 >/dev/null 2>&1 || \
	  k3d cluster edit bitacora --port-add "8080:80@loadbalancer" --port-add "8443:443@loadbalancer"
	$(KUBECTL) apply --server-side -f $(CERT_MANAGER) >/dev/null
	@for d in cert-manager cert-manager-cainjector cert-manager-webhook; do \
	  $(KUBECTL) -n cert-manager rollout status deployment/$$d --timeout=120s || exit 1; done

construir-colas:
	docker build -t $(IMAGEN_COLAS) labs/colas/app

requisitos-colas: construir-colas
	k3d image import $(IMAGEN_COLAS) -c bitacora

# El repositorio debe existir antes que la aplicación. --server-side: los tipos de Argo CD no caben en un apply normal.
requisitos-gitops:
	docker build -q -t $(IMAGEN_GIT) labs/gitops/git
	k3d image import $(IMAGEN_GIT) -c bitacora
	$(KUBECTL) apply --server-side -k labs/gitops/argocd >/dev/null
	$(KUBECTL) apply -f labs/gitops/manifests/namespace.yaml -f labs/gitops/manifests/git.yaml
	$(KUBECTL) -n gitops rollout status deployment/git --timeout=120s
	@./cluster/repo-gitops.sh
	@for c in deployment/argocd-redis deployment/argocd-repo-server deployment/argocd-server statefulset/argocd-application-controller; do \
	  $(KUBECTL) -n argocd rollout status $$c --timeout=180s || exit 1; done

# Una versión fija, para que el CI y tu máquina rellenen las plantillas igual.
HELM_VERSION := v4.3.3
HELM_SHA256  := 6cdf79e68da335e67f615c89c9ff090ff4733dbfef5ee8fd5f93ffbdd7460656
HELM         := .herramientas/helm-$(HELM_VERSION)

$(HELM):
	@mkdir -p .herramientas
	curl -fsSLo $@.tar.gz https://get.helm.sh/helm-$(HELM_VERSION)-linux-amd64.tar.gz
	echo "$(HELM_SHA256)  $@.tar.gz" | sha256sum -c -
	tar -xzOf $@.tar.gz linux-amd64/helm > $@.tmp && chmod +x $@.tmp && mv $@.tmp $@ && rm $@.tar.gz

# Si tienes Go, compila en tu máquina y reemplaza con eso la etapa "build" del Dockerfile. Con el clúster
# encendido, compilar dentro de Docker puede dejarlo sin memoria.
construir-api:
	@mkdir -p .herramientas/api-build
	@if command -v go >/dev/null; then \
	  (cd labs/api/app && CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags='-s -w' -o $(CURDIR)/.herramientas/api-build/entradas .) && \
	  docker build -q -t $(IMAGEN_API) --build-context build=.herramientas/api-build labs/api/app; \
	else docker build -t $(IMAGEN_API) labs/api/app; fi

# La clave de la base y el token se inventan aquí y viven solo en el clúster.
requisitos-api: construir-api
	k3d image import $(IMAGEN_API) -c bitacora
	@$(KUBECTL) apply -f labs/api/manifests/namespace.yaml
	@$(KUBECTL) -n entradas get secret entradas >/dev/null 2>&1 || \
	  $(KUBECTL) -n entradas create secret generic entradas --from-literal=clave="$$(openssl rand -hex 16)" --from-literal=token="$$(openssl rand -hex 16)"

# La API lee la conexión al arrancar, por eso el ConfigMap va antes. Grafana es el del lab de Observabilidad.
requisitos-trazas:
	@$(KUBECTL) apply -f labs/api/manifests/namespace.yaml -f labs/trazas/manifests/conexion.yaml
	$(MAKE) desplegar LAB=api
	$(MAKE) desplegar LAB=observabilidad

requisitos-recuperacion:
	@$(KUBECTL) apply -f labs/recuperacion/manifests/namespace.yaml
	@$(KUBECTL) -n banco get secret banco >/dev/null 2>&1 || \
	  $(KUBECTL) -n banco create secret generic banco --from-literal=clave="$$(openssl rand -hex 16)" --from-literal=respaldador="$$(openssl rand -hex 16)"

recuperar: ## Vuelve la base del lab de Recuperación a un momento, en UTC, con HASTA="2026-12-30 21:05:00"
	@./cluster/recuperar.sh "$(HASTA)"

medir: ## Cuenta lo que se perdió y cuánto duró la caída, en los últimos MINUTOS=5
	@node cluster/medir.mjs $(MINUTOS)

requisitos-helm: $(HELM)

requisitos-terraform:
	@command -v terraform >/dev/null || { echo "Falta Terraform: https://developer.hashicorp.com/terraform/install"; exit 1; }

requisitos-diagnostico:
	@node cluster/caso.mjs restaurar

# Como variable de entorno, las comillas y llaves de la consulta llegan intactas.
export Q
traza: ## Dibuja una traza en la terminal, con ID=
	@node cluster/trazas.mjs traza "$(ID)"

buscar-trazas: ## Busca trazas, por ejemplo Q='{ duration > 500ms }'
	@node cluster/trazas.mjs buscar "$$Q"

registros: ## Busca en los logs, por ejemplo Q='{service_name="api"} |= "error"'
	@node cluster/trazas.mjs registros "$$Q"

caso: ## Rompe la cafetería sin decir cómo; CUANTOS=2 mezcla dos fallas
	@node cluster/caso.mjs nuevo "$(or $(CUANTOS),1)" "$(CASO)"

pista: ## Muestra la siguiente pista del caso abierto
	@node cluster/caso.mjs pista || true

comprobar: ## Dice si el caso quedó resuelto
	@node cluster/caso.mjs comprobar || true

rendirse: ## Muestra la causa y el arreglo del caso
	@node cluster/caso.mjs rendirse || true

probar-casos:
	node cluster/grabar-casos.mjs $(CASO)

clave-argocd: ## Muestra la clave inicial del usuario admin de Argo CD
	@$(KUBECTL) -n argocd get secret argocd-initial-admin-secret -o jsonpath='{.data.password}' | base64 -d; echo

# La clave se inventa aquí y vive solo en el clúster: nunca pasa por el repositorio.
requisitos-statefulset:
	@$(KUBECTL) apply -f labs/statefulset/manifests/namespace.yaml
	@$(KUBECTL) -n datos get secret postgres >/dev/null 2>&1 || \
	  $(KUBECTL) -n datos create secret generic postgres --from-literal=clave="$$(openssl rand -hex 16)"

desplegar: $(if $(filter ingress colas statefulset gitops diagnostico helm terraform api trazas recuperacion,$(LAB)),requisitos-$(LAB)) ## Aplica los manifiestos de un lab, por ejemplo LAB=daemonset
	@test -n "$(NS)" || { echo "No existe el lab '$(LAB)'. Usa deployment, daemonset, observabilidad, ingress, colas, statefulset, seguridad, autoescalado, gitops, diagnostico, helm, terraform, api, trazas o recuperacion."; exit 1; }
	@if [ -f labs/$(LAB)/manifests/kustomization.yaml ]; then $(KUBECTL) apply -k labs/$(LAB)/manifests; \
	elif [ -d labs/$(LAB)/chart ]; then $(KUBECTL) apply -f labs/$(LAB)/manifests/ && for a in pruebas produccion; do \
	  $(HELM) --kube-context k3d-bitacora upgrade --install libreria labs/$(LAB)/chart -n libreria-$$a \
	    -f labs/$(LAB)/ambientes/$$a.yaml --wait --timeout 2m --hide-notes || exit 1; done; \
	elif [ -d labs/$(LAB)/infra ]; then $(KUBECTL) apply -f labs/$(LAB)/manifests/ && cd labs/$(LAB)/infra && \
	  terraform init -input=false >/dev/null && terraform apply -input=false -auto-approve; \
	else $(KUBECTL) apply -f labs/$(LAB)/manifests/namespace.yaml && $(KUBECTL) apply -f labs/$(LAB)/manifests/; fi
	@for c in $(CARGA); do $(KUBECTL) -n $(NS) rollout status $$c --timeout=120s || exit 1; done

abrir: ## Publica la web en localhost:8088, o Grafana y Prometheus con LAB=observabilidad
ifeq ($(LAB),observabilidad)
	@echo "Grafana:    http://localhost:3000"; echo "Prometheus: http://localhost:9090"; echo "Ctrl+C para cerrar."
	@trap 'trap - INT TERM; kill 0' INT TERM; \
	$(KUBECTL) -n $(NS) port-forward service/grafana 3000 >/dev/null & \
	$(KUBECTL) -n $(NS) port-forward service/prometheus 9090 >/dev/null & wait
else ifeq ($(LAB),ingress)
	@echo "No necesita túnel: https://bitacora.localhost:8443"
else ifeq ($(LAB),gitops)
	@echo "Argo CD: http://localhost:8081  Usuario: admin  Clave: make clave-argocd"; echo "Ctrl+C para cerrar."
	@$(KUBECTL) -n argocd port-forward service/argocd-server 8081:80 >/dev/null
else ifeq ($(LAB),api)
	@echo "API: http://localhost:8083/v1/funciones  Token: make clave-api"; echo "Ctrl+C para cerrar."
	@$(KUBECTL) -n entradas port-forward service/api 8083:80 >/dev/null
else
	$(KUBECTL) -n bitacora port-forward service/web 8088:80
endif

sql: ## Consulta la base del lab de StatefulSet, por ejemplo SQL="select * from pedidos"
	@$(KUBECTL) -n datos exec postgres-0 -c postgres -- psql -U postgres -d tienda -c "$(SQL)"

cola: ## Maneja el lab de colas, por ejemplo ORDEN="enviar pedido 5"
	@$(KUBECTL) -n colas exec deployment/consumidor -- /colas $(ORDEN)

api: ## Lanza muchas peticiones al lab de APIs, por ejemplo ORDEN="carga reservar 50 1"
	@$(KUBECTL) -n entradas exec deployment/cliente -- /entradas $(ORDEN)

clave-api: ## Muestra el token del lab de APIs
	@$(KUBECTL) -n entradas get secret entradas -o jsonpath='{.data.token}' | base64 -d; echo

# Las pruebas se compilan aquí y corren junto a un PostgreSQL temporal, compartiendo su red: así no se abre ningún puerto.
probar-api: ## Prueba la API de Go contra un PostgreSQL temporal, sin clúster
	@rm -rf .herramientas/api && mkdir -p .herramientas/api
	cd labs/api/app && go vet ./... && go test ./dominio ./web ./trazas ./taquilla && CGO_ENABLED=0 go test -c -o $(CURDIR)/.herramientas/api/ ./postgres
	@docker rm -f bitacora-prueba-pg >/dev/null 2>&1 || true
	@docker run -d --rm --name bitacora-prueba-pg --tmpfs /var/lib/postgresql -e POSTGRES_PASSWORD=prueba \
	  -v $(CURDIR)/.herramientas/api:/pruebas:ro postgres:18.7-alpine >/dev/null
	@trap 'docker rm -f bitacora-prueba-pg >/dev/null' EXIT; docker exec -e BASE_PRUEBA=postgres://postgres:prueba@127.0.0.1:5432/postgres bitacora-prueba-pg \
	  timeout 60 sh -c 'until pg_isready -q -h 127.0.0.1; do sleep 0.3; done; /pruebas/postgres.test -test.v'

probar-colas: ## Prueba el consumidor de Go, sin clúster
	cd labs/colas/app && go vet ./... && go test ./...

estado: ## Muestra los objetos de un lab, por ejemplo LAB=daemonset
	$(KUBECTL) -n $(NS) get deployments,replicasets,daemonsets,pods,endpointslices -o wide

# Todos los labs a la vez no caben en 4 GB. Los datos quedan en sus volúmenes, y al despertar vuelven las mismas réplicas.
LABS_NS = $(NS) $(if $(filter gitops,$(LAB)),argocd) $(if $(filter helm,$(LAB)),libreria-pruebas) $(if $(filter ingress,$(LAB)),cert-manager)
dormir: ## Apaga los pods de un lab sin borrar nada, para liberar memoria
	@./cluster/dormir.sh dormir $(LABS_NS)

despertar: ## Vuelve a encender un lab dormido
	@./cluster/dormir.sh despertar $(LABS_NS)

abajo: ## Borra el clúster completo
	k3d cluster delete bitacora

# Lo que ejecuta el workflow de CI. Son comandos normales, para poder repetirlos en tu máquina.
ACTIONLINT  := rhysd/actionlint:1.7.12@sha256:b1934ee5f1c509618f2508e6eb47ee0d3520686341fec936f3b79331f9315667
TERRAFORM   := hashicorp/terraform:1.17.3@sha256:6d6999dfef9c3b8c2e2b34bd13cd8c5f856b17565933d505c62add4893891a0f
KUBECONFORM := ghcr.io/yannh/kubeconform:v0.8.0@sha256:faffaf43f95aa6425306e1ab8d6fcad72acb9049158f38e574c085ea1ec0f64e
TRIVY       := aquasec/trivy:0.77.0@sha256:6c905f47039ccead7e05e9c452b9a880e02d5a410d7eb6b70fa71fd9f7f54a36

nombre-imagen:
	@echo $(IMAGEN)

construir:
	docker build -f web/Dockerfile -t $(IMAGEN) .

escanear-colas:
	@$(MAKE) --no-print-directory escanear IMAGEN=$(IMAGEN_COLAS)

escanear-api:
	@$(MAKE) --no-print-directory escanear IMAGEN=$(IMAGEN_API)

escanear: ## Busca vulnerabilidades graves con parche disponible en la imagen
	docker run --rm -v /var/run/docker.sock:/var/run/docker.sock -v bitacora-trivy:/root/.cache $(TRIVY) image \
	  --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1 --no-progress $(IMAGEN)

guardar-imagen:
	docker save $(IMAGEN) | gzip > imagen.tar.gz

revisar: revisar-workflows revisar-manifiestos revisar-chart probar-terraform probar-alertas ## Valida workflows, manifiestos, chart, Terraform y alertas, sin clúster

revisar-workflows:
	docker run --rm -v $(CURDIR):/repo:ro -w /repo $(ACTIONLINT) -color .github/workflows/ci.yml .github/workflows/pages.yml

# Los tipos de cert-manager no están en el esquema de Kubernetes, por eso se omiten.
revisar-manifiestos:
	docker run --rm -v $(CURDIR)/labs:/labs:ro $(KUBECONFORM) -strict -summary -ignore-missing-schemas \
	  -kubernetes-version 1.37.4 -ignore-filename-pattern 'anotaciones|kustomization|pruebas|/helm/(chart|ambientes)/|\.yml$$|\.json$$' /labs

# Trabaja sobre una copia sin conexión al estado, para no tocar tu .terraform ni necesitar un clúster.
probar-terraform: ## Revisa el formato y prueba el módulo de Terraform, sin clúster
	docker run --rm -v $(CURDIR)/labs/terraform/infra:/infra:ro --entrypoint sh $(TERRAFORM) -ec '\
	  mkdir /tmp/i && cd /infra && cp -r .terraform.lock.hcl *.tf *.tfvars modulos tests /tmp/i && cd /tmp/i && \
	  terraform fmt -recursive -check -diff && terraform init -backend=false -lockfile=readonly -input=false >/dev/null && \
	  terraform validate && terraform test'

# Una plantilla no se puede validar: se rellena con los valores de cada ambiente y se valida el resultado.
revisar-chart: $(HELM) ## Valida el chart de Helm con los valores de cada ambiente
	@for a in pruebas produccion; do \
	  $(HELM) lint --strict labs/helm/chart -f labs/helm/ambientes/$$a.yaml || exit 1; \
	  $(HELM) template libreria labs/helm/chart -n libreria-$$a -f labs/helm/ambientes/$$a.yaml > .herramientas/chart-$$a.yaml || exit 1; \
	  docker run --rm -i $(KUBECONFORM) -strict -summary -kubernetes-version 1.37.4 - < .herramientas/chart-$$a.yaml || exit 1; done
	@! $(HELM) template libreria labs/helm/chart --set replicaz=5 >/dev/null 2>&1 || { echo "El esquema dejó pasar un valor desconocido."; exit 1; }

probar-despliegue: ## Despliega en un clúster temporal y comprueba que responde
	./cluster/probar.sh probar

diagnosticar-despliegue:
	./cluster/probar.sh diagnosticar

borrar-prueba:
	./cluster/probar.sh borrar

ci-local: ## Ejecuta el workflow de CI en tu máquina con act, sin publicar nada
	./cluster/ci-local.sh $(TRABAJO)
