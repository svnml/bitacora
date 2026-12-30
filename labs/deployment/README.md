# Deployment

## Qué es y cuándo usarlo

Un Deployment mantiene corriendo varias copias iguales de una aplicación. Tú declaras el resultado que quieres y un controlador trabaja sin parar para que la realidad coincida.

Lo hace en tres niveles:

1. El **Deployment** decide qué versión debe correr y cómo pasar de una a otra.
2. Un **ReplicaSet** por versión mantiene la cantidad de pods.
3. Los **pods** ejecutan los contenedores.

El **Service** no forma parte de esa cadena. Solo busca pods listos por su etiqueta y les reparte el tráfico.

| Si necesitas | Usa |
|---|---|
| Copias intercambiables, como una API o una web | Deployment |
| Identidad y disco propios, como una base de datos | StatefulSet |
| Un pod en cada nodo, como un agente de métricas | DaemonSet |
| Una tarea que termina | Job o CronJob |

## Cómo ejecutarlo

Necesitas Docker, `k3d`, `kubectl` y `make`. Desde la raíz del repositorio:

```bash
make arriba   # crea el clúster, construye la imagen y despliega
make estado   # muestra los objetos creados
make abrir    # publica la web en http://localhost:8088
make pausa    # detiene el clúster y libera memoria
make abajo    # borra el clúster
```

Lo que se despliega es esta misma página.

Para publicar un cambio, sube la etiqueta de `image` en `deployment.yaml` y ejecuta `make arriba`, que construye la imagen con esa misma etiqueta. Si reutilizas la etiqueta, el manifiesto no cambia y Kubernetes no despliega nada.

## Cómo romperlo y diagnosticarlo

Las salidas son de este mismo lab, recortadas. Todos los comandos usan el namespace `bitacora`; puedes fijarlo una vez:

```bash
kubectl config use-context k3d-bitacora
kubectl config set-context --current --namespace=bitacora
```

### 1. Borrar un pod

```bash
kubectl delete pod --wait=false $(kubectl get pod -o name | head -1)
kubectl get pods
```

```text
NAME                   READY   STATUS        AGE
web-68bb49878b-5xrws   1/1     Terminating   5s
web-68bb49878b-bblnq   0/1     Running       2s
web-68bb49878b-rwqjh   1/1     Running       5s
web-68bb49878b-zcxx8   1/1     Running       5s
```

El reemplazo se crea de inmediato, sin esperar a que el anterior termine. `Running` con `0/1` significa que el proceso corre, pero aún no pasa la readinessProbe.

### 2. Publicar una imagen que no existe

```bash
kubectl set image deployment/web web=bitacora-web:9.9.9
kubectl rollout status deployment/web
```

```text
error: deployment "web" exceeded its progress deadline
```

El comando termina con error, y así es como un pipeline se entera. Mientras tanto, la web sigue atendiendo:

```text
NAME                       READY   STATUS             AGE
web-68bb49878b-vkkzg       1/1     Running            64s
web-68bb49878b-vnmmq       1/1     Running            64s
web-68bb49878b-wxgf5       1/1     Running            64s
web-c4d6c86cd-kwxvx        0/1     ImagePullBackOff   61s
```

**Diagnóstico:** `kubectl describe pod` muestra el motivo en los eventos, al final.

**Arreglo:** `kubectl rollout undo deployment/web`. Verás una advertencia: el clúster vuelve atrás, pero tu archivo no se entera. Si el manifiesto trae la imagen mala, el próximo `kubectl apply` la publica de nuevo. Corrige también el archivo.

### 3. Escribir mal el selector del Service

```bash
kubectl patch service web -p '{"spec":{"selector":{"app.kubernetes.io/name":"wbe"}}}'
kubectl get pods
kubectl get endpointslices
```

```text
NAME                   READY   STATUS    AGE
web-68bb49878b-4pwjb   1/1     Running   5s
web-68bb49878b-8nljk   1/1     Running   5s
web-68bb49878b-jqw22   1/1     Running   5s

NAME        ADDRESSTYPE   PORTS     ENDPOINTS   AGE
web-qv8b5   IPv4          <unset>   <unset>     5s
```

Todos los pods están sanos y nadie recibe tráfico. En este clúster, el cliente ve `download timed out`.

**Diagnóstico:** cuando un Service no responde y los pods están bien, mira los endpoints. Si están vacíos, compara el selector con `kubectl get pods --show-labels`.

**Arreglo:** `make desplegar`.

### 4. Quitar el volumen de /tmp

```bash
kubectl patch deployment web --type=json \
  -p '[{"op":"remove","path":"/spec/template/spec/containers/0/volumeMounts"}]'
kubectl get pods
```

