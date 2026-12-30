# Autoescalado

## Qué es y cuándo usarlo

Un HorizontalPodAutoscaler (HPA) cambia la cantidad de pods según la carga. Cada 15 segundos compara el uso real con el objetivo:

```text
réplicas nuevas = réplicas actuales x uso / objetivo     (redondeado hacia arriba)
```

Con 2 pods al 107 % y un objetivo de 60 %, son 3,6: sube a 4.

El uso es un porcentaje de los **requests**, así que todo parte por entender dos números:

| | Para qué sirve | Si se pasa |
|---|---|---|
| `requests` | Reservar espacio al elegir nodo, y base del HPA | Nada, si el nodo tiene de sobra |
| `limits` de CPU | Tope de uso | Lo frena |
| `limits` de memoria | Tope de uso | Lo mata: OOMKilled |

Hay tres autoescaladores, y no hacen lo mismo:

| Si falta | Usa |
|---|---|
| Más pods | HPA |
| Pods de otro tamaño | VPA |
| Más nodos | Cluster Autoscaler o Karpenter |

**Cuándo no usar CPU:** si el programa pasa el tiempo esperando, como un consumidor de colas, su CPU no refleja el atraso. Ahí se escala por el largo de la cola, con KEDA.

Este lab suma dos protecciones: un PodDisruptionBudget, que cuida el servicio durante un mantenimiento, y una cuota para que nadie se quede con el clúster.

## Cómo ejecutarlo

```bash
make arriba                       # si el clúster no existe
make desplegar LAB=autoescalado
```

Deja esto abierto en otra terminal:

```bash
kubectl -n escala get hpa -w
```

Enciende dos clientes que piden cálculos sin parar:

```bash
kubectl -n escala scale deployment/carga --replicas=2
```

```text
TARGETS          MINPODS   MAXPODS   REPLICAS
cpu: 1%/60%      2         6         2
cpu: 107%/60%    2         6         4
cpu: 81%/60%     2         6         6
cpu: 62%/60%     2         6         6
```

Tarda cerca de un minuto, porque la CPU se mide cada cierto tiempo. Se queda en 6 con 62 % porque una diferencia menor al 10 % no cuenta.

Apágalos cuando termines:

```bash
kubectl -n escala scale deployment/carga --replicas=0
```

Bajar toma más que subir. El HPA espera a que durante un minuto nunca haya hecho falta más, y las medidas llegan con retraso.

**Si recién lo desplegaste**, el HPA muestra `<unknown>` durante unos 30 segundos. Es normal: todavía no hay medidas.

## Cómo romperlo y diagnosticarlo

El orden que sirve casi siempre:

```bash
kubectl -n escala get hpa
kubectl -n escala describe hpa calculadora    # mira Conditions y Events
kubectl -n escala top pods
```

| Ves | Suele ser |
|---|---|
| `<unknown>` que no se va | Faltan requests, o metrics-server no responde |
| `ScalingLimited: TooManyReplicas` | Llegó al máximo |
| Pide más réplicas y no aparecen | Cuota, o no caben en los nodos |

### 1. El HPA no conoce el uso

Quita los requests de CPU:

```bash
kubectl -n escala patch deployment calculadora --type=json -p '[
  {"op":"remove","path":"/spec/template/spec/containers/0/resources/requests/cpu"},
  {"op":"remove","path":"/spec/template/spec/containers/0/resources/limits/cpu"}]'
kubectl -n escala get hpa
kubectl -n escala describe hpa calculadora
```

```text
cpu: <unknown>/60%   2         6         2

ScalingActive  False  FailedGetResourceMetric  failed to get cpu utilization:
  missing request for cpu in container calculadora of Pod calculadora-687fc577cd-w5dmt
```

Durante el primer minuto puede decir otra cosa, porque los pods nuevos aún no tienen medidas. `kubectl top pods` sí muestra el uso: el dato existe, lo que falta es contra qué compararlo.

Hubo que quitar también el límite: si solo hay límite, Kubernetes lo copia como request.

**Arreglo:** `make desplegar LAB=autoescalado`.

### 2. Demasiada memoria

Haz que un proceso pida memoria sin fin dentro del contenedor:

