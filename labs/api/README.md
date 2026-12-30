# API en Go

## Qué es y cuándo usarlo

Una API que vende entradas de cine, escrita en Go con Gin y con PostgreSQL detrás. Es chica a propósito: lo difícil de una API no es responder JSON, sino **hacer lo correcto cuando algo se repite, se cruza o se cae**.

| Petición | Qué hace |
|---|---|
| `GET /v1/funciones` | Cartelera, por páginas |
| `GET /v1/funciones/:id` | Una función |
| `POST /v1/funciones/:id/reservas` | Reserva asientos. Pide token |
| `GET /salud`, `/listo`, `/metrics` | Para Kubernetes y Prometheus |

El código tiene tres partes. Las flechas van en un solo sentido: `web` y `postgres` conocen al `dominio`, y el dominio no conoce a nadie.

| Carpeta | Qué sabe |
|---|---|
| `dominio` | Las reglas: cuántos asientos, qué errores existen |
| `web` | HTTP y Gin |
| `postgres` | SQL |

**Gin o la biblioteca estándar.** Desde Go 1.22, `net/http` entiende `GET /funciones/{id}`, y para una API chica alcanza. Gin suma grupos de rutas, intermedios y lectura de JSON con menos código.

**Go o FastAPI.** Go usa menos memoria y aprovecha varios núcleos en un solo proceso; estos pods están limitados a 64 MB. FastAPI se escribe más rápido, genera la documentación solo y tiene cerca todo lo de datos e IA. Si la demora está en la base, cambiar de lenguaje casi no se nota.

## Cómo ejecutarlo

```bash
make arriba              # si el clúster no existe
make desplegar LAB=api
make abrir LAB=api       # http://localhost:8083, déjalo corriendo
```

En otra terminal:

```bash
TOKEN=$(make -s clave-api)
API=http://localhost:8083/v1/funciones

curl -s "$API?limite=2"
curl -s $API/2/reservas -H "Authorization: Bearer $TOKEN" -d '{"cliente":"ana","asientos":2}'
```

```text
{"id":"01a2c920-664f-7095-b839-63f1f8d6f443","funcion_id":2,"cliente":"ana","asientos":2,...}
```

Prueba también lo que está mal, y fíjate en el código:

| Cambia | Código | Significa |
|---|---|---|
| `"asiento": 2` | 400 | No se entiende lo que mandaste |
| Sin `Authorization` | 401 | No sé quién eres |
| La función 99 | 404 | No existe |
| Más asientos que los libres | 409 | Es válido, pero choca con la situación actual |
| `"asientos": 0` | 422 | Se entiende, pero no tiene sentido |

Las pruebas no necesitan el clúster. Necesitan Go 1.27, y levantan un PostgreSQL temporal, porque la concurrencia no se puede probar con una base falsa:

```bash
make probar-api
```

Para quitarlo, incluida la base:

```bash
kubectl delete namespace entradas
```

## Cómo romperlo y diagnosticarlo

`make api` lanza muchas peticiones a la vez desde un pod aparte, y cuenta las respuestas. Estos comandos se repiten:

```bash
kubectl -n entradas logs -l app.kubernetes.io/name=api --tail=20
kubectl -n entradas exec postgres-0 -- psql -U entradas -c "select * from pg_stat_activity"
```

Para dejar la cartelera como al principio:

```bash
kubectl -n entradas exec postgres-0 -- psql -U entradas \
  -c "delete from reservas; update funciones set libres = cupo"
```

### 1. Se venden más entradas que asientos

Primero, como debe ser. La función 1 tiene 20 asientos y la piden 60 clientes a la vez:

```bash
make api ORDEN="carga reservar 60 1"
```

```text
   20  201 Created
   40  409 Conflict
```

Ahora con la versión que lee el cupo y después lo escribe. Vacía la cartelera y repite:

