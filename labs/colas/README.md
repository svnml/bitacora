# Colas y DLQ

## Qué es y cuándo usarlo

Una cola guarda trabajo pendiente entre quien lo pide y quien lo hace. Quien envía no espera, y si el consumidor se cae, los mensajes siguen ahí.

La **DLQ** (*dead-letter queue*) es una segunda cola para los mensajes que fallaron demasiadas veces. Así uno defectuoso no se reintenta para siempre, y alguien puede revisarlo.

| Pieza | Qué hace |
|---|---|
| Cola `pedidos` | ElasticMQ, un emulador que habla el protocolo de AWS SQS |
| Consumidor | Programa en Go que cobra los pedidos |
| Valkey | Recuerda qué pedidos ya se cobraron, para no cobrar dos veces |
| Cola `pedidos-dlq` | Los que agotaron sus 3 intentos |

El camino de un mensaje:

1. Un consumidor lo recibe. No se borra; queda oculto para los demás durante 10 segundos.
2. Si termina bien, el consumidor lo borra.
3. Si falla o el consumidor muere, vuelve a ser visible y otro lo intenta.
4. Al tercer intento fallido, la cola lo mueve a la DLQ.

De los pasos 2 y 3 sale la regla más importante: **un mensaje puede llegar más de una vez**. El consumidor tiene que ser idempotente, es decir, procesar dos veces lo mismo debe dar igual que hacerlo una.

| Si necesitas | Usa |
|---|---|
| Que algo se haga después, una vez por mensaje | Una cola, como SQS |
| Que varios sistemas reaccionen al mismo evento | SNS con una cola por sistema |
| Guardar el historial y volver a leerlo | Kafka o Kinesis |
| La respuesta de inmediato | Una llamada HTTP normal |

El código usa arquitectura hexagonal:

| Carpeta | Qué contiene | Qué conoce |
|---|---|---|
| `dominio` | Qué es un pedido válido | Nada más |
| `aplicacion` | Cuándo cobrar, reintentar o descartar | Solo el dominio e interfaces |
| `adaptadores` | SQS y Valkey | La tecnología |

## Cómo ejecutarlo

```bash
make arriba                 # si el clúster no existe
make desplegar LAB=colas
```

Envía pedidos y mira el resultado:

```bash
make cola ORDEN="enviar pedido 5"
make cola ORDEN=estado
```

```text
cola       0 esperando, 0 en proceso
dlq        0
cobrados   5
de más     []
```

`de más` muestra los pedidos cobrados más de una vez. Siempre debería estar vacío.

| Orden | Qué hace |
|---|---|
| `enviar pedido 5` | Cinco pedidos válidos |
| `enviar repetido` | El mismo pedido en dos mensajes |
| `enviar defectuoso` | Un pedido con total negativo |
| `devolver` | Manda la DLQ de vuelta a la cola |

Para seguir lo que hacen los consumidores:

```bash
kubectl -n colas logs -f -l app.kubernetes.io/name=consumidor --prefix
```

Las reglas se prueban sin cola ni clúster. Necesitas Go 1.27:

```bash
make probar-colas
```

La cola y Valkey guardan todo en memoria, así que reiniciarlos los vacía:

```bash
kubectl -n colas rollout restart deployment/cola deployment/valkey
```

## Cómo romperlo y diagnosticarlo

El orden que sirve casi siempre:

```bash
make cola ORDEN=estado                                              # ¿dónde están los mensajes?
kubectl -n colas get pods                                           # ¿hay consumidores?
kubectl -n colas logs -l app.kubernetes.io/name=consumidor --prefix # ¿qué dicen?
```

| Ves | Suele ser |
|---|---|
| Muchos esperando, ninguno en proceso | Nadie consume, o no llegan a la cola |
| Muchos esperando y varios en proceso | Faltan consumidores, o se pusieron lentos |
| Crece la DLQ | Datos malos, o una dependencia caída |

Después de cambiar algo, espera a que queden solo dos consumidores en `get pods`. Los antiguos siguen atendiendo hasta 10 segundos después de que el despliegue termina, y pueden tomar tu mensaje de prueba.

### 1. Un mensaje que nunca servirá

```bash
make cola ORDEN="enviar defectuoso"
```

```text
08:09:23 msg="mensaje inválido" intento=1 error="pedido inválido: el total es -1"
08:09:25 msg="mensaje inválido" intento=2 error="pedido inválido: el total es -1"
08:09:29 msg="mensaje inválido" intento=3 error="pedido inválido: el total es -1"
```