```bash
kubectl -n escala exec deploy/calculadora -- tail /dev/zero
kubectl -n escala get pods -l app.kubernetes.io/name=calculadora
kubectl -n escala get pods -l app.kubernetes.io/name=calculadora \
  -o custom-columns='POD:.metadata.name,MOTIVO:.status.containerStatuses[0].lastState.terminated.reason'
```

```text
command terminated with exit code 137

calculadora-7d45d568c6-4z667   1/1     Running   1 (3s ago)

OOMKilled
```

137 es 128 + 9: el sistema mató el proceso con la señal 9. El contenedor se reinicia en el mismo pod, así que lo único que notas es que sube RESTARTS.

**Arreglo:** averigua si es una fuga o si el límite es bajo. Subirlo sin mirar solo aplaza una fuga.

### 3. No cabe en ningún nodo

```bash
kubectl -n escala set resources deployment/calculadora --requests=cpu=20 --limits=cpu=20
kubectl -n escala get pods
kubectl -n escala get events --field-selector reason=FailedScheduling
```

```text
calculadora-79df668b64-hpdjt   0/1   Pending
calculadora-7d45d568c6-d4jjn   1/1   Running

0/3 nodes are available: 1 node(s) had untolerated taint(s), 2 Insufficient cpu.
```

Cuenta lo reservado, no lo usado: un nodo casi sin trabajo puede estar lleno para el scheduler. Mira cuánto queda con `kubectl describe node` y la sección "Allocated resources". Los pods antiguos siguen atendiendo mientras tanto.

**Arreglo:** `make desplegar LAB=autoescalado`. En la nube, Karpenter o el Cluster Autoscaler agregarían un nodo si existe uno de ese tamaño.

### 4. La cuota no deja crear más

```bash
kubectl -n escala scale deployment/carga --replicas=12
kubectl -n escala get deployment carga
kubectl -n escala describe quota escala
kubectl -n escala get events --field-selector reason=FailedCreate
```

```text
Resource       Used   Hard
limits.memory  304Mi  512Mi
pods           12     12

Error creating: pods "carga-85b4559559-lpgtz" is forbidden: exceeded quota: escala,
requested: pods=1, used: pods=12, limited: pods=12
```

Los pods rechazados no quedan en Pending: no existen. Por eso `get pods` no muestra nada raro. Aquí la carga dejó sin espacio a la calculadora, que ya no podría escalar.

**Arreglo:** `kubectl -n escala scale deployment/carga --replicas=0`.

### 5. Un nodo que no se deja vaciar

Exige que siempre haya 2 pods disponibles, cuando hay justo 2:

```bash
kubectl -n escala patch pdb calculadora --type=json -p '[
  {"op":"remove","path":"/spec/maxUnavailable"},
  {"op":"add","path":"/spec/minAvailable","value":2}]'
kubectl -n escala get pdb
NODO=$(kubectl -n escala get pods -l app.kubernetes.io/name=calculadora -o jsonpath='{.items[0].spec.nodeName}')
kubectl drain $NODO --ignore-daemonsets --timeout=20s \
  --pod-selector=app.kubernetes.io/name=calculadora
```

```text
calculadora   MIN AVAILABLE 2   ALLOWED DISRUPTIONS 0

evicting pod escala/calculadora-7568cc59fb-tvkmh
error when evicting pods/"calculadora-7568cc59fb-tvkmh" (will retry after 5s):
  Cannot evict pod as it would violate the pod's disruption budget.
```

`--pod-selector` limita el vaciado a este lab. Sin él, saldrían del nodo también los pods de los otros.

Este PDB no protege: impide cualquier mantenimiento. Es una causa común de actualizaciones de EKS o GKE que se quedan detenidas.

**Arreglo:** vuelve a abrir el nodo y recupera el PDB, que permite que falte uno:

```bash
kubectl uncordon $NODO
kubectl -n escala delete pdb calculadora
make desplegar LAB=autoescalado
```

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Qué diferencia hay entre requests y limits?</summary>

Requests es lo que se reserva: el scheduler lo usa para elegir nodo. Limits es el tope. Pasarse de CPU frena el proceso; pasarse de memoria lo mata. Los requests deberían parecerse al uso normal, medido y no adivinado.

</details>

<details>
<summary>¿Qué son las clases QoS?</summary>