```bash
kubectl -n entradas set env deployment/api CONTROL_CUPO=no
kubectl -n entradas rollout status deployment/api
make api ORDEN="carga reservar 60 1"
```

```text
   60  201 Created
```

```bash
kubectl -n entradas exec postgres-0 -- psql -U entradas -c "select cupo, libres,
  (select sum(asientos) from reservas where funcion_id = 1) vendidos from funciones where id = 1"
```

```text
 cupo | libres | vendidos
   20 |     18 |       60
```

Sesenta entradas para veinte asientos, y la base cree que quedan 18. Ningún error en los logs, y con una petición a la vez funciona perfecto: por eso llega a producción.

Todos leyeron "20" casi al mismo tiempo, y cada uno escribió su propia resta encima de la del otro. El `CHECK` de la tabla no ayuda, porque 18 es un valor permitido.

**Arreglo:** comprobar y restar en una sola instrucción, `UPDATE ... SET libres = libres - 1 WHERE libres >= 1`, y mirar si cambió alguna fila.

```bash
kubectl -n entradas set env deployment/api CONTROL_CUPO-
```

### 2. Un reintento compra dos veces

El cliente compra, se corta la conexión antes de la respuesta, y vuelve a mandar lo mismo:

```bash
for i in 1 2; do curl -s -w ' %{http_code}\n' $API/2/reservas \
  -H "Authorization: Bearer $TOKEN" -d '{"cliente":"ana","asientos":2}'; done
```

Salen dos reservas con id distinto, las dos con 201. Para la API son dos compras.

**Arreglo:** que el cliente ponga un nombre a la compra, y lo repita al reintentar:

```bash
for i in 1 2; do curl -s -w ' %{http_code}\n' $API/2/reservas -H "Idempotency-Key: compra-1" \
  -H "Authorization: Bearer $TOKEN" -d '{"cliente":"ana","asientos":2}'; done
```

```text
{"id":"01a2c920-666c-7586-9c21-bbb6613c66d5",...} 201
{"id":"01a2c920-666c-7586-9c21-bbb6613c66d5",...} 200
```

El mismo id. Con la misma clave y otros datos responde 422, en vez de elegir por su cuenta.

### 3. Una fila trabada detiene la API

Alguien abre una transacción, toca la función 1 y no la cierra. Mientras tanto llegan 40 reservas, y otros clientes solo miran la cartelera. Primero, sin un plazo razonable:

```bash
kubectl -n entradas set env deployment/api PLAZO=30s
kubectl -n entradas rollout status deployment/api

kubectl -n entradas exec postgres-0 -- psql -U entradas -c "begin;
  update funciones set pelicula = pelicula where id = 1; select pg_sleep(10); commit" &
make api ORDEN="carga leer 7s" &
sleep 1; make api ORDEN="carga reservar 40 1"
```

| | Con plazo de 30 s | Con plazo de 2 s |
|---|---|---|
| Reservas | 40 sin respuesta en 5 s | 40 con 503, a los 2 s |
| Lecturas bien | 772 | 2086 |
| Lectura más lenta | más de 5 s, sin respuesta | 2 s |

Leer la cartelera no necesita esa fila. Se detuvo porque las reservas en espera ocuparon todas las conexiones, 5 por pod, y no quedaba ninguna para leer.

Encuentra al culpable:

```bash
kubectl -n entradas exec postgres-0 -- psql -U entradas -c "select pid, now() - xact_start lleva,
  pg_blocking_pids(pid) lo_bloquea, left(query, 40) from pg_stat_activity where xact_start is not null"
```

El que lleva más tiempo y no es bloqueado por nadie. Si se puede cortar:

```bash
kubectl -n entradas exec postgres-0 -- psql -U entradas -c "select pg_terminate_backend(PID)"
```

**Arreglo:** un plazo corto en cada petición. No evita el bloqueo, pero libera las conexiones y el resto sigue funcionando. **Subir el número de conexiones solo lo demora.**

