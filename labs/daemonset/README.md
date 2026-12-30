# DaemonSet

## Qué es y cuándo usarlo

Un DaemonSet pone un pod en cada nodo. No le dices cuántos quieres: si se une un nodo, crea un pod ahí; si el nodo se va, ese pod se va con él.

Sirve para lo que pertenece al nodo y no a una aplicación:

- agentes de métricas, como node-exporter en este lab
- recolectores de registros, como Fluent Bit
- red y almacenamiento del clúster, como el CNI de AWS o los drivers CSI

| | Deployment | DaemonSet |
|---|---|---|
| Cantidad de pods | La que pides en `replicas` | Uno por nodo que cumpla las condiciones |
| Pod borrado | Reaparece en cualquier nodo | Reaparece en el mismo nodo |
| Al actualizar (en estos labs) | Primero crea el nuevo | Primero borra el antiguo |
| Versiones guardadas | En ReplicaSets | En ControllerRevisions |

## Cómo ejecutarlo

Necesitas el clúster del lab de Deployment. Desde la raíz del repositorio:

```bash
make arriba                    # si aún no tienes el clúster
make desplegar LAB=daemonset
make estado LAB=daemonset
```

`make desplegar` muestra una advertencia de PodSecurity. Es intencional: el namespace permite estos permisos, pero avisa cada vez que se usan.

Para ver las métricas de un nodo:

```bash
kubectl -n monitoreo port-forward daemonset/node-exporter 9100:9100
curl -s localhost:9100/metrics | grep -E '^node_(load1|uname_info)'
```

**Una limitación de hacerlo en local:** los nodos de k3d son contenedores en la misma máquina. Cada pod informa el nombre de su nodo, pero la memoria total es idéntica en todos, porque todos ven la misma. En EKS o GKE cada nodo tendría sus propios valores.

## Cómo romperlo y diagnosticarlo

Las salidas son de este mismo lab, recortadas. Puedes fijar el namespace una vez:

```bash
kubectl config use-context k3d-bitacora
kubectl config set-context --current --namespace=monitoreo
```

### 1. Agregar un nodo

No es una falla, pero es lo que mejor explica un DaemonSet:

```bash
k3d node create extra --cluster bitacora --role agent --image rancher/k3s:v1.37.4-k3s1
kubectl get daemonset
```

```text
NAME            DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE
node-exporter   4         4         4       4            4
```

Nadie modificó el DaemonSet. DESIRED pasó de 3 a 4 solo.

### 2. Quitar la toleration

```bash
kubectl patch daemonset node-exporter --type=json \
  -p '[{"op":"remove","path":"/spec/template/spec/tolerations"}]'
kubectl get daemonset
```

Con los 3 nodos originales:

```text
NAME            DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE
node-exporter   2         2         2       2            2
```

Todo aparece sano, y aun así un nodo se quedó sin métricas.

**Diagnóstico:** compara DESIRED con `kubectl get nodes`. Si no coinciden, busca taints con `kubectl describe nodes | grep Taints`.

**Arreglo:** `make desplegar LAB=daemonset`.

### 3. Chocar con un puerto ocupado

Pasa al instalar dos veces un agente, por ejemplo con dos charts de Helm distintos que traen node-exporter:

```bash
kubectl create namespace copia
sed 's/namespace: monitoreo/namespace: copia/' labs/daemonset/manifests/daemonset.yaml | kubectl apply -f -
kubectl -n copia get pods
kubectl -n copia describe pod | grep FailedScheduling
```

```text
NAME                  READY   STATUS    AGE
node-exporter-7shlj   0/1     Pending   3s
node-exporter-klc7z   0/1     Pending   3s
node-exporter-src2l   0/1     Pending   3s

0/3 nodes are available: 1 node(s) didn't have free ports for the requested pod ports,
2 node(s) didn't satisfy plugin(s) [NodeAffinity].
```

**Diagnóstico:** cada pod está atado a un solo nodo, así que los otros 2 siempre aparecen descartados por NodeAffinity. La causa real es la otra: el puerto.

Si el manifiesto no declara el puerto, el planificador no detecta el choque. El pod se asigna, falla al arrancar y queda en `CrashLoopBackOff` con `listen tcp :9100: bind: address already in use`.

**Arreglo:** `kubectl delete namespace copia`.

### 4. Cero pods y ningún error a la vista

```bash
kubectl create namespace estricto
kubectl label namespace estricto pod-security.kubernetes.io/enforce=restricted
sed 's/namespace: monitoreo/namespace: estricto/' labs/daemonset/manifests/daemonset.yaml | kubectl apply -f -
kubectl -n estricto get daemonset,pods
```

```text
NAME            DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE
node-exporter   3         0         0       0            0
```

`kubectl apply` funcionó, y no hay pods que describir ni registros que leer.

**Diagnóstico:** si CURRENT es 0, el problema ocurrió antes de que existiera el pod. Mira los eventos del controlador:

```bash
kubectl -n estricto describe daemonset node-exporter
```

```text
Warning  FailedCreate  daemonset-controller  Error creating: pods "node-exporter-h67kf" is forbidden:
violates PodSecurity "restricted:latest": host namespaces (hostNetwork=true, hostPID=true) ...
```

**Arreglo:** `kubectl delete namespace estricto`.

### 5. Publicar una imagen que no existe

