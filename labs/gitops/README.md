# GitOps

## Qué es y cuándo usarlo

Hasta ahora desplegabas con `kubectl apply` desde tu máquina. En GitOps, **Git dice cómo debe estar el clúster**, y un programa que vive dentro se encarga de que así sea. Aquí ese programa es Argo CD.

| | Empujar (CI con kubectl) | Tirar (GitOps) |
|---|---|---|
| Quién aplica | El pipeline, desde afuera | Argo CD, desde adentro |
| Credenciales del clúster | Las tiene el pipeline | No salen del clúster |
| Un cambio a mano | Nadie se entera | Se detecta y se deshace |
| Volver atrás | Ejecutar de nuevo un pipeline viejo | `git revert` |

Argo CD responde dos preguntas distintas, y conviene no mezclarlas:

| Estado | Pregunta | Valores |
|---|---|---|
| Sync | ¿El clúster es igual a Git? | Synced, OutOfSync, Unknown |
| Health | ¿Lo que corre está sano? | Healthy, Progressing, Degraded |

Se puede estar Synced y Degraded: aplicó al pie de la letra algo que no funciona.

Como todo es local, este lab trae su propio servidor Git dentro del clúster, en lugar de GitHub.

**Cuándo no usarlo:** con un solo servicio y una sola persona, un `kubectl apply` desde el pipeline es más simple. GitOps rinde con varios servicios, ambientes o equipos.

## Cómo ejecutarlo

```bash
make arriba                 # si el clúster no existe
make desplegar LAB=gitops
```

Instala Argo CD, crea el repositorio y deja tu copia en la carpeta `tienda/`. Ocupa unos 300 MB de memoria.

Mira el estado, y la página que se desplegó sola:

```bash
kubectl -n argocd get application tienda
kubectl -n tienda exec deploy/tienda -- wget -qO- http://tienda
```

```text
NAME     SYNC STATUS   HEALTH STATUS
tienda   Synced        Healthy

Tienda, versión 1
```

Publica la versión 2 solo con Git:

```bash
cd tienda
sed -i 's/value: "1"/value: "2"/' deployment.yaml
git commit -am "Publica la versión 2"
git push
```

En unos 20 segundos la página dice "versión 2". Nadie ejecutó `kubectl apply`.

Para ver la interfaz web:

```bash
make clave-argocd            # la clave del usuario admin
make abrir LAB=gitops        # http://localhost:8081
```

Para quitarlo, borra primero la aplicación y después Argo CD:

```bash
kubectl -n argocd delete application tienda
kubectl delete namespace tienda gitops
kubectl delete -k labs/gitops/argocd
```

## Cómo romperlo y diagnosticarlo

El orden que sirve casi siempre:

```bash
kubectl -n argocd get application tienda
kubectl -n argocd describe application tienda    # mira Conditions y Operation State
```

| Ves | Mira |
|---|---|
| Unknown | Conditions: no pudo leer o entender Git |
| OutOfSync que no se va | Operation State: Kubernetes o el proyecto rechazó algo |
| Synced y Degraded | Los pods, como en cualquier despliegue |

Los comandos `git` van dentro de `tienda/`. Todas se arreglan igual:

```bash
git revert --no-edit HEAD && git push
```

Para no esperar los 20 segundos, pide que mire Git ahora:

```bash
kubectl -n argocd annotate application tienda argocd.argoproj.io/refresh=normal --overwrite
```

### 1. Alguien cambia el clúster a mano

```bash
kubectl -n tienda scale deployment/tienda --replicas=5
kubectl -n tienda get deployment tienda -w
```

```text
0s   tienda   2/5
2s   tienda   5/2
5s   tienda   2/2
```

En 5 segundos volvió a 2. Argo CD vigila el clúster todo el tiempo; lo que mira cada 20 segundos es Git.

**Arreglo:** si querías 5, cámbialo en Git. En una emergencia real, apaga antes `selfHeal`, y al terminar lleva el cambio a Git.

### 2. Una imagen que no existe

```bash
sed -i 's/busybox:1.38.0/busybox:1.99.0/' deployment.yaml
git commit -am "Actualiza busybox" && git push
```

```text
Synced   Progressing
Synced   Degraded        # medio minuto después

tienda-59c688888b-fd6hq   0/1   ImagePullBackOff
tienda-6c7bbd7cd5-67nfh   1/1   Running
tienda-6c7bbd7cd5-zr782   1/1   Running
```

Dice Synced porque el clúster es igual a Git: el error está en Git. La página sigue funcionando gracias al rolling update, que no quita los pods antiguos hasta tener nuevos sanos.

**Arreglo:** `git revert`. El botón Rollback de la interfaz no sirve aquí: con la sincronización automática está bloqueado, porque Git volvería a ganar.

### 3. Un valor que Kubernetes rechaza

```bash
sed -i 's/replicas: 2/replicas: dos/' deployment.yaml
git commit -am "Dos réplicas" && git push
```

```text
OutOfSync   Healthy

one or more synchronization tasks completed unsuccessfully, reason:
"" is invalid: patch: Invalid value: "": unrecognized type: int32. Retrying attempt #1
```

El YAML está bien escrito, pero `replicas` debe ser un número. Lo que corría sigue intacto.

Si lo que está mal es el propio YAML, por ejemplo `spec` sin los dos puntos, el estado es otro:

```text
Unknown   Healthy

ComparisonError: Failed to unmarshal "service.yaml":
yaml: line 8: could not find expected ':'
```

**Arreglo:** `git revert`, y revisar los manifiestos en el pull request, como hace `make revisar-manifiestos`.

