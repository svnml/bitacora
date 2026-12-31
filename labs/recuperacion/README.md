# Recuperación

## Qué es y cuándo usarlo

El lab de StatefulSet hace una copia cada noche. Si la base se daña a las 15:30, pierdes doce horas de trabajo. Aquí la vuelves al segundo que elijas.

Dos preguntas definen todo lo demás, y las responde el negocio, no la infraestructura:

| | Pregunta | Lo que la mejora |
|---|---|---|
| **RPO** | ¿Cuánto trabajo aceptas perder? | Archivar el diario más seguido |
| **RTO** | ¿Cuánto aceptas estar caído? | Copias completas más frecuentes, y ensayar |

PostgreSQL anota cada cambio en un diario, el **WAL**, antes de tocar los datos. La receta es:

1. Una **copia completa** cada noche.
2. El **diario** archivado todo el tiempo, por tramos.
3. Para recuperar: poner la copia y repetir el diario hasta el momento elegido. En inglés, *point-in-time recovery* o PITR.

| Estrategia | Se pierde el disco | Alguien borra una tabla |
|---|---|---|
| `pg_dump` cada noche | Hasta un día | Hasta un día |
| Réplica | Casi nada | **Todo: también copia el borrado** |
| Copia y diario | Segundos | Segundos |

**Una réplica no es un respaldo.** Sirve para seguir funcionando, no para volver atrás. En producción se usan las dos cosas.

Este lab usa solo lo que trae PostgreSQL, para que se vea cómo funciona. En un trabajo real, usa pgBackRest, WAL-G, un operador como CloudNativePG, o una base administrada: hacen esto mismo, con más pruebas encima.

## Cómo ejecutarlo

```bash
make arriba                        # si el clúster no existe
make desplegar LAB=recuperacion
```

Un `cajero` escribe dos movimientos por segundo, y anota en su log los que la base le confirmó. Ese log está fuera de la base, y por eso sirve para contar lo perdido.

Haz la primera copia, y prueba que se pueda restaurar:

```bash
kubectl -n banco create job --from=cronjob/copia copia-1
kubectl -n banco logs -f job/copia-1

kubectl -n banco create job --from=cronjob/prueba prueba-1
kubectl -n banco logs -f job/prueba-1
```

```text
backup successfully verified
Copia lista: 20261231-000713 (4.2M)

Copia 20261231-001000 en su lugar. Falta repetir el diario hasta el final
Recuperadas 152 filas. La última es de hace 12 s
```

Si `logs` dice que el contenedor está creándose, espera un segundo y repite.

Los dos comandos del lab:

```bash
make recuperar HASTA="2026-12-31 00:07:25"   # en UTC; sin HASTA, todo lo posible
make medir                                   # cuánto se perdió, y cuánto duró
```

`make recuperar` hace lo mismo que harías a mano. Lee `cluster/recuperar.sh`: apagar, poner la copia, encender, y volver a respaldar.

Para quitarlo, con sus respaldos:

```bash
kubectl delete namespace banco
```

## Cómo romperlo y diagnosticarlo

Haz una copia antes de empezar. Para mirar el archivado:

```bash
kubectl -n banco exec postgres-0 -c postgres -- psql -U banco -c "select * from pg_stat_archiver"
```

### 1. Un DELETE sin WHERE

Anota la hora en UTC, y borra todo:

```bash
date -u '+%F %T'
kubectl -n banco exec postgres-0 -c postgres -- psql -U banco -c "delete from movimientos where monto > 0"
```

La base está sana, y la aplicación también. Ninguna alerta va a sonar. Vuelve a la hora que anotaste:

```bash
make recuperar HASTA="2026-12-31 00:07:25"
make medir
```

```text
   Copia 20261231-000713 en su lugar. Falta repetir el diario hasta 2026-12-31 00:07:25
   Volvió el servicio en 9 s

Sin servicio (RTO):   14 s
Perdidos (RPO):       12 movimientos confirmados, de 00:07:25 a 00:07:31: 6 s
```