```bash
kubectl set image daemonset/node-exporter node-exporter=prom/node-exporter:v0.0.0
kubectl get daemonset,pods
```

```text
NAME                  READY   STATUS
node-exporter-2b9tj   1/1     Running
node-exporter-h5mdb   0/1     ErrImagePull
node-exporter-rfvfx   1/1     Running
```

Compáralo con el Deployment, que conservó sus 3 pods sanos. Aquí el pod antiguo se borró primero, así que **un nodo queda sin métricas**. `maxUnavailable: 1` limita el daño a ese nodo.

**Arreglo:** `kubectl rollout undo daemonset/node-exporter`, y corregir también el archivo.

### 6. Un nodo que desaparece

Si agregaste el nodo del punto 1, bórralo y publica un cambio enseguida:

```bash
k3d node delete k3d-extra-0
kubectl delete node k3d-extra-0
kubectl rollout restart daemonset/node-exporter
kubectl get pods -o wide
```

Al probarlo, la actualización se quedó detenida cerca de un minuto con los otros 3 nodos sanos:

```text
NAME                  READY   STATUS        AGE   NODE
node-exporter-dlfzb   1/1     Terminating   45s   k3d-extra-0
node-exporter-n9hfz   1/1     Running       43s   k3d-bitacora-agent-0
node-exporter-w48kk   1/1     Running       42s   k3d-bitacora-server-0
node-exporter-xqqbc   1/1     Running       44s   k3d-bitacora-agent-1
```

El pod quedó en `Terminating` porque ya no existe el nodo que debía confirmar su cierre. Cuando Kubernetes lo limpió, los 3 nodos restantes se actualizaron en segundos. No siempre se reproduce, porque depende del momento en que desaparece el nodo.

Tenlo presente con instancias Spot: un pod en `Terminating` por mucho rato suele apuntar al nodo, no a la aplicación.

## Preguntas de entrevista

Responde en voz alta antes de abrir cada una.

<details>
<summary>¿Cuándo usarías un DaemonSet y no un Deployment?</summary>

Cuando el trabajo pertenece al nodo: medirlo, leer sus registros o darle red o almacenamiento. Si lo que importa es cuánta carga atiende la aplicación, es un Deployment. Una pista: si al duplicar los nodos necesitas el doble de copias aunque el tráfico no cambie, es un DaemonSet.

</details>

<details>
<summary>¿Qué diferencia hay entre un taint, una toleration y un nodeSelector?</summary>

El taint está en el nodo y rechaza pods. La toleration está en el pod y le permite entrar, pero no lo obliga a ir. El nodeSelector está en el pod y limita a qué nodos puede ir. Para reservar nodos a una carga se necesitan los dos: el taint para que no entren otros y el selector para que ella no vaya a otro lado.

</details>

<details>
<summary>¿Qué diferencia hay entre NoSchedule y NoExecute?</summary>

NoSchedule impide que entren pods nuevos, pero los que ya estaban siguen ahí. NoExecute además expulsa a los que no lo toleran. Existe también PreferNoSchedule, que es solo una preferencia.

</details>

<details>
<summary>Tienes 10 nodos y el DaemonSet muestra 8. ¿Qué revisas?</summary>

Primero, qué número es 8. Si DESIRED es 8, dos nodos no cumplen las condiciones: reviso taints, nodeSelector y afinidad. Si DESIRED es 10 y CURRENT es 8, los pods no se pueden crear: reviso los eventos del DaemonSet, que suelen apuntar a permisos o cuotas. Si READY es 8, los pods existen pero fallan: reviso `describe` y `logs` de esos dos.

</details>

<details>
<summary>¿Qué riesgos de seguridad tiene este DaemonSet y cómo los reduces?</summary>

Usa la red y los procesos del nodo y lee su disco, así que comprometerlo expone más que un pod común. Se reduce con un usuario sin privilegios, montaje de solo lectura, ninguna capacidad, ningún token de la API y un namespace separado. Las métricas además quedan en el puerto 9100 de cada nodo sin autenticación, así que hay que cerrarlo a internet con el security group o firewall.

</details>

<details>
<summary>¿Cómo afecta un DaemonSet al costo del clúster?</summary>

Es un costo fijo por nodo. Si los agentes piden 500 MB por nodo, 20 nodos chicos gastan 10 GB y 5 nodos grandes gastan 2,5 GB. Por eso, al elegir tamaños de instancia, hay que descontar primero lo que ocupan los DaemonSets. En EKS con Fargate no se pueden usar.

</details>

## Ejercicio opcional

Un equipo marcó un nodo para mantenimiento:

```bash
kubectl taint node k3d-bitacora-agent-1 mantenimiento=true:NoExecute
```

node-exporter sale de ese nodo, y los pods de la web también. Es correcto para la web, pero durante un mantenimiento es cuando más quieres métricas.

**Tu tarea:** modifica `daemonset.yaml` para que node-exporter siga en ese nodo, tolerando **solo ese taint** y no todos los NoExecute.

Está bien resuelto si, después de `make desplegar LAB=daemonset`, DESIRED vuelve a 3 y la web sigue fuera de ese nodo. Al terminar, quita el taint:

```bash
kubectl taint node k3d-bitacora-agent-1 mantenimiento-
```

<details>
<summary>Pista</summary>

`tolerations` es una lista: agrega un elemento sin borrar el que ya existe. Necesitas `key`, `operator`, `value` y `effect`.

</details>
