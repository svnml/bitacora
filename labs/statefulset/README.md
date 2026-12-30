# StatefulSet

## Qué es y cuándo usarlo

Un Deployment trata a sus pods como intercambiables. Una base de datos no lo es: necesita que cada pod vuelva **con el mismo nombre y el mismo disco**. Eso hace un StatefulSet.

| | Deployment | StatefulSet |
|---|---|---|
| Nombre del pod | `web-7d45d-4z667`, al azar | `postgres-0`, siempre el mismo |
| Disco | Compartido o ninguno | Uno propio por pod |
| Orden | Todos a la vez | De a uno: 0, 1, 2 |

Las piezas del almacenamiento:

| Pieza | Qué es |
|---|---|
| PersistentVolumeClaim (PVC) | El pedido: "necesito 1 GB" |
| PersistentVolume (PV) | El disco que lo cumple |
| StorageClass | Quién crea el disco y de qué tipo |

Este lab corre Postgres con su volumen, guarda la clave en un Secret y se respalda cada noche con un CronJob.

**Cuándo no usarlo:** si la aplicación guarda todo en una base externa, usa un Deployment. Y para una base en producción, compara antes con un servicio administrado como RDS o Cloud SQL, que ya resuelve réplicas, respaldos y actualizaciones.

## Cómo ejecutarlo

```bash
make arriba                      # si el clúster no existe
make desplegar LAB=statefulset
```

La primera vez, `make` inventa la clave y la guarda en un Secret. No queda en el repositorio.

Guarda datos y léelos:

```bash
make sql SQL="insert into pedidos(cliente) values ('ana'),('luis')"
make sql SQL="select * from pedidos"
```

Pide un respaldo ahora, sin esperar a las 3:00:

```bash
kubectl -n datos create job --from=cronjob/respaldo respaldo-1
kubectl -n datos logs -f job/respaldo-1
```

```text
Respaldo listo: /respaldos/tienda-20261230-161024.dump
```

**Sobre los Secrets:** están codificados en base64, no cifrados. Quien pueda leer Secrets en el namespace ve la clave:

```bash
kubectl -n datos get secret postgres -o jsonpath='{.data.clave}' | base64 -d
```

Para borrar el lab con todos sus datos: `kubectl delete namespace datos`.

## Cómo romperlo y diagnosticarlo

El orden que sirve casi siempre:

```bash
kubectl -n datos get pods,pvc
kubectl -n datos describe pod postgres-0     # mira Events, al final
kubectl -n datos logs postgres-0
```

| Ves | Suele ser |
|---|---|
| PVC en Pending | StorageClass equivocada, o ningún pod lo usa todavía |
| Pod en Pending con "node affinity" | El disco está en un nodo que no puede recibirlo |
| Pod listo, pero datos vacíos | Es otro volumen, o estás en otra réplica |

### 1. Se borra el pod

```bash
kubectl -n datos get pod postgres-0 -o wide
kubectl -n datos delete pod postgres-0
kubectl -n datos get pod postgres-0 -o wide
make sql SQL="select id, cliente from pedidos"
```

```text
postgres-0   1/1   Running   0     54s   10.42.0.92
postgres-0   1/1   Running   0     3s    10.42.0.97

1|ana
2|luis
```

Cambió la IP, pero no el nombre ni el disco. Por eso el respaldo se conecta a `postgres-0.postgres` y nunca a una IP.

**Arreglo:** ninguno, así debe funcionar.

### 2. Dos réplicas, dos bases distintas

```bash
kubectl -n datos scale statefulset/postgres --replicas=2
kubectl -n datos rollout status statefulset/postgres
```

Pregunta varias veces por el nombre del Service:

```bash
kubectl -n datos exec postgres-0 -- sh -c 'PGPASSWORD=$POSTGRES_PASSWORD \
  psql -h postgres -U postgres -d tienda -tAc "select inet_server_addr(), count(*) from pedidos"'
```

```text
10.42.0.97|2
10.42.1.95|0
10.42.0.97|2
```

La misma consulta da 2 o 0 según quién conteste. Kubernetes copió el proceso, no los datos.

**Arreglo:** vuelve a una réplica con `--replicas=1`. Mira que el disco `datos-postgres-1` sigue ahí, por la política Retain, y bórralo tú:

```bash
kubectl -n datos delete pvc datos-postgres-1
```

### 3. Un disco que nadie sabe crear

```bash
kubectl apply -f - <<'EOF'
apiVersion: v1
kind: PersistentVolumeClaim
metadata: {name: rapido, namespace: datos}
spec:
  storageClassName: ssd
  accessModes: [ReadWriteOnce]
  resources: {requests: {storage: 1Gi}}
EOF
kubectl -n datos describe pvc rapido
```

```text
Warning  ProvisioningFailed  storageclass.storage.k8s.io "ssd" not found
```

Pasa mucho al llevar manifiestos de una nube a otra. Las clases disponibles se ven con `kubectl get storageclass`.

**Ojo:** un PVC en Pending no siempre es una falla. Si el evento dice `WaitForFirstConsumer`, solo espera a que un pod lo use, para crear el disco en el nodo correcto.

**Arreglo:** borra el PVC y créalo con una clase que exista. La clase no se puede cambiar después.

### 4. El disco está en otro nodo

Impide que el nodo de Postgres reciba pods, y borra el pod:

```bash
NODO=$(kubectl -n datos get pod postgres-0 -o jsonpath='{.spec.nodeName}')
kubectl cordon $NODO
kubectl -n datos delete pod postgres-0
kubectl -n datos describe pod postgres-0
```