Se perdió también lo **bueno** que entró después de esa hora. El ejercicio es evitarlo.

El log de PostgreSQL dice dónde paró, y es la mejor forma de confirmar que elegiste bien:

```text
recovery stopping before commit of transaction 825, time 2026-12-31 00:02:55.227294+00
last completed transaction was at log time 2026-12-31 00:02:54.654967+00
```

### 2. Se pierde el disco

```bash
kubectl -n banco exec postgres-0 -c postgres -- rm -rf /var/lib/postgresql/18
kubectl -n banco delete pod postgres-0 --grace-period=0 --force
kubectl -n banco get pods
kubectl -n banco logs postgres-0 -c preparar
```

```text
postgres-0   0/1   Init:Error   1 (6s ago)

El disco está vacío y hay respaldos. No voy a crear una base nueva: usa make recuperar
```

Sin esa revisión, la imagen habría creado una base vacía y lista para recibir datos.

```bash
make recuperar
make medir
```

```text
Sin servicio (RTO):   14 s
Perdidos (RPO):       32 movimientos confirmados, de 00:08:03 a 00:08:21: 18 s
```

Falta lo que no alcanzó a archivarse. Con `archive_timeout=30s`, el máximo ronda los 30 segundos. Con una base de 500 GB, los 14 segundos serían horas: **el RTO se mide, no se supone**.

### 3. El archivado falla y nadie se entera

```bash
kubectl -n banco exec postgres-0 -c postgres -- chmod 500 /archivo/wal
kubectl -n banco exec postgres-0 -c postgres -- psql -U banco -c "select pg_switch_wal()"
```

Unos segundos después:

```text
 archived_count | failed_count |     last_failed_wal
              2 |            3 | 000000040000000000000006

archivar.sh: can't create /archivo/wal/000000040000000000000006.gz.parcial: Permission denied
WARNING: archiving write-ahead log file "000000040000000000000006" failed too many times
```

El cajero sigue vendiendo sin un solo error. Pasan dos cosas en silencio: el RPO crece cada minuto, y PostgreSQL guarda todo lo pendiente en su propio disco. **Si se llena, la base se detiene.** Es una causa clásica de caídas.

**Arreglo:** el permiso, y una alerta sobre la antigüedad del último tramo archivado.

```bash
kubectl -n banco exec postgres-0 -c postgres -- chmod 2755 /archivo/wal
```

PostgreSQL reintenta solo, cada minuto.

### 4. Falta un tramo del diario

Haz varios tramos y borra uno del medio:

```bash
kubectl -n banco exec postgres-0 -c postgres -- sh -c '
  for i in 1 2 3; do psql -U banco -qtAc "select pg_walfile_name(pg_switch_wal())"; sleep 3; done'
kubectl -n banco exec postgres-0 -c postgres -- rm /archivo/wal/NOMBRE_DEL_SEGUNDO.gz
```

Espera más de dos minutos y prueba el respaldo:

```bash
kubectl -n banco create job --from=cronjob/prueba prueba-2
kubectl -n banco logs -f job/prueba-2
```

```text
Copia 20261231-001148 en su lugar. Falta repetir el diario hasta el final
Recuperadas 516 filas. La última es de hace 167 s
FALLA: el respaldo está atrasado. El máximo aceptado es 120 s
```

PostgreSQL recuperó hasta el hueco, encendió, y **no dio ningún error**. Si la prueba solo mirara que encienda, pasaría. Recién hecho el hueco también pasa, porque el atraso todavía es poco.

**Arreglo:** otra copia completa, ahora. Lo que está entre el hueco y esa copia ya no se puede recuperar por minuto.

```bash
kubectl -n banco create job --from=cronjob/copia copia-2
```

### 5. La hora equivocada

Pones la hora de tu reloj, y el lab la espera en UTC:

```bash
make recuperar HASTA="2026-12-30 21:03:53"
```

```text
   No hay ninguna copia anterior a 2026-12-30 21:03:53 UTC. La más antigua es 20261231-000233
No se cambió nada, y PostgreSQL vuelve a encender como estaba.
```

