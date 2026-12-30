# CI/CD

## Qué es y cuándo usarlo

**CI** (integración continua) prueba cada cambio de forma automática antes de aceptarlo. **CD** (entrega continua) deja lista para usar cada versión que pasó las pruebas.

Este lab usa GitHub Actions. El workflow tiene siete trabajos, y cada uno detecta lo que los anteriores no ven:

| Trabajo | Qué detecta |
|---|---|
| web | Errores de tipos y pruebas rotas |
| colas | Pruebas de Go rotas o vulnerabilidades en la imagen del consumidor |
| api | Lo mismo en la API, probada contra un PostgreSQL real |
| manifiestos | YAML inválido, alertas o workflows mal escritos |
| imagen | Vulnerabilidades graves que ya tienen parche |
| prueba | Que las piezas no funcionen juntas en un clúster |
| publicar | Nada: solo sube la imagen, y solo desde main |

**Hasta dónde llega:** publica una imagen, pero no la instala en tu clúster. GitHub no puede llegar a tu máquina. Lo habitual en ese caso es GitOps: un programa dentro del clúster, como Argo CD, revisa el repositorio y aplica los cambios.

## Cómo ejecutarlo

Todo se puede ejecutar en tu máquina, sin subir nada a GitHub. Las revisiones rápidas:

```bash
make test
make revisar
make construir escanear
```

El workflow completo, con `act`, que imita a GitHub Actions usando Docker:

```bash
make ci-local
make ci-local TRABAJO=manifiestos
```

La primera vez descarga una imagen de 2,3 GB. Se ejecuta como si fuera un pull request, así que **nunca publica**. Trabaja sobre una copia del repositorio y crea un clúster aparte, `bitacora-ci`, que borra al final.

**Lo que act no puede comprobar:** la publicación en el registro, los permisos del token y Dependabot solo existen en GitHub. Esa parte del workflow está revisada con actionlint, pero aún no se ha ejecutado.

Al publicar el repositorio falta un paso manual: en **Settings > Rules**, exigir que los trabajos pasen antes de integrar a main. Sin esa regla, el pipeline avisa, pero no impide nada.

## Cómo romperlo y diagnosticarlo

Las salidas son de este mismo lab, recortadas. Después de cada falla, recupera el archivo con `git restore` y su ruta. Si tienes cambios propios sin guardar en ese archivo, `git restore` los borra.

### 1. Una prueba rota

En `labs/deployment/anotaciones.yaml`, cambia `spec.replicas` por `spec.replica` y ejecuta `make ci-local`.

```text
[ci/manifiestos] Job succeeded
[ci/web]  FAIL  src/labs.test.ts > lab deployment > deployment.yaml tiene spec.replica
[ci/web]  Test Results: 3 failures, 167 passes
[ci/web]  Job failed
```

`manifiestos` terminó bien, porque no depende de `web`. Los trabajos `imagen` y `prueba` ni siquiera empezaron.

**Diagnóstico:** busca el primer trabajo que falló; los omitidos son solo consecuencia. Luego repite ese paso con `make test`, que tarda segundos.

### 2. Un campo mal escrito

```bash
sed -i 's/^  replicas:/  replica:/' labs/deployment/manifests/deployment.yaml
make revisar-manifiestos
```

```text
Deployment web is invalid: at '/spec': additional properties 'replica' not allowed
```

Es un YAML correcto, y por eso un validador de sintaxis no lo nota. kubeconform compara cada campo con el esquema de Kubernetes.

**Arreglo:** `git restore labs/deployment/manifests/deployment.yaml`.

### 3. Una imagen vulnerable

Esta falla era real. Al escribir el lab, el escaneo encontró esto en la imagen que ya estaba desplegada:

```text
Total: 33 (HIGH: 32, CRITICAL: 1)

brotli-libs   CVE-2026-111497   CRITICAL   fixed   1.2.0-r1   1.2.1-r0
```

Son 23 vulnerabilidades distintas; algunas afectan a varios paquetes. Ninguna estaba en el código de la web: venían con la imagen base.

**Diagnóstico:** la última columna es la versión que lo corrige. Si el paquete no lo pusiste tú, viene de la línea `FROM`.

**Arreglo:** dos cambios en `web/Dockerfile` la dejaron en 0, y pasó de 92 a 45 MB:

```text
FROM nginxinc/nginx-unprivileged:1.31.7-alpine-slim
RUN apk upgrade --no-cache
```

La variante `slim` trae menos programas, y `apk upgrade` aplica los parches posteriores a la imagen base. Para volver a verla, quita ambos y ejecuta `make construir escanear`.

Con el tiempo aparecerán vulnerabilidades nuevas, así que este paso puede fallar algún día sin que nadie haya cambiado el código. Es lo que se busca.

### 4. Un workflow mal escrito