Las esperas crecen: 2 y 4 segundos. Tras la última, de 8, pasa a la DLQ y `estado` muestra `dlq 1`.

**Arreglo:** corrige la causa y luego usa `make cola ORDEN=devolver`. Si lo devuelves sin corregir, como aquí, dará la misma vuelta y terminará otra vez en la DLQ.

### 2. Un pedido que llega dos veces

Apaga el registro de pedidos y envía un repetido:

```bash
kubectl -n colas set env deployment/consumidor IDEMPOTENCIA=no
make cola ORDEN="enviar repetido"
make cola ORDEN=estado
```

```text
5mgtn 08:13:35 msg=cobrando pedido=p-CECPJ7 intento=1
npb92 08:13:35 msg=cobrando pedido=p-CECPJ7 intento=1

de más     [p-CECPJ7 x2]
```

Los dos dicen `intento=1`, porque son mensajes distintos con el mismo pedido. Por eso no sirve recordar el id del mensaje.

**Arreglo:** reactiva el registro. El segundo mensaje dirá `duplicado, no se cobra de nuevo`.

```bash
kubectl -n colas set env deployment/consumidor IDEMPOTENCIA-
```

### 3. El consumidor muere a mitad del trabajo

Haz que cada cobro tarde 5 segundos y mata los consumidores mientras trabajan:

```bash
kubectl -n colas set env deployment/consumidor DEMORA=5s
make cola ORDEN="enviar pedido"
kubectl -n colas delete pod -l app.kubernetes.io/name=consumidor --force --grace-period=0
```

```text
bngqs 08:10:20 msg=cobrando pedido=p-CIWNR5 intento=2
bngqs 08:10:25 msg=cobrado pedido=p-CIWNR5 intento=2
```

Nadie reenvió el mensaje. Al vencer sus 10 segundos volvió a ser visible, y un consumidor nuevo lo tomó como `intento=2`.

**Arreglo:** ninguno, así debe funcionar. Vuelve al valor normal con `make desplegar LAB=colas`.

Un despliegue normal es distinto: Kubernetes avisa y el consumidor termina lo que tiene. La primera versión de este lab no lo hacía bien. Al apagarse cortaba la espera de mensajes, y la cola siguió entregando a esa conexión muerta. Un pedido válido gastó así sus intentos y terminó en la DLQ.

### 4. Una dependencia caída llena la DLQ

Apaga Valkey, envía pedidos válidos y espera medio minuto:

```bash
kubectl -n colas scale deployment/valkey --replicas=0
make cola ORDEN="enviar pedido 3"
```

```text
08:16:31 msg="no se pudo consultar el registro" pedido=p-USC22W intento=1 error="dial tcp ...:6379: i/o timeout"
08:16:35 msg="no se pudo consultar el registro" pedido=p-USC22W intento=2 error="dial tcp ...:6379: i/o timeout"
08:16:41 msg="no se pudo consultar el registro" pedido=p-USC22W intento=3 error="dial tcp ...:6379: i/o timeout"

dlq        3
```

Los tres pedidos son válidos, pero agotaron sus intentos. Sin poder consultar el registro, el consumidor prefiere no cobrar antes que cobrar dos veces. Esa es la diferencia con la falla 1: allá el dato está mal, aquí el dato está bien y falla el entorno.

**Arreglo:** recupera la dependencia y, recién entonces, devuelve los mensajes. Los tres se cobran una vez.

```bash
kubectl -n colas scale deployment/valkey --replicas=1
kubectl -n colas rollout status deployment/valkey
make cola ORDEN=devolver
```

Si esto pasa seguido, sube `maxReceiveCount` para resistir cortes más largos.

### 5. Un cobro más lento que su plazo

```bash
kubectl -n colas set env deployment/consumidor DEMORA=12s
make cola ORDEN="enviar pedido"
```

```text
25lbs 08:13:48 msg=cobrando pedido=p-7PQUDY intento=1
xhmdw 08:13:58 msg=cobrando pedido=p-7PQUDY intento=2
25lbs 08:14:00 msg=cobrado pedido=p-7PQUDY intento=1
25lbs 08:14:00 msg="no se pudo borrar; llegará de nuevo" error="... ReceiptHandleIsInvalid ..."
xhmdw 08:14:10 msg=cobrado pedido=p-7PQUDY intento=2

de más     [p-7PQUDY x2]
```

A los 10 segundos la cola supuso que el primer consumidor había muerto y entregó el mensaje a otro. El reclamo en Valkey dura lo mismo, así que tampoco lo detuvo. `ReceiptHandleIsInvalid` es la pista: el recibo venció porque el mensaje ya se entregó de nuevo.