El pod nuevo queda en `CrashLoopBackOff`. Copia su nombre y lee los registros:

```bash
kubectl logs NOMBRE-DEL-POD
```

```text
nginx: [emerg] mkdir() "/tmp/proxy_temp" failed (30: Read-only file system)
```

**Diagnóstico:** `CrashLoopBackOff` no es la causa. Solo dice que el proceso muere una y otra vez. La causa está en `kubectl logs`; si el contenedor ya se reinició, agrega `--previous`.

**Arreglo:** `make desplegar`.

### 5. Quitar preStop y medir

Un cliente dentro del clúster pidió `/healthz` sin pausa durante 20 segundos, mientras se hacían tres `kubectl rollout restart` seguidos:

| | Respuestas correctas | Fallidas |
|---|---|---|
| Con `preStop` | 9.281 | 0 |
| Sin `preStop` | 4.127 | 93 |

Es una sola medición en un clúster local, así que importa la diferencia y no la cifra exacta. Sin la espera, el proceso se apaga mientras algunos nodos todavía le envían tráfico. Los totales bajan porque cada petición fallida puede esperar hasta 2 segundos.

## Preguntas de entrevista

Responde en voz alta antes de abrir cada una.

<details>
<summary>¿Qué diferencia hay entre readiness, liveness y startup?</summary>

Readiness decide si el pod recibe tráfico, liveness decide si hay que reiniciar el contenedor y startup suspende a las otras dos mientras la app arranca. El error típico es que liveness consulte la base de datos: si esta cae, Kubernetes reinicia todos los pods y empeora el incidente.

</details>

<details>
<summary>¿Qué pasa, paso a paso, al cambiar la imagen?</summary>

Cambia `template`, así que el Deployment crea un ReplicaSet nuevo. Con maxSurge 1 y maxUnavailable 0, levanta un pod nuevo, espera a que esté listo y recién entonces retira uno antiguo. Repite hasta completar. El ReplicaSet anterior queda en cero, disponible para volver atrás.

</details>

<details>
<summary>Un despliegue quedó a medias. ¿Hay caída de servicio?</summary>

Con maxUnavailable 0, no: los pods antiguos siguen atendiendo. Kubernetes no vuelve atrás solo; marca el despliegue como fallido al vencer progressDeadlineSeconds. El pipeline tiene que detectarlo con `rollout status`.

</details>

<details>
<summary>¿Por qué hay límite de memoria y no de CPU?</summary>

La memoria no se puede quitar a un proceso, así que excederse termina en OOMKilled y protege al resto del nodo. La CPU sí se reparte: un límite frena el proceso aunque sobre capacidad. El request de CPU ya garantiza una parte justa. En clústeres compartidos por varios equipos se suele poner límite igual, para tener un consumo predecible.

</details>

<details>
<summary>¿Cómo logras un despliegue sin cortes?</summary>

Con una readinessProbe honesta, maxUnavailable 0, una espera en preStop para que el pod salga del Service antes de apagarse, y un proceso que cierre bien al recibir SIGTERM. También hace falta que las dos versiones puedan convivir, sobre todo frente a la base de datos.

</details>

<details>
<summary>¿Qué cambiarías para llevar esto a producción en EKS o GKE?</summary>

Imagen en un registro y fijada por digest, un PodDisruptionBudget, nodos en varias zonas con reparto por `topology.kubernetes.io/zone`, autoescalado, NetworkPolicy, y requests ajustados con métricas reales en vez de estimados.

</details>

## Ejercicio opcional

Al vaciar un nodo, por ejemplo cuando AWS reclama una instancia Spot, Kubernetes puede expulsar varios pods a la vez. `maxUnavailable` no protege de eso, porque solo aplica a los despliegues.

**Tu tarea:** crea `labs/deployment/manifests/pdb.yaml` para que nunca queden menos de 2 pods disponibles durante un vaciado.

Compruébalo con un nodo que tenga dos pods; míralo con `kubectl get pods -o wide`:

```bash
kubectl drain k3d-bitacora-agent-1 --ignore-daemonsets --delete-emptydir-data \
  --pod-selector=app.kubernetes.io/name=web
kubectl uncordon k3d-bitacora-agent-1
```

Está bien resuelto si uno de los pods tarda más en salir y aparece este mensaje:

```text
Cannot evict pod as it would violate the pod's disruption budget.
```

<details>
<summary>Pista</summary>

El objeto se llama PodDisruptionBudget, está en `policy/v1` y elige pods con un selector, igual que el Service.

</details>