En `.github/workflows/ci.yml`, cambia `needs: prueba` por `needs: pruebas` y ejecuta `make revisar-workflows`:

```text
ci.yml:80:3: job "publicar" needs job "pruebas" which does not exist in this workflow
```

GitHub rechazaría el archivo completo y no correría ningún trabajo. Como el pipeline no puede avisar de su propio error, conviene revisarlo antes de subir.

### 5. Todo pasa, pero no arranca

En `labs/deployment/manifests/deployment.yaml`, dentro de readinessProbe, cambia `port: http` por `port: 8081`. Es un manifiesto válido: `make revisar` no encuentra nada.

```bash
make construir probar-despliegue
make diagnosticar-despliegue
make borrar-prueba
```

```text
error: deployment "web" exceeded its progress deadline

NAME                  READY   STATUS
web-fcb96bb77-42v6v   0/1     Running

Warning  Unhealthy  Readiness probe failed: Get "http://10.42.0.7:8081/healthz":
                    connect: connection refused
```

**Diagnóstico:** los pods corren, pero nunca están listos. Los eventos dicen por qué.

**Una trampa:** cambiar la ruta en vez del puerto no provoca la falla. Esta web responde 200 a cualquier dirección, hasta a `/salud-mala`, para que React resuelva las rutas en el navegador. Al elegir la ruta de una probe, comprueba que también sepa fallar.

## Preguntas de entrevista

Responde en voz alta antes de abrir cada una.

<details>
<summary>¿Qué diferencia hay entre entrega continua y despliegue continuo?</summary>

En ambas, cada cambio que pasa las pruebas queda listo para producción. En la entrega continua, una persona decide cuándo desplegar. En el despliegue continuo sale solo. Lo segundo exige buenas pruebas, monitoreo y una forma rápida de volver atrás.

</details>

<details>
<summary>¿Por qué fijar las acciones por SHA?</summary>

Porque una etiqueta se puede mover. En marzo de 2025 pasó con tj-actions/changed-files, usada en más de 23.000 repositorios, y en marzo de 2026 con las acciones de Trivy: las etiquetas existentes pasaron a apuntar a código que robaba credenciales. Con un SHA sigues ejecutando lo que revisaste. El costo es mantenerlos al día, y para eso está Dependabot.

</details>

<details>
<summary>¿Cómo proteges los secretos en un pipeline?</summary>

Con permisos mínimos por trabajo, y sin exponerlos a pull requests de terceros. Prefiero credenciales temporales: con OIDC, GitHub obtiene un permiso de AWS que dura minutos y no hay llaves guardadas que robar. También evito imprimirlos y separo los que son de producción en un entorno con aprobación.

</details>

<details>
<summary>¿Por qué construir la imagen una sola vez?</summary>

Para publicar exactamente lo que se probó. Dos construcciones del mismo commit pueden diferir si entre medio cambió la imagen base o un paquete. La imagen es la misma en todos los ambientes, y lo que cambia es la configuración.

</details>

<details>
<summary>El pipeline tarda 40 minutos. ¿Qué haces?</summary>

Primero mido qué trabajo pesa más. Después corro en paralelo lo que no depende entre sí, pongo antes lo que falla rápido, uso caché de dependencias y de capas, y cancelo ejecuciones obsoletas. No quito pruebas para ganar tiempo; si alguna es muy lenta, la paso a una ejecución nocturna.

</details>

<details>
<summary>Una prueba falla a veces sí y a veces no. ¿Cómo la manejas?</summary>

No la repito hasta que pase, porque el equipo aprende a ignorar los fallos. La aparto para que no bloquee, dejo un responsable y una fecha, y busco la causa: suele ser el orden de ejecución, esperas fijas o un servicio externo. Si nadie la arregla, no estaba aportando y la elimino.

</details>

<details>
<summary>¿Cómo vuelves atrás si una versión publicada sale mala?</summary>

Despliego la etiqueta anterior, que sigue en el registro. Como cada imagen lleva su commit, sé cuál es. No reconstruyo desde código antiguo, porque podría no resultar igual. Luego revierto el cambio en main, para que el siguiente despliegue no lo traiga de vuelta.

</details>

## Ejercicio opcional

Nadie revisa si alguien sube una contraseña por error.

**Tu tarea:** agrega al trabajo `manifiestos` un paso que busque secretos en el repositorio y haga fallar el pipeline si encuentra alguno.

Está bien resuelta si `make ci-local TRABAJO=manifiestos` pasa con el repositorio actual, y falla si creas un archivo `prueba.txt` con una llave privada de mentira. Genérala con `openssl genrsa -out prueba.txt 2048` y bórrala al terminar.

<details>
<summary>Pista</summary>

Trivy ya está en el Makefile y sabe hacerlo: `trivy fs --scanners secret`. Necesita `--exit-code 1` para fallar. Crea un comando de make, igual que los demás, para poder ejecutarlo también a mano.

</details>
