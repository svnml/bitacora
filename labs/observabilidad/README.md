# Observabilidad

## Qué es y cuándo usarlo

Observar un sistema es poder responder qué le pasa sin entrar a revisar cada máquina. En este lab trabajan juntas cuatro piezas:

| Pieza | Qué hace |
|---|---|
| node-exporter | Publica las métricas de cada nodo (viene del lab de DaemonSet) |
| blackbox | Visita la web como un usuario e informa si respondió |
| Prometheus | Va a buscar esas métricas, las guarda y evalúa las alertas |
| Grafana | Las muestra en un tablero |

Hay dos formas de medir, y se complementan:

- **Desde dentro** (node-exporter): explica por qué algo anda mal, por ejemplo por falta de memoria.
- **Desde fuera** (blackbox): dice si el usuario se ve afectado.

Avisa por lo que afecta al usuario y usa lo demás para diagnosticar. Una CPU al 90 % no es un problema si todo responde a tiempo.

## Cómo ejecutarlo

Este lab vigila a los otros dos, así que los tres deben estar desplegados:

```bash
make arriba
make desplegar LAB=daemonset
make desplegar LAB=observabilidad
make abrir LAB=observabilidad
```

Grafana queda en http://localhost:3000, con el tablero listo, y Prometheus en http://localhost:9090. En Prometheus, mira **Status > Target health** para ver a quién vigila.

Consultas para empezar:

```text
up
1 - avg by (nodo) (rate(node_cpu_seconds_total{mode="idle"}[1m]))
node_memory_MemAvailable_bytes / node_memory_MemTotal_bytes
probe_duration_seconds
```

Las alertas se pueden probar en segundos y sin clúster:

```bash
make probar-alertas
```

**Dos límites de este lab:** los nodos de k3d comparten tu máquina, así que sus gráficos de CPU y memoria son casi iguales. Y las alertas se ven en pantalla, pero no llegan por correo ni Slack; para eso falta Alertmanager.

## Cómo romperlo y diagnosticarlo

Las salidas son de este mismo lab, recortadas. Deja abierto `make abrir LAB=observabilidad` en otra terminal y mira **Alerts** en Prometheus. Cada alerta tarda poco más de un minuto en activarse.

### 1. Un nodo que falla

```bash
kubectl -n monitoreo set image daemonset/node-exporter node-exporter=prom/node-exporter:v0.0.0
```

La imagen no existe, así que un nodo se queda sin node-exporter. La consulta `up{job="nodos"}` muestra:

```text
{nodo="k3d-bitacora-agent-0"}    0
{nodo="k3d-bitacora-server-0"}   1
{nodo="k3d-bitacora-agent-1"}    1
```

Al principio la alerta aparece como **pending**. Pasado el minuto cambia a **firing**:

```text
ALERTS{alertname="NodoSinMetricas", alertstate="firing", nodo="k3d-bitacora-agent-0"}
```

**Diagnóstico:** la etiqueta `nodo` dice dónde mirar. Sigue con `kubectl -n monitoreo get pods -o wide`.

**Arreglo:** `make desplegar LAB=daemonset`.

### 2. Un nodo que desaparece

Parece lo mismo, pero no lo es:

```bash
kubectl -n monitoreo patch daemonset node-exporter --type=json \
  -p '[{"op":"remove","path":"/spec/template/spec/tolerations"}]'
```

Sin la toleration, el pod del servidor se elimina. Ahora `up{job="nodos"}` muestra solo dos filas:

```text
{nodo="k3d-bitacora-agent-0"}   1
{nodo="k3d-bitacora-agent-1"}   1
```

Falta un nodo y todo lo que queda vale 1. `up{job="nodos"} == 0` no devuelve nada, así que `NodoSinMetricas` nunca se activa. La que avisa es `FaltaUnNodo`, que en esta prueba tardó unos 105 segundos:

```text
ALERTS{alertname="FaltaUnNodo", alertstate="firing"}
```

No dice qué nodo falta, porque solo compara cantidades.

**Diagnóstico:** compara `count(up{job="nodos"})` con `kubectl get nodes`.

**Arreglo:** `make desplegar LAB=daemonset`.

**Límite de esta alerta:** compara con la última hora. Si nadie la atiende, después de una hora la falta pasa a ser lo normal y la alerta se apaga sola. En producción se compara contra la cantidad real de nodos, que entrega kube-state-metrics.

### 3. La web caída

```bash
kubectl -n bitacora scale deployment/web --replicas=0
```

```text
probe_success{instance="http://web.bitacora/healthz"}   0
up{job="web"}                                           1
```

`up` sigue en 1, porque blackbox sí contestó. Lo que falló fue la visita a la web. Una alerta sobre `up` nunca se habría activado.

**Arreglo:** `kubectl -n bitacora scale deployment/web --replicas=3`.

### 4. Una alerta mal escrita

En `alertas.yml`, borra la llave que cierra `{job="web"}` y ejecuta `make desplegar LAB=observabilidad`.

```text
NAME                          READY   STATUS             RESTARTS
prometheus-59757d46c4-vvqjq   1/1     Running            0
prometheus-84d7696575-5bgxc   0/1     CrashLoopBackOff   2 (5s ago)
```

El Prometheus nuevo no arranca y el anterior sigue vigilando con la configuración antigua. Es la misma protección que viste en el lab de Deployment, y funciona porque kustomize creó un ConfigMap nuevo en vez de cambiar el existente.

**Diagnóstico:** lee los registros del pod que falla:

```bash
kubectl -n observabilidad logs -l app.kubernetes.io/name=prometheus --prefix | grep "rule file"
```