El orden en que Kubernetes desaloja pods cuando a un nodo le falta memoria. Guaranteed tiene requests iguales a limits y sale al final. Burstable tiene requests menores. BestEffort no declara nada y es de los primeros en salir. Dentro de eso importa también cuánto se pasa cada uno de lo que pidió.

</details>

<details>
<summary>El HPA muestra unknown. ¿Qué revisas?</summary>

Que los contenedores declaren requests, incluidos los sidecars. Que `kubectl top pods` funcione, porque el dato viene de metrics-server. Que el HPA apunte al Deployment correcto. Y, si el pod recién partió, espero medio minuto.

</details>

<details>
<summary>¿Conviene poner límite de CPU?</summary>

Depende. Sin límite, un pod aprovecha la CPU libre, y los requests igual protegen a los demás cuando escasea. Con límite, puede frenarse aunque el nodo esté desocupado, lo que se nota en la latencia. Lo pongo cuando necesito un comportamiento parejo o hay varios clientes en el clúster. El de memoria lo pongo siempre.

</details>

<details>
<summary>La carga sube y el HPA llega tarde. ¿Qué haces?</summary>

Sumo los retrasos: medir, decidir, crear el pod, quizás crear el nodo, y arrancar. Puedo subir el mínimo antes de un pico conocido, bajar el objetivo para tener más holgura, acelerar el arranque o escalar por una señal más temprana, como peticiones por segundo.

</details>

<details>
<summary>¿De qué protege un PodDisruptionBudget y de qué no?</summary>

De interrupciones voluntarias, como vaciar un nodo o actualizar el clúster. No de un nodo que se cae, ni limita un rollout, que usa sus propios valores. Si exige tantos pods como existen, bloquea el mantenimiento.

</details>

<details>
<summary>¿Se pueden usar HPA y VPA juntos?</summary>

No sobre la misma métrica. Si ambos miran la CPU, uno cambia los requests mientras el otro calcula porcentajes sobre ellos, y se persiguen. Sí se puede con el HPA mirando otra métrica, o con el VPA solo recomendando.

</details>

## Ejercicio opcional

**Situación:** cada día hábil a las 9:00 llega un pico, y el HPA alcanza a reaccionar un minuto tarde.

**Tu tarea:** crea un CronJob que a las 8:45 suba `minReplicas` a 4. Debe usar una cuenta propia que solo pueda modificar ese HPA, y cumplir las reglas del namespace.

Está bien resuelta si, al lanzarlo a mano, el HPA pasa a un mínimo de 4:

```bash
kubectl -n escala create job --from=cronjob/antes-del-pico prueba
kubectl -n escala get hpa
```

<details>
<summary>Ver solución</summary>

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: horario
  namespace: escala
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: ajustar-hpa
  namespace: escala
rules:
  - apiGroups: [autoscaling]
    resources: [horizontalpodautoscalers]
    resourceNames: [calculadora]
    verbs: [get, patch]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: horario-ajusta-hpa
  namespace: escala
subjects:
  - kind: ServiceAccount
    name: horario
    namespace: escala
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: Role
  name: ajustar-hpa
---
apiVersion: batch/v1
kind: CronJob
metadata:
  name: antes-del-pico
  namespace: escala
spec:
  schedule: "45 8 * * 1-5"
  timeZone: America/Santiago
  jobTemplate:
    spec:
      template:
        spec:
          serviceAccountName: horario
          restartPolicy: OnFailure
          securityContext:
            runAsNonRoot: true
            runAsUser: 65532
            seccompProfile:
              type: RuntimeDefault
          containers:
            - name: kubectl
              image: registry.k8s.io/kubectl:v1.37.4
              args: [patch, hpa, calculadora, --type=merge, -p, '{"spec":{"minReplicas":4}}']
              resources:
                limits:
                  memory: 64Mi
              securityContext:
                allowPrivilegeEscalation: false
                capabilities:
                  drop: [ALL]
```

`resourceNames` limita el permiso a un solo HPA, y `patch` basta para cambiarlo. Con el CronJob falta la mitad: otro, después del pico, que lo devuelva a 2.

Si manejas los manifiestos con GitOps, esto choca: Argo CD devolvería el valor del repositorio. En ese caso conviene el escalador por horario de KEDA, que se declara en Git.

Para limpiar, borra lo que creaste y ejecuta `make desplegar LAB=autoescalado`.

</details>