```bash
kubectl -n entradas set env deployment/api PLAZO=2s
```

### 4. Se cae la base

```bash
kubectl -n entradas scale statefulset/postgres --replicas=0
kubectl -n entradas get pods -w
```

```text
api-5bf5569bd5-c7l2h   0/1   Running   0
api-5bf5569bd5-cfxjk   0/1   Running   0
```

Mira dos columnas: `0/1`, porque `/listo` revisa la base y falla; y `0` reinicios, porque `/salud` no la revisa. Salieron del Service, y siguen vivos.

```bash
kubectl -n entradas scale statefulset/postgres --replicas=1
```

A los pocos segundos vuelven solos a `1/1`. Si `/salud` revisara la base, Kubernetes habría reiniciado todos los pods, sin arreglar nada y sumando el arranque a la caída.

El costo: con los dos pods fuera, el cliente no recibe un 503 ordenado, sino que se queda sin respuesta. Si parte de la API pudiera funcionar sin la base, convendría no revisarla en `/listo`.

### 5. Cada despliegue pierde peticiones

Quita la pausa de cierre, y despliega mientras hay clientes:

```bash
kubectl -n entradas set env deployment/api PAUSA_CIERRE=0s
kubectl -n entradas rollout status deployment/api

make api ORDEN="carga leer 15s" &
sleep 1; kubectl -n entradas rollout restart deployment/api; wait
```

```text
 2792  200 OK
    1  sin respuesta: EOF
   37  sin respuesta: connection refused
   10  sin respuesta: context deadline exceeded
```

Kubernetes avisa al pod que se apague **al mismo tiempo** que empieza a sacarlo del Service. Por un momento le siguen llegando peticiones, y ya no hay nadie escuchando.

**Arreglo:** al recibir el aviso, seguir atendiendo unos segundos antes de cerrar.

```bash
kubectl -n entradas set env deployment/api PAUSA_CIERRE=5s
```

Con la pausa, el mismo despliegue respondió bien las 6595 peticiones. `terminationGracePeriodSeconds` tiene que ser mayor que la pausa más lo que tarda la petición más larga.

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Qué es la idempotencia y qué métodos HTTP la tienen?</summary>

Que repetir la petición deje todo igual que hacerla una vez. GET, PUT y DELETE deberían serlo; POST no. Para que un POST se pueda reintentar, el cliente manda una clave única y el servidor guarda el resultado con ella, con una restricción UNIQUE en la base.

</details>

<details>
<summary>¿Cómo evitas vender dos veces lo mismo?</summary>

Dejo que decida la base. Lo más simple es un UPDATE con la condición adentro, y revisar cuántas filas cambió. Si la decisión es más compleja, `SELECT ... FOR UPDATE` para tomar la fila, o una columna de versión que se compara al escribir. Un candado en la memoria de la API no sirve con más de un pod.

</details>

<details>
<summary>¿Cuándo usas 400, 401, 403, 404, 409 y 422?</summary>

400, no entiendo lo que mandaste. 401, no sé quién eres. 403, sé quién eres y no puedes. 404, no existe, o no quiero decirte que existe. 409, choca con el estado actual. 422, se entiende pero no cumple una regla. Lo importante es ser consistente, y que 4xx sea culpa del cliente y 5xx del servidor, porque de eso dependen las alertas y los reintentos.

</details>

<details>
<summary>¿Para qué sirve context.Context?</summary>

Lleva el plazo y la cancelación desde la petición hasta la última función. Si el cliente se va o vence el plazo, la consulta a la base se cancela y suelta su conexión. Se pasa siempre como primer parámetro, y no se guarda en una estructura.

</details>

<details>
<summary>¿Cómo atiende Go muchas peticiones a la vez?</summary>

Cada conexión tiene su goroutine, que parte con unos pocos KB. Mientras espera a la red o a la base, no ocupa un hilo del sistema. El límite real suele estar en otra parte, como las conexiones a la base. Y como los manejadores corren a la vez, todo lo que comparten debe estar protegido.

