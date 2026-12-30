# Helm

## Qué es y cuándo usarlo

Los manifiestos de pruebas y producción son casi iguales: cambian las réplicas, un título, la memoria. Copiarlos es pedir que algún día se separen. Helm guarda **una sola plantilla** y le pasa los valores de cada ambiente.

| Palabra | Qué es |
|---|---|
| Chart | El paquete: plantillas y valores por defecto |
| Valores | Lo que cambia entre un ambiente y otro |
| Release | Un chart instalado, con nombre, en un namespace |
| Revisión | Cada cambio de una release. Se guarda para poder volver |

Este lab instala el mismo chart dos veces: en `libreria-pruebas` con 1 copia y en `libreria-produccion` con 3.

**Helm o Kustomize.** Los dos resuelven los ambientes, de distinta forma:

| | Helm | Kustomize |
|---|---|---|
| Cómo | Rellena plantillas | Aplica cambios sobre YAML normal |
| Para compartir con otros | Sí, con versión y registro | No es su fuerte |
| Historial y vuelta atrás | Los trae | Los pone Git |
| Costo | Las plantillas se vuelven difíciles de leer | Menos flexible |

**Cuándo no usarlo:** con una sola aplicación y un solo ambiente, el YAML directo se lee mejor.

## Cómo ejecutarlo