O pregúntale a promtool, que indica la línea exacta:

```text
21:15: group "bitacora", rule 3, "WebCaida": could not parse expression:
unexpected "=" in label matching, expected "," or "}"
```

**Arreglo:** corrige el archivo y despliega de nuevo. Para no llegar a esto, ejecuta `make probar-alertas` antes; en un equipo, ese paso va en el pipeline.

### 5. Todo en verde y nadie vigilando

Esta falla ocurrió de verdad al construir el lab. `kustomization.yaml` tenía esta línea, que parece inofensiva:

```yaml
namespace: observabilidad
```

Los tres pods estaban en `Running` y listos, pero la consulta `up` no mostraba ningún nodo. La línea había movido también el Role, que debía quedar en `monitoreo`:

```text
$ kubectl get role -A | grep prometheus
observabilidad   prometheus-ver-pods

$ kubectl -n observabilidad logs deployment/prometheus
failed to list *v1.Pod: pods is forbidden: User "system:serviceaccount:observabilidad:prometheus"
cannot list resource "pods" in API group "" in the namespace "monitoreo"
```

Para reproducirla, agrega esa línea y ejecuta:

```bash
kubectl -n monitoreo delete rolebinding prometheus-ver-pods
make desplegar LAB=observabilidad
kubectl -n observabilidad rollout restart deployment/prometheus
```

Pasado un minuto se activa `FaltaUnNodo`, gracias a la parte con `absent`. Sin ella no habría ningún aviso.

**Diagnóstico:** que un pod esté listo no significa que haga su trabajo. Revisa los objetivos y luego los registros. Para comprobar un permiso sin esperar:

```bash
kubectl auth can-i list pods -n monitoreo \
  --as=system:serviceaccount:observabilidad:prometheus
```

**Arreglo:** quita la línea, despliega y borra lo que quedó en el namespace equivocado:

```bash
kubectl -n observabilidad delete role,rolebinding prometheus-ver-pods
```

## Preguntas de entrevista

Responde en voz alta antes de abrir cada una.

<details>
<summary>¿Qué diferencia hay entre métricas, registros y trazas?</summary>

Las métricas son números en el tiempo: baratas, sirven para detectar y alertar. Los registros cuentan qué pasó en un momento, con detalle. Las trazas siguen una petición a través de varios servicios y muestran dónde se demoró. Lo habitual es que una métrica avise, una traza ubique el servicio y un registro explique la causa. Este lab cubre solo métricas.

</details>

<details>
<summary>¿Por qué Prometheus va a buscar las métricas en vez de recibirlas?</summary>

Así sabe a quién debería poder leer, y si no responde lo registra con `up` en 0. Si cada servicio enviara sus datos, el silencio sería ambiguo. La desventaja está en los trabajos cortos, que pueden terminar antes de ser leídos; para esos existe Pushgateway.

</details>

<details>
<summary>¿Por qué se usa rate() con los contadores?</summary>

Un contador solo sube, y vuelve a cero al reiniciarse el proceso. Su valor total dice poco; interesa a qué velocidad crece. `rate()` calcula ese promedio por segundo y corrige los reinicios. La ventana debe abarcar varias mediciones: con una cada 15 segundos, 1 minuto es lo mínimo razonable.

</details>

<details>
<summary>¿Cómo evitas que el equipo se canse de las alertas?</summary>

Alertando sobre síntomas que afectan al usuario y no sobre cada causa posible. Uso `for` para ignorar cortes breves, separo por gravedad para que solo lo crítico despierte a alguien, y elimino las alertas que nadie atiende. Si una alerta no requiere una acción, va en un tablero.

</details>

<details>
<summary>¿Qué es la cardinalidad y por qué importa?</summary>

Es la cantidad de series distintas. Cada combinación de etiquetas crea una, y todas ocupan memoria. Etiquetar por código de respuesta está bien, porque hay pocos valores. Etiquetar por ID de usuario o por URL completa puede crear millones y botar Prometheus.

</details>

<details>
<summary>¿Quién vigila a Prometheus?</summary>

Si Prometheus se cae, no llega ninguna alerta, y el silencio parece normalidad. La solución usual es una alerta que siempre está activa y que un servicio externo espera recibir; si deja de llegar, ese servicio avisa. También sirve un segundo Prometheus que vigile al primero.

</details>

<details>
<summary>¿Qué cambiarías para llevar esto a producción?</summary>

Alertmanager para enviar y agrupar avisos, almacenamiento persistente o remoto, kube-state-metrics para conocer el estado de Kubernetes, inicio de sesión corporativo en Grafana y una sonda fuera del clúster. Normalmente partiría de kube-prometheus-stack, o de un servicio administrado como Amazon Managed Prometheus si el equipo es pequeño.

</details>

## Ejercicio opcional

Falta una alerta de memoria. Si un nodo se queda sin ella, Kubernetes empieza a expulsar pods.

**Tu tarea:** agrega en `alertas.yml` una alerta `PocaMemoria` que se active cuando a un nodo le quede menos del 10 % de memoria disponible durante 5 minutos.

Para comprobarla sin llenar la memoria, cambia por un momento el umbral a 99 % y la espera a `0m`, y despliega. Está bien resuelta si en **Alerts** aparecen 3 alertas activas, una por nodo, y el mensaje dice el nombre de cada uno. Después devuelve los valores originales.

<details>
<summary>Pista</summary>

Necesitas `node_memory_MemAvailable_bytes` y `node_memory_MemTotal_bytes`. Al dividirlas obtienes una proporción entre 0 y 1, no un porcentaje. No uses `MemFree`: ignora la memoria de caché que Linux puede liberar.

</details>
