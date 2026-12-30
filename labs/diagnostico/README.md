# Diagnóstico

## Qué es y cuándo usarlo

Los otros labs te dicen qué se va a romper. Este no. Un comando daña algo al azar, y tú encuentras la causa y la arreglas, como en una guardia o en una prueba técnica.

El sistema es una cafetería de tres piezas. Cada una depende de la siguiente:

```text
cliente  ->  web  ->  menu  ->  almacen
```

**La idea central:** no adivines, descarta. Cada consulta debe partir el problema en dos.

1. **¿Qué ve el usuario?** Repite el error tú mismo.
2. **¿Están los pods?** Si falta uno o no está listo, empieza por él.
3. **¿Qué dicen los logs?** Sigue el camino, desde web hacia adentro, hasta la pieza que se queja de otra.
4. **¿Se llega de una a otra?** Nombre, Service, destinos, puerto y NetworkPolicy, en ese orden.
5. **¿Qué cambió?** Casi toda caída empieza con un cambio.

Hay 12 fallas. Varias muestran el mismo error por motivos distintos, para que no baste con reconocerlas de memoria.

**Dos formas de practicar:** el simulador, sin instalar nada, usa salidas reales grabadas. En el clúster, además, lo arreglas de verdad.

## Cómo ejecutarlo

```bash
make arriba        # si el clúster no existe
make caso          # rompe algo al azar
```

```text
CASO ABIERTO
  "La carta no carga desde que se publicó el café nuevo."
```

Investiga con `kubectl`. Todo está en el namespace `cafeteria`:

```bash
kubectl -n cafeteria get pods
kubectl -n cafeteria exec deploy/cliente -- wget -qO- http://web/cgi-bin/carta
```

Arréglalo directo en el clúster, por ejemplo con `kubectl -n cafeteria edit deployment menu`, y comprueba:

```bash
make comprobar     # dice si quedó resuelto, y explica la causa
make pista         # si te trabas; hay tres por falla
make rendirse      # muestra la causa y el arreglo
```

`make comprobar` también revisa que no hayas quitado una protección. Borrar la NetworkPolicy hace que funcione, pero no es un arreglo.

Cuando te resulte fácil:

```bash
make caso CUANTOS=2          # dos fallas a la vez
make caso CASO=memoria       # repite una que ya conoces
```

**Sin trampa:** `labs/diagnostico/casos.json` contiene las respuestas, y `kubectl diff` contra los manifiestos muestra el cambio al instante. En un trabajo real, esa comparación es una excelente idea. Aquí te quita la práctica.

Para volver a dejar todo sano, o para quitarlo:

```bash
make desplegar LAB=diagnostico
kubectl delete namespace cafeteria
```

## Cómo romperlo y diagnosticarlo

`make caso` rompe por ti. Estas cinco rutas te dicen dónde mirar según lo que ves:

| Ves | Ruta |
|---|---|
| Falta un pod | 1 |
| El pod existe, pero no arranca | 2 |
| Se reinicia, o no llega a estar listo | 3 |
| Todos sanos, pero no responde | 4 |
| Cambiaste algo y sigue igual | 5 |

### 1. Falta un pod

Si el Deployment pide 2 y no hay ninguno, no tienes a qué hacerle `describe`. Sube un nivel:

```bash
kubectl -n cafeteria get deployments,replicasets
kubectl -n cafeteria get events --sort-by=.lastTimestamp
```

| Mensaje | Significa |
|---|---|
| `exceeded quota` | El namespace llegó a su tope |
| `violates PodSecurity` | El pod pide permisos que el namespace prohíbe |
| `failed calling webhook` | Un control de admisión no responde |

**Recuerda:** el Deployment crea un ReplicaSet, y el ReplicaSet crea los pods. El error está en el que no pudo hacer su parte.

### 2. El pod existe, pero no arranca

Aquí no hay logs, porque el programa nunca corrió. Todo está al final de `describe`:

```bash
kubectl -n cafeteria describe pod NOMBRE
```

| STATUS | Dónde está el problema |
|---|---|
| `Pending` | Ningún nodo lo acepta: CPU, memoria, taints o disco |
| `ImagePullBackOff` | El nombre de la imagen, la versión o las credenciales |
| `CreateContainerConfigError` | Falta un ConfigMap, un Secret o una de sus claves |

### 3. Se reinicia, o no llega a estar listo

Primero separa los dos casos, porque los causan revisiones distintas:

| Ves | Causa habitual |
|---|---|
| `0/1` y RESTARTS quieto | Falla la readinessProbe |
| RESTARTS sube | El programa termina solo, lo matan, o falla la livenessProbe |

Si se reinicia, mira cómo terminó la vez anterior y qué alcanzó a decir:

```bash
kubectl -n cafeteria describe pod NOMBRE      # Last State y Exit Code
kubectl -n cafeteria logs NOMBRE --previous
```

| Exit Code | Lectura |
|---|---|
| 0 | Terminó por su cuenta y sin error |
| 1 o 2 | Error del programa: lee los logs |
| 137 | Lo mataron. Con `OOMKilled`, por memoria; si no, mira si falló la livenessProbe |
| 143 | Le pidieron terminar y obedeció |

### 4. Todos sanos, pero no responde

El problema está entre los pods. El texto del error en los logs ya descarta la mitad:

