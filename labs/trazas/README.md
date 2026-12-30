# Logs y trazas

## Qué es y cuándo usarlo

Una compra pasa por la taquilla, la API y la base. Si tarda dos segundos, ¿quién fue? Cada herramienta responde una parte:

| | Responde | Aquí |
|---|---|---|
| **Métricas** | ¿Pasa algo? ¿Desde cuándo? | Prometheus, en el lab de Observabilidad |
| **Trazas** | ¿Dónde se fue el tiempo? | Tempo |
| **Logs** | ¿Qué pasó exactamente? | Loki |

Una **traza** es el recorrido de una petición. Está hecha de **tramos** (en inglés, *spans*): cada uno tiene un inicio, una duración y un padre, que es quien lo llamó.

Las piezas de este lab:

| Pieza | Qué hace |
|---|---|
| `taquilla` | Recibe la compra y llama a la API del lab anterior |
| OpenTelemetry | La biblioteca que crea los tramos, dentro de los programas |
| `recolector` | Uno por nodo. Lee los logs del disco y recibe las trazas |
| Loki y Tempo | Guardan. Grafana los muestra |

Lo que une todo es un número, el `trace_id`. Viaja entre programas en la cabecera `traceparent`, y cada línea de log lo lleva.

**Cuándo no hace falta.** Con un solo programa y una base, buenos logs y métricas suelen bastar. Las trazas se pagan solas cuando una petición cruza varios servicios.

## Cómo ejecutarlo

```bash
make arriba                 # si el clúster no existe
make desplegar LAB=trazas   # despliega también API y Observabilidad
```

**Memoria.** Con 4 GB para Docker, todos los labs a la vez no caben: el clúster empieza a leer del disco sin parar y deja de responder. Duerme los que no estés usando. No se borra nada:

```bash
make dormir LAB=gitops      # apaga sus pods
make despertar LAB=gitops   # vuelven los mismos
```

Haz una compra y mira su recorrido:

```bash
make api ORDEN="carga comprar 1 2"
```

```text
    1  201 Created
en 70ms; la más lenta, 65ms
traza de la más lenta: adaa31a36f5b7cc1801328c87d7c1f96
```

```bash
make traza ID=adaa31a36f5b7cc1801328c87d7c1f96     # usa el tuyo
```

```text
taquilla POST /comprar/:funcion              36 ms  ██████████████████████████████
taquilla   GET                               23 ms  ███████████████████
api          GET /v1/funciones/:id           13 ms          ███████████
api            pool.acquire                 1.0 ms           █
api            query SELECT                  11 ms            █████████
taquilla   POST                              12 ms                     ██████████
api          POST /v1/funciones/:id/reservas 12 ms                     ██████████
...
```

Se lee de arriba abajo: lo que está más adentro fue llamado por lo de arriba. `pool.acquire` es la espera por una conexión libre a la base.

Ahora los logs de esa misma compra, de los dos programas:

```bash
make registros Q='{service_name=~"api|taquilla"} | trace_id="adaa31a36f5b7cc1801328c87d7c1f96"'
```

Y para buscar sin tener un id:

```bash
make buscar-trazas Q='{ duration > 500ms }'
make buscar-trazas Q='{ status = error }'
make registros Q='{service_name="api"} |= "ERROR"'
```

**En Grafana:** `make abrir LAB=observabilidad`, entra a http://localhost:3000/explore y elige Tempo o Loki. Al abrir una línea de log aparece **Ver la traza**, y en la traza, **Related logs**.

Para quitarlo:

```bash
kubectl delete namespace trazas
kubectl -n entradas delete deployment/taquilla service/taquilla configmap/trazas
```

## Cómo romperlo y diagnosticarlo

Las dos primeras fallas se ven iguales desde afuera: una compra que tarda casi un segundo. Solo la traza las distingue.

### 1. Una compra lenta: la consulta espera