**La trampa:** en la primera versión de este lab, el revert no hacía nada durante más de 4 minutos. Argo CD seguía reintentando el commit malo. Con `retry.refresh` se recupera en unos 10 segundos.

### 4. Se borra un archivo de Git

```bash
git rm service.yaml
git commit -m "Quita service.yaml" && git push
kubectl -n tienda get service
```

```text
No resources found in tienda namespace.
```

Con `prune`, borrar un archivo borra el objeto. Es lo que se espera, y también una forma rápida de dejar una aplicación sin red. Un objeto importante se puede proteger con la anotación `argocd.argoproj.io/sync-options: Prune=false`.

**Arreglo:** `git revert`. El Service vuelve, aunque con otra IP.

### 5. Algo que el proyecto no permite

```bash
cat > secret.yaml <<'EOF'
apiVersion: v1
kind: Secret
metadata:
  name: clave
stringData:
  clave: secreta
EOF
git add secret.yaml && git commit -m "Agrega la clave" && git push
```

```text
OutOfSync   Healthy

resource :Secret is not permitted in project tienda. Retrying attempt #1
```

El AppProject lo detuvo antes de llegar a Kubernetes.

**Arreglo:** `git revert`. Pero la clave quedó en la historia de Git: si fuera real, habría que cambiarla. Los secretos se manejan con External Secrets o Sealed Secrets.

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Qué es GitOps, en una frase?</summary>

El estado deseado vive en Git, y un agente dentro del clúster lo compara sin parar con la realidad y la corrige. Usar Git y un pipeline con kubectl no basta: falta la parte que vigila y corrige.

</details>

<details>
<summary>¿Dónde termina el CI y dónde empieza Argo CD?</summary>

El CI prueba, construye la imagen, la sube y cambia la etiqueta en el repositorio de manifiestos. Ahí termina, sin tocar el clúster. Argo CD ve ese commit y lo aplica. Así, si alguien compromete el pipeline, no obtiene credenciales del clúster.

</details>

<details>
<summary>¿Los manifiestos van en el mismo repositorio que el código?</summary>

Prefiero separarlos cuando hay varios ambientes o equipos. Un cambio de réplicas no debería reconstruir la imagen, la historia de despliegues queda limpia y los permisos pueden ser distintos. En un proyecto chico, una carpeta en el mismo repositorio es suficiente.

</details>

<details>
<summary>¿Cómo manejas los secretos si todo está en Git?</summary>

En Git dejo la referencia, no el valor. Con External Secrets, un objeto dice qué clave traer de AWS Secrets Manager. Otra opción es Sealed Secrets, que guarda en Git una versión cifrada que solo el clúster puede abrir. Lo que se haya subido en claro se da por perdido y se rota.

</details>

<details>
<summary>La aplicación está Synced, pero los usuarios ven errores. ¿Qué haces?</summary>

Synced solo dice que el clúster es igual a Git. Miro la salud, los pods y sus logs como en cualquier incidente. Si coincide con un commit reciente, lo revierto primero y busco la causa después.

</details>

<details>
<summary>Una aplicación pasa de OutOfSync a Synced sin parar. ¿Por qué?</summary>

Dos dueños escriben el mismo campo. Suele ser un HPA con `replicas`, o un controlador que agrega valores por su cuenta. Busco el campo en el diff y dejo un solo dueño: lo quito de Git o lo agrego a `ignoreDifferences`.

</details>

<details>
<summary>¿Cómo manejas varios ambientes?</summary>

Una base común y una capa por ambiente con Kustomize, o un chart de Helm con valores distintos, y una Application por cada uno. Promover es un pull request que copia la versión de staging a producción. Evito una rama por ambiente, porque con el tiempo se separan y cuesta volver a unirlas.

</details>

## Ejercicio opcional

**Situación:** la tienda necesita autoescalado. Agrega este archivo al repositorio y súbelo:

```yaml
# tienda/hpa.yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: tienda
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: tienda
  minReplicas: 3
  maxReplicas: 5
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 60
```

Mira las réplicas durante un minuto con `kubectl -n tienda get deployment tienda -w`.

**Tu tarea:** explica lo que ves y haz que se quede en 3, sin bajar nunca de 2 pods en el camino.

Está bien resuelta si las réplicas no cambian durante un minuto, y publicar otra versión tampoco las mueve.

<details>
<summary>Ver solución</summary>

El HPA sube a 3 y Argo CD vuelve a 2, una y otra vez:

```text
3s    replicas=3
6s    replicas=2
19s   replicas=3
23s   replicas=2
```

En `labs/gitops/manifests/aplicacion.yaml`, dile a Argo CD que ese campo no es suyo:

```yaml
spec:
  ignoreDifferences:
    - group: apps
      kind: Deployment
      name: tienda
      jsonPointers: [/spec/replicas]
  syncPolicy:
    syncOptions:
      - CreateNamespace=true
      - RespectIgnoreDifferences=true
```

```bash
kubectl apply -f labs/gitops/manifests/aplicacion.yaml
```

Sin `RespectIgnoreDifferences`, Argo CD deja de avisar la diferencia, pero cada commit nuevo vuelve a escribir el 2.

La otra salida es borrar `replicas` de Git. Es la mejor para un Deployment nuevo, pero en uno que ya corre tiene un costo: al quitar el campo, Kubernetes usa su valor por defecto, que es 1. Al probarlo quedó un solo pod por unos segundos, hasta que el HPA lo subió. Por eso el enunciado pide no bajar de 2.

</details>