</details>

<details>
<summary>¿Cuántas conexiones a la base le pones a cada pod?</summary>

Pocas. El total, contando el máximo de pods del autoescalado y el despliegue en curso, tiene que caber en `max_connections` con espacio de sobra. Más conexiones que las que la base puede trabajar a la vez la hacen más lenta. Con muchos pods, PgBouncer en medio.

</details>

<details>
<summary>¿Paginación con OFFSET o con cursor?</summary>

Con cursor: "los que siguen después de este id". Usa el índice y tarda lo mismo en la página 1 que en la 1000, y no se corre si alguien inserta. A cambio, no se puede saltar a una página cualquiera. OFFSET sirve para listas chicas.

</details>

<details>
<summary>¿Cómo cambias una API que ya tiene clientes?</summary>

Agregar un campo a la respuesta no rompe a nadie; quitar o renombrar, sí. Si no hay alternativa, publico `/v2`, mantengo las dos, mido quién sigue en la primera y aviso una fecha. En la base, lo mismo: primero agregar, después migrar, y borrar en un despliegue posterior.

</details>

<details>
<summary>¿Qué pruebas con una base falsa y qué con una real?</summary>

Con una falsa, HTTP: códigos, validación, token, formato de errores. Corren en milisegundos. Con PostgreSQL de verdad, lo que depende de él: SQL, transacciones, restricciones y concurrencia. Una base falsa nunca habría mostrado la venta de más.

</details>

## Ejercicio opcional

**Situación:** los clientes quieren cancelar. Falta `DELETE /v1/reservas/:id`, que borra la reserva y devuelve los asientos.

**Tu tarea:** agrégalo. Cuidado con dos cosas: que cancelar dos veces a la vez no devuelva los asientos dos veces, y lo que pasa con un id que no es un UUID.

Está bien resuelto si:
- La primera vez responde 204, y la segunda 404.
- `/v1/reservas/abc` responde 404, no 500.
- Una prueba con 20 cancelaciones simultáneas de la misma reserva deja los asientos libres en su número original.

<details>
<summary>Ver solución</summary>

En `dominio/reserva.go`, dentro de `Repositorio`:

```go
// Cancelar borra la reserva y devuelve sus asientos.
Cancelar(ctx context.Context, id string) error
```

En `web/rutas.go`:

```go
v1.DELETE("/reservas/:id", exigirToken(cfg.Token), a.cancelar)
```

En `web/manejadores.go`:

```go
func (a api) cancelar(c *gin.Context) {
	if err := a.repo.Cancelar(c.Request.Context(), c.Param("id")); err != nil {
		fallar(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
```

En `postgres/repositorio.go`:

```go
func (r Repositorio) Cancelar(ctx context.Context, id string) error {
	fila, err := r.Pool.Exec(ctx, `WITH borrada AS (
			DELETE FROM reservas WHERE id = $1 RETURNING funcion_id, asientos)
		UPDATE funciones f SET libres = libres + b.asientos
		FROM borrada b WHERE f.id = b.funcion_id`, id)
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == "22P02" { // No es un UUID.
		return fmt.Errorf("la reserva %w", dominio.ErrNoExiste)
	}
	if err == nil && fila.RowsAffected() == 0 {
		return fmt.Errorf("la reserva %w", dominio.ErrNoExiste)
	}
	return traducir(err)
}
```

Solo una petición logra borrar la fila, y solo esa devuelve los asientos. Con un SELECT antes del DELETE volverías a la falla 1.

Agrega también `Cancelar` al `repoFalso` de las pruebas, o no compila. Para verlo en el clúster, sube la versión de la imagen en `api.yaml` y `cliente.yaml`, y ejecuta `make desplegar LAB=api`.

En una API con usuarios faltaría lo más importante: comprobar que la reserva es de quien la cancela.

</details>