Alguien toma la fila de la función 2 y demora en soltarla:

```bash
kubectl -n entradas exec postgres-0 -- psql -U entradas -qc \
  "begin; update funciones set pelicula=pelicula where id=2; select pg_sleep(1.5); commit" &
sleep 0.6; make api ORDEN="carga comprar 1 2"
```

```text
taquilla POST /comprar/:funcion              842 ms  ██████████████████████████████
api          POST /v1/funciones/:id/reservas 832 ms  ██████████████████████████████
api            pool.acquire                  0.0 ms  █
api            query INSERT                  6.1 ms  █
api            query UPDATE                  806 ms  █████████████████████████████
api            query COMMIT                   18 ms                               █
```

El UPDATE cambia una sola fila por su clave primaria. Eso no puede tardar 806 ms trabajando: **está esperando**. Una traza dice qué consulta fue, no por qué. Para eso, `pg_stat_activity` y `pg_blocking_pids`, como en el lab de la API.

**Arreglo:** transacciones cortas, y nunca una llamada a otro servicio con una transacción abierta.

### 2. La misma lentitud, otra causa: faltan conexiones

Ahora la fila tomada es la de la función **1**, 40 clientes la quieren, y tú compras la **2**:

```bash
kubectl -n entradas exec postgres-0 -- psql -U entradas -qc \
  "begin; update funciones set pelicula=pelicula where id=1; select pg_sleep(4); commit" &
sleep 0.5; make api ORDEN="carga comprar 40 1" &
sleep 0.9; make api ORDEN="carga comprar 1 2"
```

```text
taquilla POST /comprar/:funcion              888 ms  ██████████████████████████████
api          GET /v1/funciones/:id           876 ms  ██████████████████████████████
api            pool.acquire                  871 ms  █████████████████████████████
api            query SELECT                  4.5 ms                               █
```

La consulta tardó 4,5 ms. Un log que mida solo la consulta diría que la base está perfecta, y quien mire solo la API diría que está lenta. Las conexiones las tenían los otros 40.

**Arreglo:** buscar a quien las retiene. Más conexiones solo lo demoran.

### 3. La traza se corta en dos

```bash
kubectl -n entradas set env deployment/taquilla PROPAGAR=no
kubectl -n entradas rollout status deployment/taquilla
make api ORDEN="carga comprar 1 2"
```

```text
taquilla POST /comprar/:funcion               15 ms  ██████████████████████████████
taquilla   GET                               2.8 ms  ██████
taquilla   POST                               12 ms       ████████████████████████
```

Falta la API, y sin embargo respondió. Sus logs existen, con **otro** `trace_id`. La taquilla no mandó la cabecera `traceparent`, así que la API creyó que empezaba algo nuevo.

En la vida real pasa cuando un servicio usa un cliente HTTP sin instrumentar, cuando se pierde el contexto en el código, o cuando hay una cola en medio y nadie copia la cabecera al mensaje.

```bash
kubectl -n entradas set env deployment/taquilla PROPAGAR-
```

### 4. Se apaga el recolector

```bash
kubectl -n trazas patch daemonset recolector \
  -p '{"spec":{"template":{"spec":{"nodeSelector":{"apagado":"si"}}}}}'
make api ORDEN="carga comprar 1 2"      # 201 en 20 ms: nadie se entera
```

Enciéndelo y busca esa compra:

```bash
kubectl -n trazas patch daemonset recolector --type=json \
  -p '[{"op":"remove","path":"/spec/template/spec/nodeSelector"}]'
```

| | Qué pasó |
|---|---|
| La compra | Bien. Enviar trazas va por separado |
| Los logs | Llegan todos. Esperaban en el disco del nodo |
| La traza | `Esa traza no está`. Solo vivía en la memoria |

Por eso los logs se escriben en la salida normal y los lee otro, en vez de enviarlos por la red desde el programa.