**Arreglo:** es el ejercicio opcional.

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Para qué sirve una DLQ?</summary>

Aparta los mensajes que fallaron varias veces, para que no se reintenten sin fin ni ocupen a los consumidores. Conserva el mensaje para investigarlo y devolverlo después. Solo es útil si alguien la mira, así que necesita una alerta cuando tiene al menos un mensaje.

</details>

<details>
<summary>¿Qué pasa si un mensaje llega dos veces?</summary>

SQS estándar garantiza al menos una entrega, así que hay que contar con ello. El consumidor debe ser idempotente. Antes de actuar, reclama un identificador del negocio, como el id del pedido, con una operación atómica. Si ya está terminado, borra el mensaje sin repetir el efecto.

</details>

<details>
<summary>¿Una cola FIFO evita tener que ser idempotente?</summary>

No. SQS FIFO descarta envíos repetidos durante 5 minutos y mantiene el orden dentro de cada grupo. Pero si el consumidor cobra y muere antes de borrar, el mensaje vuelve y el cobro se repite. El efecto ocurre fuera de la cola, y la cola no puede protegerlo.

</details>

<details>
<summary>¿Cómo eliges el visibility timeout?</summary>

Debe superar con holgura lo que tarda el trabajo más lento. Si es corto, otro consumidor lo toma mientras el primero sigue trabajando. Si es muy largo, un mensaje cuyo consumidor murió tarda en volver. Cuando la duración varía mucho, se deja corto y el consumidor lo va extendiendo mientras trabaja.

</details>

<details>
<summary>¿Qué ocurre si el proceso muere justo después de cobrar y antes de anotarlo?</summary>

El reclamo vence, el mensaje vuelve y se cobra otra vez. Ningún registro separado cierra del todo ese hueco. Si el efecto vive en mi base de datos, guardo el efecto y la marca en la misma transacción. Si es un servicio externo, le envío el id del pedido como clave de idempotencia para que descarte la repetición.

</details>

<details>
<summary>¿Con qué métrica escalas los consumidores?</summary>

Con la cola, no con la CPU: un consumidor que espera a otro servicio casi no usa CPU aunque esté atrasado. Uso los mensajes pendientes por consumidor o la edad del más antiguo. En Kubernetes se hace con KEDA. Antes reviso que la dependencia aguante más consumidores a la vez.

</details>

<details>
<summary>¿Qué ganaste con la arquitectura hexagonal en este servicio?</summary>

Las reglas de reintento e idempotencia se prueban en milisegundos, sin cola ni clúster. Pasar del emulador a AWS es solo configuración, y cambiar de cola sería escribir otro adaptador. El costo son más archivos e interfaces; para un script de un solo uso no lo haría.

</details>

## Ejercicio opcional

**Situación:** el medio de pago se puso lento y cada cobro tarda 12 segundos. Con la falla 5 viste que eso cobra dos veces.

**Tu tarea:** cambia los manifiestos, sin tocar el código en Go, para que con `DEMORA=12s` cada pedido se cobre una sola vez.

Está bien resuelta si, unos 30 segundos después de `make cola ORDEN="enviar pedido"`, `estado` muestra la cola en cero y `de más` vacío. Piensa también qué pasa si llega un despliegue en medio de un cobro.

<details>
<summary>Ver solución</summary>

El plazo de la cola y el del reclamo deben superar lo que tarda el cobro. En `cola.yaml`:

```yaml
defaultVisibilityTimeout = 30 seconds
```

En `consumidor.yaml`:

```yaml
            - name: PLAZO
              value: 30s
            - name: DEMORA
              value: 12s
```

Aplica y reinicia la cola:

```bash
make desplegar LAB=colas
kubectl -n colas rollout restart deployment/cola deployment/valkey
```

El reinicio es la trampa. ElasticMQ lee su archivo al arrancar, y un ConfigMap montado con `subPath` ni siquiera se actualiza dentro del pod. Sin reiniciar, el plazo sigue en 10 segundos. Reiniciar aquí borra los mensajes; en AWS el cambio se aplica sin perder nada.

Un despliegue en medio del cobro no lo corta: en el peor caso el consumidor espera 10 segundos un mensaje y tarda 12 en cobrarlo, menos que los 30 de `terminationGracePeriodSeconds`. Si el cobro pudiera tardar más de 20, también habría que subir ese valor.

El costo de un plazo más largo es que, si un consumidor muere, su mensaje tarda 30 segundos en volver.

</details>