```text
Warning  FailedScheduling  0/3 nodes are available:
  1 node(s) didn't match PersistentVolume's node affinity,
  1 node(s) had untolerated taint(s), 1 node(s) were unschedulable.
```

Se lee por partes. Un nodo está cerrado, otro es el de control y el tercero está libre, pero el disco no está ahí. En AWS ocurre igual entre zonas: un volumen EBS de `us-east-1a` no se puede usar en `us-east-1b`.

**Arreglo:** `kubectl uncordon $NODO`. El pod parte solo.

### 5. Cambiar la clave en el Secret

```bash
kubectl -n datos patch secret postgres -p '{"stringData":{"clave":"nueva-clave"}}'
kubectl -n datos rollout restart statefulset/postgres
kubectl -n datos create job --from=cronjob/respaldo respaldo-2
kubectl -n datos logs -l job-name=respaldo-2
```

```text
pg_dump: error: connection to server at "postgres-0.postgres" failed:
FATAL:  password authentication failed for user "postgres"
```

Postgres solo lee esa variable cuando crea la base. El Secret cambió, pero la clave guardada en el volumen es la antigua. Lo peligroso es que la base sigue atendiendo, y lo único que falla es el respaldo de las 3:00.

**Arreglo:** cambia la clave también dentro de la base, y borra el Job fallido:

```bash
make sql SQL="alter user postgres password 'nueva-clave'"
kubectl -n datos delete job respaldo-2
```

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Qué ofrece un StatefulSet que un Deployment no?</summary>

Nombre estable, un volumen propio por pod y orden al crear, actualizar y quitar. Lo uso cuando cada réplica es distinta, como en bases de datos o en Kafka. Usar un volumen no obliga a usar StatefulSet: un Deployment de una réplica con un PVC y estrategia Recreate también sirve.

</details>

<details>
<summary>¿Escalar un StatefulSet de Postgres da alta disponibilidad?</summary>

No. Kubernetes crea otro Postgres vacío e independiente. La replicación la configura el motor, y alguien debe decidir quién es el primario cuando cae. Eso lo hace un operador, como CloudNativePG, o un servicio administrado.

</details>

<details>
<summary>¿Qué relación hay entre PV, PVC y StorageClass?</summary>

El PVC es el pedido que hace la aplicación. La StorageClass dice quién lo atiende y con qué tipo de disco. El PV es el disco que resulta. Con aprovisionamiento dinámico, crear el PVC basta para que aparezca el PV.

</details>

<details>
<summary>¿Qué pasa con los datos si borras un PVC?</summary>

Depende de la política del volumen. Con Delete, la habitual en las clases por defecto, se borra también el disco. Con Retain, el disco queda y hay que recuperarlo a mano. Si un pod todavía usa el PVC, el borrado espera a que el pod termine.

</details>

<details>
<summary>¿Un Secret es seguro?</summary>

Por sí solo, poco: es base64, no cifrado. Protejo quién lo lee con RBAC, activo el cifrado en etcd y evito dejarlo en Git. En la nube prefiero un gestor como AWS Secrets Manager, sincronizado con External Secrets, que además permite rotar.

</details>

<details>
<summary>¿Qué cuidas al configurar un CronJob?</summary>

La zona horaria, que no se encimen dos ejecuciones, un límite de tiempo y una alerta si falla. También que la tarea se pueda repetir sin daño, porque Kubernetes puede ejecutarla más de una vez.

</details>

<details>
<summary>¿Cómo sabes que tus respaldos sirven?</summary>

Restaurándolos. Un respaldo que nunca se probó es una suposición. Automatizo una restauración periódica en una base temporal y comparo cantidades. Además defino cuántos datos puedo perder, el RPO, y en cuánto debo volver, el RTO. Un respaldo diario significa perder hasta un día.

</details>

## Ejercicio opcional

**Situación:** alguien borró la tabla de pedidos.

```bash
kubectl -n datos create job --from=cronjob/respaldo antes-del-desastre
kubectl -n datos wait --for=condition=complete job/antes-del-desastre
make sql SQL="drop table pedidos"
```

**Tu tarea:** recupera los datos desde el último respaldo con un Job. El namespace es `restricted`, así que tu Job debe cumplir esas reglas.

Está bien resuelta si `make sql SQL="select * from pedidos"` muestra las filas y puedes insertar una nueva sin error.

<details>
<summary>Ver solución</summary>

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: restaurar
  namespace: datos
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 70
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: restaurar
          image: postgres:18.7-alpine
          command: [sh, -ec]
          args:
            - |
              archivo=$(ls -1t /respaldos/*.dump | head -1)
              echo "Restaurando $archivo"
              pg_restore -h postgres-0.postgres -U postgres -d tienda \
                --clean --if-exists --single-transaction "$archivo"
          env:
            - name: PGPASSWORD
              valueFrom:
                secretKeyRef:
                  name: postgres
                  key: clave
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: [ALL]
          volumeMounts:
            - name: respaldos
              mountPath: /respaldos
              readOnly: true
      volumes:
        - name: respaldos
          persistentVolumeClaim:
            claimName: respaldos
```

`--single-transaction` hace todo o nada: si algo falla, la base queda como estaba. `backoffLimit: 0` evita que se reintente sola, porque antes de repetir una restauración conviene mirar qué pasó. El volumen se monta en solo lectura para no dañar el respaldo.

El contador de ids también vuelve, así que la próxima fila sigue la numeración.

</details>