**Ojo:** que no haya errores en Grafana no significa que no haya errores. Vigila también al recolector.

### 5. Una etiqueta de más detiene a Loki

Parece buena idea: si buscas siempre por `trace_id`, que sea etiqueta. En `loki.yml`:

```yaml
default_resource_attributes_as_index_labels: [service.name, k8s.namespace.name, trace_id]
```

Y al final de `operators`, en `recolector.yml`:

```yaml
      - type: copy
        if: attributes.trace_id != nil
        from: attributes.trace_id
        to: resource["trace_id"]
```

```bash
make desplegar LAB=trazas
make api ORDEN="carga leer 2s"
kubectl -n trazas logs daemonset/recolector --all-pods --tail=20 | grep limit
```

```text
HTTP Status Code 429, Message=maximum active stream limit exceeded when trying to
create stream {service_name="api", trace_id="d2d04f7be4428dba2b2f4b5508769f62"},
reduce the number of active streams (reduce labels or reduce label values)
```

Cada valor distinto abre un grupo nuevo. En dos segundos hubo 771 peticiones, y el límite aquí es 50: **Loki rechaza todos los logs que siguen**, no solo esos.

**Arreglo:** etiquetas con pocos valores, como servicio o ambiente. Lo demás se filtra: `{service_name="api"} | trace_id="..."`. Deshaz los dos cambios y despliega de nuevo.

### 6. El log tiene un id, y la traza no existe

Guardar todo es caro, así que se guarda una parte. Con el 10 %:

```bash
kubectl -n entradas patch configmap trazas -p '{"data":{"OTEL_TRACES_SAMPLER_ARG":"0.1"}}'
kubectl -n entradas rollout restart deployment/taquilla
kubectl -n entradas rollout status deployment/taquilla
make api ORDEN="carga comprar 40 3"
```

De las 40 compras quedaron 40 logs y **6 trazas**. La más lenta, justo la que interesa, no estaba.

Se decide al empezar, cuando todavía no se sabe si la petición será lenta o fallará. La alternativa es decidir al final (*tail sampling*): el recolector junta la traza completa y guarda las que tuvieron errores o tardaron mucho. Cuesta memoria, y todos los tramos de una traza deben llegar al mismo recolector.

```bash
kubectl apply -f labs/trazas/manifests/conexion.yaml
kubectl -n entradas rollout restart deployment/taquilla
```

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿En qué se diferencian métricas, logs y trazas?</summary>

Las métricas son números agregados: baratas, sirven para alertar y ver tendencias. Las trazas muestran el recorrido de una petición y dónde se fue el tiempo. Los logs dan el detalle de un hecho. El camino normal es ese: la métrica avisa, la traza ubica, el log explica.

</details>

<details>
<summary>¿Cómo sabe el segundo servicio que es parte de la misma traza?</summary>

Por la cabecera `traceparent`, un estándar del W3C. Lleva el id de la traza, el del tramo que llama y si se está guardando. Quien recibe la petición crea su tramo como hijo de ese. En una cola, la cabecera va en los atributos del mensaje.

</details>

<details>
<summary>¿Qué es OpenTelemetry y qué no es?</summary>

Es un estándar con bibliotecas para producir trazas, métricas y logs, un protocolo para enviarlos (OTLP) y un recolector. No guarda ni muestra nada: para eso están Tempo, Jaeger, Datadog u otros. Lo que ganas es poder cambiar de proveedor sin tocar los programas.

</details>

<details>
<summary>¿Para qué un recolector, si el programa puede enviar directo?</summary>

El programa entrega rápido y se olvida. El recolector agrupa, reintenta, borra datos sensibles, decide qué guardar y conoce las credenciales del destino. Y al cambiar de herramienta, se cambia en un solo lugar.

</details>

<details>
<summary>¿Qué es la cardinalidad y por qué importa?</summary>