Aquí hubo suerte: no existía una copia de tres horas antes. Con más días de historia, **habría funcionado, perdiendo tres horas de más**. Al revés, una hora del futuro da esto, y la base no enciende:

```text
FATAL:  recovery ended before configured recovery target was reached
```

Repite `make recuperar` con la hora correcta. La copia sigue intacta.

### 6. El segundo desastre

Pasó de verdad al construir este lab. Después de recuperar el borrado de la falla 1 se perdió el disco, y al recuperar otra vez **volvió el borrado**.

Cada recuperación abre una **línea de tiempo** nueva, que se ve en el primer número de cada tramo:

```text
000000010000000000000003.gz     la antigua, con el DELETE adentro
00000002.history.gz             la nueva se separó aquí
000000020000000000000003.gz     este no alcanzó a archivarse
```

Sin el tramo nuevo, PostgreSQL usó el antiguo con el mismo número, y repitió el DELETE. Se perdieron 83 movimientos en vez de unos pocos.

**Arreglo:** el paso 4 de `make recuperar`. Archivar de inmediato el primer tramo nuevo y sacar una copia completa. Recuperar no termina cuando la base enciende, sino cuando **vuelve a estar respaldada**.

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Qué son el RPO y el RTO?</summary>

RPO es cuánto trabajo acepto perder, medido en tiempo. RTO, cuánto acepto estar sin servicio. Los define el negocio según lo que cuesta cada hora, y de ahí sale la solución: bajarlos a casi cero multiplica el costo. Lo importante es medirlos en un ensayo, y no solo escribirlos en un documento.

</details>

<details>
<summary>¿Por qué una réplica no es un respaldo?</summary>

Porque copia todo, también los errores. Un DELETE equivocado llega en menos de un segundo. La réplica protege de perder una máquina; el respaldo, de perder datos. Existe la réplica con retraso, que da un margen para detenerla, y es un complemento.

</details>

<details>
<summary>¿Cómo funciona la recuperación a un punto en el tiempo?</summary>

Parto de una copia completa anterior a ese momento y repito el WAL archivado hasta justo antes del error. En PostgreSQL: `restore_command`, `recovery_target_time` y el archivo `recovery.signal`. Al terminar se abre una línea de tiempo nueva, y conviene sacar otra copia completa enseguida.

</details>

<details>
<summary>¿En qué se diferencian pg_dump y pg_basebackup?</summary>

`pg_dump` exporta el contenido como instrucciones: sirve para una sola tabla, y para pasar a otra versión de PostgreSQL. Es lento de restaurar, y no se le puede aplicar el WAL. `pg_basebackup` copia los archivos de toda la instancia: restaura rápido y permite volver a un momento, solo en la misma versión mayor. Tengo los dos.

</details>

<details>
<summary>¿Qué es la regla 3-2-1?</summary>

Tres copias de los datos, en dos medios distintos, y una fuera del lugar. Hoy se le suma una que no se pueda modificar: con ransomware, lo primero que borran son los respaldos. En S3 es Object Lock, en otra cuenta y con otras credenciales. Este lab no la cumple: todo está en la misma máquina.

</details>

<details>
<summary>¿Cómo sabes que un respaldo sirve?</summary>

Porque se restaura solo cada noche en un lugar aparte, y se comprueba el contenido: cuántas filas hay y de cuándo es la última. Un respaldo que existe, incluso verificado, puede tener un hueco en el diario y verse sano.

</details>

<details>
<summary>¿Qué alertas pondrías?</summary>

Tiempo desde la última copia buena, tiempo desde el último tramo archivado, resultado de la última prueba de restauración, y espacio en el disco del WAL. Alerto por la ausencia de éxito, no solo por errores: un trabajo que dejó de ejecutarse no falla nunca.

</details>

<details>
<summary>Borraron una tabla en producción. ¿Qué haces primero?</summary>