| Error | Qué funcionó | Qué revisar |
|---|---|---|
| `bad address` | Nada todavía | El nombre, y si el DNS está permitido |
| `Connection refused` | El nombre | Destinos del Service, puerto y NetworkPolicy |
| Se agota el tiempo | El nombre | NetworkPolicy, o un programa colgado |
| 401, `WRONGPASS` | Toda la red | Las credenciales |
| 502, 503 | Esa pieza | La pieza siguiente del camino |

```bash
kubectl -n cafeteria get endpointslices
kubectl -n cafeteria get services -o wide
kubectl -n cafeteria describe networkpolicies
```

- **Sin destinos (`<unset>`):** el selector no calza, o los pods no están listos.
- **Con destinos:** compara el puerto con el que usa el contenedor.
- **Todo calza:** queda la NetworkPolicy.

**La trampa:** en muchos clústeres, una NetworkPolicy se nota porque la conexión se queda esperando. En este rechaza al instante, igual que un puerto equivocado.

### 5. Cambiaste algo y sigue igual

Un pod lee sus variables al arrancar. Si cambias un ConfigMap o un Secret, los que ya corren conservan el valor antiguo:

```bash
kubectl -n cafeteria rollout restart deployment/NOMBRE
```

Con una contraseña es peor, porque hay dos lados: quien la pide y quien la usa. Si solo uno se reinicia, dejan de entenderse.

Otras causas:

- El cambio quedó en otro namespace.
- El despliegue nuevo no avanza y siguen atendiendo los pods antiguos: `kubectl rollout status`.
- Una herramienta como Argo CD lo deshizo.

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>Te avisan que la aplicación no funciona. ¿Cuáles son tus primeros cinco minutos?</summary>

Confirmo el error y a cuántos afecta. Miro qué cambió hace poco; si coincide con un despliegue, lo revierto primero y busco la causa después. Si no, sigo el camino de una petición: pods, logs, Service, red. Y aviso pronto en qué estoy, aunque todavía no tenga la causa.

</details>

<details>
<summary>Un pod está en CrashLoopBackOff. ¿Qué haces?</summary>

Leo `logs --previous`, porque el contenedor actual puede no haber escrito nada. Después miro Last State y el Exit Code en `describe`. Con 137 y OOMKilled es memoria; con un error del programa, suele ser configuración. Si los logs están limpios, sospecho de la livenessProbe. CrashLoopBackOff no es la causa: es Kubernetes esperando cada vez más entre reintentos.

</details>

<details>
<summary>Los pods están Running y listos, pero el Service no responde. ¿Por dónde sigues?</summary>

Miro los endpointslices. Vacíos: el selector no calza con las etiquetas. Con direcciones: comparo el targetPort con el puerto real. Si también calza, pruebo desde un pod y reviso las NetworkPolicy.

</details>

<details>
<summary>¿En qué se diferencian "bad address" y "Connection refused"?</summary>

En "bad address" ni siquiera se encontró la IP: es el nombre o el DNS. En "Connection refused" la IP se encontró y algo respondió que no: nadie escucha en ese puerto, el Service no tiene destinos o una política lo rechaza.

</details>

<details>
<summary>¿Cómo distingues si falla el DNS o un solo nombre?</summary>

Pruebo otro nombre desde el mismo pod, por ejemplo con `nslookup kubernetes.default.svc.cluster.local`. Si falla también, es el DNS o el permiso para llegar a él. Si funciona, el problema es ese nombre: el servicio o el namespace están mal escritos.

</details>

<details>
<summary>La imagen no tiene shell ni curl. ¿Cómo investigas desde adentro?</summary>

Con `kubectl debug -it POD --image=busybox:1.38.0 --target=CONTENEDOR --profile=restricted`. Agrega un contenedor temporal que comparte la red y los procesos del pod, sin reiniciarlo. Así no hace falta meter herramientas en la imagen de producción.

</details>

<details>
<summary>Encontraste la causa y ya funciona. ¿Terminaste?</summary>

No. Llevo el arreglo a Git, porque un cambio a mano se pierde en el siguiente despliegue. Reviso por qué no nos avisó una alerta, y escribo qué pasó y qué lo habría evitado, sin buscar culpables.

</details>

## Ejercicio opcional

**Situación:** tienes una prueba técnica mañana. Abre un caso con dos fallas:

```bash
make caso CUANTOS=2
```

**Tu tarea:** resuélvelo en menos de 15 minutos y con una pista como máximo. Antes de cada comando, di en voz alta qué esperas ver y qué descartarías con el resultado.

Está bien resuelto si `make comprobar` dice RESUELTO.

<details>
<summary>Ver una forma de encararlo</summary>

Con dos fallas, arreglar la primera no hace que la carta cargue. No deshagas ese arreglo: mira si **el error cambió**. Si cambió, avanzaste.

1. Pide la carta y anota el error exacto.
2. Mira los pods. Arregla primero los que no estén `1/1`, porque pueden tapar otra falla.
3. Con todos sanos, lee los logs de web y luego los de menu.
4. Tras cada arreglo, vuelve al paso 1.

Un registro breve ayuda mucho, también en una entrevista:

```text
10:02  carta: 502
10:03  menu 0/2, sin pods. Eventos: exceeded quota
10:05  cuota corregida, menu 2/2. Carta sigue en 502
10:06  log de web: antes "refused", ahora "bad address". Es otra falla
```

</details>