La cantidad de valores distintos de una etiqueta. En Prometheus y Loki, cada combinación es una serie que ocupa memoria. Usuario, id de pedido o de traza no van como etiquetas. Las trazas sí aceptan esos datos como atributos, porque no se indexan así.

</details>

<details>
<summary>¿Head sampling o tail sampling?</summary>

Head decide al comenzar: es simple y barato, y puede perder justo la petición que falló. Tail decide cuando la traza terminó, y permite guardar todos los errores y las lentas, con más memoria y más piezas. Es común combinar los dos: todos los errores, y una muestra pequeña de lo normal.

</details>

<details>
<summary>¿En qué se diferencia Loki de Elasticsearch?</summary>

Elasticsearch indexa el contenido completo: busca rápido cualquier palabra, y cuesta más disco y memoria. Loki indexa solo las etiquetas y revisa el texto al consultar: mucho más barato, y necesita que acotes por servicio y por hora.

</details>

<details>
<summary>¿Qué no debe ir en un log ni en un tramo?</summary>

Claves, tokens, datos de tarjetas ni datos personales. Aquí la consulta SQL se guarda con `$1` y `$2`, sin los valores, y el log no lleva el nombre del cliente. Lo que se escribe en un log se copia a muchos lugares, y borrarlo después es muy difícil.

</details>

<details>
<summary>Una petición tarda dos segundos. ¿Cómo la investigas?</summary>

Miro si son todas o algunas, y desde cuándo, con métricas. Abro la traza de una lenta y busco el tramo con más tiempo **propio**, sin contar a sus hijos. La comparo con una normal. Si es una consulta, veo si trabaja o espera. Si hay un hueco sin tramos, falta instrumentar ahí o el programa estaba detenido, por ejemplo por límite de CPU.

</details>

## Ejercicio opcional

**Situación:** `GET /cartelera` responde en 27 ms, y a nadie le preocupa. El cine va a pasar de 3 funciones a 300.

**Tu tarea:** mira su traza, explica qué pasaría con 300, y arréglalo en `taquilla.go`.

```bash
kubectl -n entradas port-forward deployment/taquilla 8084:8080    # déjalo corriendo
curl -si localhost:8084/cartelera | grep -i x-traza
```

Está bien resuelto si:
- La traza tiene una sola petición a la API, sin importar cuántas funciones haya.
- La respuesta sigue trayendo todas las funciones con sus asientos libres.
- Una prueba falla si alguien vuelve al código anterior.

<details>
<summary>Ver solución</summary>

La traza tiene forma de escalera: pide la lista, y después cada función por separado, una tras otra. Es el problema **N+1**. Cada petición tarda menos de 3 ms, así que ninguna parece culpable, pero 300 seguidas son casi un segundo.

La lista ya traía todos los datos:

```go
// cartelera pasa la lista tal cual: ya trae todos los datos.
func (t taquilla) cartelera(c *gin.Context) {
	codigo, cuerpo, err := t.pedir(c.Request.Context(), http.MethodGet, "/v1/funciones", nil)
	responder(c, codigo, cuerpo, err)
}
```

Quita también `encoding/json` de los `import`, que queda sin uso.

En `taquilla_test.go`, la API falsa ya anota cada petición que recibe:

```go
func TestCartelera(t *testing.T) {
	w, llamadas, _ := probar(t, "GET", "/cartelera", 200)
	if w.Code != 200 || len(llamadas) != 1 || !strings.Contains(w.Body.String(), `"funciones":[`) {
		t.Fatal(w.Code, len(llamadas), w.Body.String())
	}
}
```

La API entrega 20 funciones por página, así que con 300 harían falta también `?limite=100` y seguir el campo `siguiente`: tres peticiones, no 301. Si la lista no trajera los datos, la salida sería una dirección que acepte varios ids a la vez. Pedirlas en paralelo se ve mejor en la traza, y le traslada el golpe a la base.

</details>