Necesitas [Helm 4](https://helm.sh/docs/intro/install/).

```bash
make arriba                # si el clúster no existe
make desplegar LAB=helm
```

Los comandos que siguen se ejecutan dentro de `labs/helm`:

```bash
cd labs/helm
helm list -A
helm test libreria -n libreria-produccion
```

```text
NAME       NAMESPACE             REVISION   STATUS     CHART            APP VERSION
libreria   libreria-produccion   1          deployed   libreria-0.1.0   1.38.0
libreria   libreria-pruebas      1          deployed   libreria-0.1.0   1.38.0
```

Verás también uno llamado `gateway-api-crd`: k3s instala sus propias piezas con Helm.

Mira el YAML que sale de las plantillas, sin tocar el clúster:

```bash
helm template libreria chart -f ambientes/produccion.yaml
```

Publica un cambio:

```bash
helm upgrade libreria chart -n libreria-produccion -f ambientes/produccion.yaml --set replicas=4
helm history libreria -n libreria-produccion
```

Y vuelve atrás:

```bash
helm rollback libreria 1 -n libreria-produccion
```

Para ver la página en http://localhost:8082:

```bash
kubectl -n libreria-produccion port-forward service/libreria 8082:80
```

Para quitarlo:

```bash
helm uninstall libreria -n libreria-pruebas
helm uninstall libreria -n libreria-produccion
kubectl delete namespace libreria-pruebas libreria-produccion
```

## Cómo romperlo y diagnosticarlo

Cuatro preguntas, en este orden:

```bash
helm history libreria -n libreria-produccion        # ¿qué pasó?
helm get values libreria -n libreria-produccion     # ¿con qué valores?
helm get manifest libreria -n libreria-produccion   # ¿qué YAML envió?
kubectl -n libreria-produccion get pods             # ¿y qué corre de verdad?
```

La última importa: `deployed` significa que Kubernetes aceptó el YAML, no que los pods funcionen.

Las fallas 1 a 3 usan producción, y las 4 a 6, pruebas. Todo se ejecuta dentro de `labs/helm`.

### 1. Un valor mal escrito

```bash
helm upgrade libreria chart -n libreria-produccion -f ambientes/produccion.yaml --set replicaz=5
```

```text
Error: UPGRADE FAILED: values don't meet the specifications of the schema(s) in the following chart(s):
libreria:
- at '': additional properties 'replicaz' not allowed
```

Lo detuvo `values.schema.json`, antes de tocar el clúster. Sin ese archivo, Helm ignora el valor y dice que todo salió bien. Compruébalo sin instalar nada:

```bash
helm template libreria chart -f ambientes/produccion.yaml --set replicaz=5 --skip-schema-validation | grep replicas:
```

```text
  replicas: 3
```

**Arreglo:** escribir bien el nombre. Muchos charts públicos no traen esquema: ahí, revisa siempre con `helm template` que el cambio aparezca.

### 2. Un cambio chico borra los demás valores

Alguien necesita una copia más y no menciona el archivo de producción:

```bash
helm upgrade libreria chart -n libreria-produccion --set replicas=4
helm get values libreria -n libreria-produccion
```

```text
USER-SUPPLIED VALUES:
replicas: 4
```

Se perdieron el título y la memoria de producción. La página ahora dice "Librería" en vez de "Librería Central", y Helm no avisó nada.

**La trampa:** si no pasas ningún valor, Helm sí conserva los anteriores. Con uno solo, los descarta todos. Por eso el error aparece justo al hacer un cambio pequeño.

**Arreglo:** pasar siempre el archivo completo:

```bash
helm upgrade libreria chart -n libreria-produccion -f ambientes/produccion.yaml
```

Existe `--reuse-values`, pero también conserva los valores por defecto del chart antiguo. Si la versión nueva del chart agrega uno, no llega. Para eso está `--reset-then-reuse-values`.

### 3. Dice deployed, pero la imagen no existe

```bash
helm upgrade libreria chart -n libreria-produccion -f ambientes/produccion.yaml --set imagen.etiqueta=1.99.0
kubectl -n libreria-produccion get pods
```

```text
STATUS: deployed

libreria-54bbd876fd-9d9xf   1/1   Running
libreria-54bbd876fd-9rrmq   1/1   Running
libreria-54bbd876fd-mf46d   1/1   Running
libreria-6967f6b4f5-7vks4   0/1   ErrImagePull
```

La página sigue en pie por el rolling update. Pero un pipeline que solo ejecuta `helm upgrade` quedaría en verde.

**Arreglo:** mira el número de la última revisión buena y vuelve a ella:

```bash
helm history libreria -n libreria-produccion
helm rollback libreria NUMERO -n libreria-produccion --wait
```

**Para que no pase:** pide que espere, y que vuelva solo si falla.

```bash
helm upgrade libreria chart -n libreria-produccion -f ambientes/produccion.yaml \
  --set imagen.etiqueta=1.99.0 --rollback-on-failure --timeout 20s
```

```text
Error: UPGRADE FAILED: release libreria failed, and has been rolled back
due to rollback-on-failure being set

7   failed     Upgrade "libreria" failed: resource Deployment/... not ready
8   deployed   Rollback to 6
```

En Helm 3 esta opción se llamaba `--atomic`.

### 4. Falla la migración

```bash
helm upgrade libreria chart -n libreria-pruebas -f ambientes/pruebas.yaml \
  --set titulo=Nueva --set migracion.comando='echo Falta la columna precio; exit 1'
```

```text
Error: UPGRADE FAILED: pre-upgrade hooks failed: resource Job/libreria-pruebas/libreria-migracion
not ready. status: Failed, message: Job Failed. failed: 1/1
```

El hook corre antes que lo demás, así que la página sigue con el título anterior. El Job queda para leer qué pasó:

```bash
kubectl -n libreria-pruebas logs job/libreria-migracion
```

```text
Falta la columna precio
```

**Arreglo:** corregir la migración y repetir el upgrade. No hace falta un rollback: nada cambió. Ojo con lo contrario: si la migración termina bien y falla la versión nueva, `helm rollback` devuelve los manifiestos, **no la base de datos**.

### 5. El proceso muere a la mitad

Haz primero la falla 4. Aquí `timeout` mata a Helm a los 3 segundos, como cuando se cancela un pipeline:

```bash
timeout -s KILL 3 helm upgrade libreria chart -n libreria-pruebas -f ambientes/pruebas.yaml \
  --set migracion.comando='sleep 20'
helm upgrade libreria chart -n libreria-pruebas -f ambientes/pruebas.yaml
```

```text
Error: UPGRADE FAILED: another operation (install/upgrade/rollback) is in progress
```

No hay ninguna operación en curso. Quedó una marca que nadie borró:

```text
1   deployed          Install complete
2   failed            pre-upgrade hooks failed
3   pending-upgrade   Preparing upgrade
```

La salida es un rollback, pero cuidado: **sin número vuelve a la revisión anterior, aunque haya fallado**. Al probarlo aquí, `helm rollback libreria` volvió a la 2. Dijo "Rollback was a success!" y publicó el título "Nueva", que la migración había detenido.

**Arreglo:** elegir en el historial la última que funcionó:

```bash
helm rollback libreria 1 -n libreria-pruebas --wait
```

Antes, confirma que de verdad no haya otra persona o pipeline desplegando.

### 6. Alguien cambió el clúster a mano

```bash
kubectl -n libreria-pruebas scale deployment/libreria --replicas=2
helm upgrade libreria chart -n libreria-pruebas -f ambientes/pruebas.yaml
```

```text
Error: UPGRADE FAILED: conflict occurred while applying object libreria-pruebas/libreria apps/v1,
Kind=Deployment: Apply failed with 1 conflict: conflict with "kubectl" with subresource "scale"
using apps/v1: .spec.replicas
```

Helm 4 usa server-side apply: Kubernetes recuerda quién escribió cada campo, y no deja que otro lo pise sin decirlo. Mira qué cambiaría:

```bash
helm get manifest libreria -n libreria-pruebas | kubectl diff -n libreria-pruebas -f -
```

```text
-  replicas: 2
+  replicas: 1
```

**Arreglo:** si el cambio a mano ya no importa, recupera el campo:

```bash
helm upgrade libreria chart -n libreria-pruebas -f ambientes/pruebas.yaml --force-conflicts
```

Si importa, llévalo primero a los valores. Y si el otro dueño es un HPA, no fuerces: quita `replicas` de la plantilla.

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Qué es una release y dónde guarda Helm su historial?</summary>

Es un chart instalado con un nombre en un namespace. Cada revisión se guarda en un Secret de ese mismo namespace, con los valores y el YAML que se envió. Por defecto conserva 10. No hay ningún servidor: Tiller desapareció en Helm 3.

</details>

<details>
<summary>¿En qué orden se combinan los valores?</summary>

Primero values.yaml del chart, luego los archivos de `-f` en el orden en que se escriben, y al final `--set`. Gana el último. Los mapas se mezclan campo por campo, pero las listas se reemplazan completas.

</details>

<details>
<summary>¿Cómo haces un helm upgrade seguro desde un pipeline?</summary>

`helm upgrade --install` para que sirva también la primera vez, con el archivo de valores del ambiente, `--rollback-on-failure` y un `--timeout` razonable. Antes, `helm lint`, `helm template` y una validación del YAML contra el esquema de Kubernetes. Y evito que dos despliegues de la misma release corran a la vez.

</details>

<details>
<summary>Te aparece "another operation is in progress". ¿Qué haces?</summary>

Miro `helm history`. Si la última quedó en pending-upgrade y confirmo que nadie está desplegando, hago rollback a la última revisión que funcionó, indicando el número. Después busco por qué murió el proceso: suele ser un pipeline cancelado o con un tiempo límite menor que el de Helm.

</details>

<details>
<summary>¿Un rollback de Helm deja todo como antes?</summary>

No. Vuelve a aplicar los manifiestos de una revisión anterior, y nada más. No deshace una migración de base de datos ni recupera datos. Por eso las migraciones deben servir para la versión vieja y la nueva: primero agregar, y borrar en un despliegue posterior.

</details>

<details>
<summary>¿Qué cambió entre Helm 3 y Helm 4?</summary>

Lo que más se nota al usarlo: las instalaciones nuevas aplican con server-side apply, así que un cambio hecho a mano aparece como conflicto en vez de pisarse en silencio. También `--atomic` pasó a llamarse `--rollback-on-failure`. Los charts con `apiVersion: v2` siguen sirviendo.

</details>

<details>
<summary>¿Cómo conviven Helm y Argo CD?</summary>

Argo CD usa Helm solo para rellenar las plantillas, y aplica el resultado él mismo. Por eso `helm list` no muestra esas aplicaciones. El historial y la vuelta atrás pasan a Git. Traduce la mayoría de los hooks de Helm a los suyos.

</details>

<details>
<summary>¿Pones secretos en los valores?</summary>

No. Quedarían en Git y también en el historial de la release, donde los ve cualquiera que pueda leer Secrets del namespace o ejecutar `helm get values`. En los valores va solo el nombre de un Secret, creado por otra vía, como External Secrets.

</details>

## Ejercicio opcional

**Situación:** al vaciar un nodo para mantenimiento, producción podría quedarse sin copias por un momento. Un PodDisruptionBudget lo evita. En pruebas, en cambio, hay una sola copia: ahí el mismo objeto impediría vaciar el nodo.

**Tu tarea:** agrega el PodDisruptionBudget al chart, con `minAvailable: 1`, de modo que exista solo cuando haya más de una réplica. No agregues ningún valor nuevo.

Está bien resuelto si el primer comando muestra 0 y el segundo 1:

```bash
helm template libreria chart -f ambientes/pruebas.yaml | grep -c PodDisruptionBudget
helm template libreria chart -f ambientes/produccion.yaml | grep -c PodDisruptionBudget
```

Y si, después del upgrade, `kubectl -n libreria-produccion get pdb` permite 2 interrupciones.

<details>
<summary>Ver solución</summary>

En `labs/helm/chart/templates/pdb.yaml`:

```yaml
{{- if gt (int .Values.replicas) 1 }}
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: {{ .Release.Name }}
  labels:
    {{- include "libreria.etiquetas" . | nindent 4 }}
spec:
  minAvailable: 1
  selector:
    matchLabels:
      {{- include "libreria.selector" . | nindent 6 }}
{{- end }}
```

```bash
helm upgrade libreria chart -n libreria-produccion -f ambientes/produccion.yaml
kubectl -n libreria-produccion get pdb
```

```text
NAME       MIN AVAILABLE   MAX UNAVAILABLE   ALLOWED DISRUPTIONS
libreria   1               N/A               2
```

Sin el `int` falla con "incompatible types for comparison: float64 and int", porque Helm lee los números de los valores como decimales. Como cambió una plantilla, sube también `version` en `Chart.yaml`.

Si después borras el archivo y repites el upgrade, Helm borra el objeto: compara con la revisión anterior y quita lo que ya no está.

</details>