Anoto la hora exacta y evito que empeore: detengo lo que siga borrando, y si puedo, las escrituras. No restauro encima. Levanto una copia aparte en el minuto anterior, comparo, y decido con el negocio: traer solo lo borrado, o volver todo atrás perdiendo lo nuevo. Aviso durante el proceso y dejo escrito cada paso.

</details>

<details>
<summary>¿Los snapshots del disco sirven como respaldo?</summary>

Ayudan mucho en el RTO, porque son casi instantáneos. Si toman todos los discos en el mismo instante, PostgreSQL arranca como después de un corte de luz. Combinados con el WAL archivado, permiten volver a un momento. Solos, el RPO es el tiempo entre uno y otro, y suelen vivir en la misma cuenta que la base.

</details>

## Ejercicio opcional

**Situación:** alguien ejecutó `delete from movimientos where monto < 50`. Se dieron cuenta varios minutos después, y las ventas siguieron. Volver todo atrás perdería esas ventas.

**Tu tarea:** devuelve solo lo borrado, sin apagar la base y sin perder nada de lo nuevo.

```bash
kubectl -n banco create job --from=cronjob/copia copia-ejercicio     # espera a que termine
date -u '+%F %T'
kubectl -n banco exec postgres-0 -c postgres -- psql -U banco -c "delete from movimientos where monto < 50"
```

Está bien resuelto si:
- La cantidad de filas vuelve a ser la de antes, más lo que entró después.
- El cajero no anotó ninguna `falla`.
- Ejecutarlo dos veces no duplica nada.

<details>
<summary>Ver solución</summary>

La idea es de `probar.sh`: levantar una base **aparte**, en el momento anterior al borrado, y desde ahí copiar a la real.

```yaml
apiVersion: batch/v1
kind: Job
metadata:
  name: rescate
  namespace: banco
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        runAsUser: 70
        fsGroup: 70
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: rescate
          image: postgres:18.7-alpine
          command: [sh, -euc]
          args:
            - |
              sh /guiones/restaurar.sh
              pg_ctl start -D "$PGDATA" -w -t 300 -l /tmp/registro \
                -o "-c archive_mode=off -c listen_addresses='' -c unix_socket_directories=/tmp" >/dev/null
              copia() { psql -h /tmp -U banco -qtAc "$1"; }
              until [ "$(copia 'select pg_is_in_recovery()')" = f ]; do sleep 1; done
              {
                echo "create temp table rescatados (like movimientos);"
                echo "copy rescatados from stdin;"
                copia "copy movimientos to stdout"
                echo "\\."
                echo "insert into movimientos select * from rescatados on conflict (numero) do nothing;"
              } | psql -h postgres -U banco -v ON_ERROR_STOP=1 --single-transaction
          env:
            - name: PGDATA
              value: /disco/datos
            - name: HASTA
              value: "2026-12-31 00:11:57"
            - name: PGPASSWORD
              valueFrom:
                secretKeyRef:
                  name: banco
                  key: clave
          resources:
            requests:
              cpu: 20m
              memory: 32Mi
            limits:
              memory: 192Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: [ALL]
          volumeMounts:
            - name: archivo
              mountPath: /archivo
              readOnly: true
            - name: guiones
              mountPath: /guiones
            - name: disco
              mountPath: /disco
            - name: tmp
              mountPath: /tmp
      volumes:
        - name: archivo
          persistentVolumeClaim:
            claimName: archivo
        - name: guiones
          configMap:
            name: guiones
        - name: disco
          emptyDir: {}
        - name: tmp
          emptyDir: {}
```

Al probarlo, el DELETE quitó 168 filas y volvieron 166:

```text
DELETE 168
COPY 348
INSERT 0 166
```

Las otras 2 entraron en el segundo que pasó entre la hora elegida y el borrado. Para afinar, `recovery_target_time` acepta fracciones de segundo, y el log de una recuperación dice la hora exacta de la transacción en que se detuvo.

`on conflict do nothing` deja intacto lo que ya está, y permite repetirlo. **Cuidado en la vida real:** si alguna de esas filas se borró por una buena razón, también vuelve. Con más tablas relacionadas, el orden importa: primero las que son referenciadas por otras.

</details>
