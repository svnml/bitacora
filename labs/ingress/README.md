# Ingress con TLS

## Qué es y cuándo usarlo

Hasta ahora entrabas a la web con `port-forward`, que es un túnel para depurar. Un Ingress es la entrada de verdad: recibe a los visitantes por HTTPS y, según el nombre que pidieron, los envía al Service correcto.

Participan tres piezas:

| Pieza | Qué hace |
|---|---|
| Ingress | Solo la regla: "este nombre va a este Service" |
| Traefik | El controlador: lee las reglas y mueve el tráfico |
| cert-manager | Pide los certificados y los renueva |

Alternativas:

| Si necesitas | Usa |
|---|---|
| Publicar varias webs por HTTP | Ingress |
| Publicar algo que no es HTTP, como una base de datos | Service de tipo LoadBalancer |
| Repartir tráfico por porcentaje o por cabeceras | Gateway API, el sucesor de Ingress |
| Revisar algo un momento | `port-forward` |

## Cómo ejecutarlo

Necesita la web del lab de Deployment:

```bash
make arriba
make desplegar LAB=ingress
```

La primera vez instala cert-manager y publica los puertos 8080 y 8443. Al hacerlo, k3d recrea su balanceador y se cortan los `port-forward` abiertos.

Abre https://bitacora.localhost:8443. **El navegador va a advertir**, y es lo esperado: el certificado lo firmó una autoridad que solo existe en tu clúster. Puedes continuar desde "Configuración avanzada".

Para comprobar que el certificado es correcto, dile a curl que confíe en esa autoridad:

```bash
kubectl -n cert-manager get secret bitacora-ca \
  -o jsonpath='{.data.tls\.crt}' | base64 -d > /tmp/bitacora-ca.crt
curl -I --cacert /tmp/bitacora-ca.crt https://bitacora.localhost:8443
```

Responde `200`, sin advertencias. Sin `--cacert` falla con `unable to get local issuer certificate`.

Por HTTP también hay respuesta, pero solo para redirigir:

```text
$ curl -I http://bitacora.localhost:8080
HTTP/1.1 301 Moved Permanently
Location: https://bitacora.localhost:8443/
```

## Cómo romperlo y diagnosticarlo

Las salidas son de este mismo lab, recortadas. El código de respuesta ya dice bastante:

| Respuesta | Quiere decir |
|---|---|
| 404 `page not found` | Traefik no tiene una regla válida para esa dirección |
| 503 `no available server` | Hay regla, pero ningún pod listo |
| Advertencia de certificado | Falta el certificado, o no es de confianza |

Usa `curl -k`, que ignora el certificado, para separar un problema de otro. Todas se arreglan con:

```bash
kubectl apply -f labs/ingress/manifests/ingress.yaml
```

### 1. Un nombre que nadie conoce

```bash
curl -k https://otra.localhost:8443
```

```text
404 page not found
```

La petición llegó a Traefik, pero ninguna regla menciona ese nombre. Es el mismo 404 que verías con un error de tipeo en `host`.

**Diagnóstico:** compara con la columna HOSTS de `kubectl get ingress -A`.

Un 404 de la aplicación se ve distinto: trae la página de la propia aplicación.

### 2. Sin pods detrás

```bash
kubectl -n bitacora scale deployment/web --replicas=0
curl -k https://bitacora.localhost:8443
```

```text
no available server
```

El código es 503. La regla está bien, pero no hay a quién enviar.

**Diagnóstico:** los EndpointSlices muestran los pods listos de un Service.

```text
$ kubectl -n bitacora get endpointslices
NAME        ADDRESSTYPE   PORTS     ENDPOINTS
web-dwxzn   IPv4          <unset>   <unset>
```

Si hay pods pero no aparecen aquí, revisa la readinessProbe y las etiquetas.

**Arreglo:** `kubectl -n bitacora scale deployment/web --replicas=3`.

### 3. Un puerto que no existe

```bash
kubectl -n bitacora patch ingress web --type=json \
  -p '[{"op":"replace","path":"/spec/rules/0/http/paths/0/backend/service/port/name","value":"https"}]'
curl -k https://bitacora.localhost:8443
```

Responde 404, no 503: Traefik descarta la regla completa. El certificado sigue siendo el correcto. Kubernetes acepta el cambio sin quejarse, así que la pista está en los registros de Traefik:

```text
$ kubectl -n ingress logs -l app.kubernetes.io/name=traefik | grep ERR
ERR Cannot create service error="service port not found" ingress=web
namespace=bitacora servicePort=&ServiceBackendPort{Name:https,Number:0,}
```

### 4. La clase equivocada

Es habitual al copiar un ejemplo de internet:

```bash
kubectl -n bitacora delete ingress web
sed 's/ingressClassName: traefik/ingressClassName: nginx/' \
  labs/ingress/manifests/ingress.yaml | kubectl apply -f -
```

```text
$ kubectl -n bitacora get ingress
NAME   CLASS   HOSTS                ADDRESS   PORTS
web    nginx   bitacora.localhost             80, 443
```

**Diagnóstico:** ADDRESS vacío. Ningún controlador tomó el Ingress, y por eso tampoco hay errores en los registros. Compara la columna CLASS con `kubectl get ingressclass`.

Si cambias la clase de un Ingress que ya funcionaba, ADDRESS conserva el valor antiguo y engaña. Por eso aquí se borra primero.

### 5. El certificado no llega

```bash
kubectl -n bitacora annotate ingress web \
  cert-manager.io/cluster-issuer=letsencrypt --overwrite
kubectl -n bitacora delete secret web-tls
```

Con `curl -k` la web responde 200, pero el certificado es otro:

```text
$ echo | openssl s_client -connect localhost:8443 \
    -servername bitacora.localhost 2>/dev/null | openssl x509 -noout -issuer
issuer=CN = TRAEFIK DEFAULT CERT
```

**Diagnóstico:** sigue la cadena, de Certificate a CertificateRequest.

```text
$ kubectl -n bitacora get certificate
NAME      READY   SECRET
web-tls   False   web-tls

$ kubectl -n bitacora describe certificaterequest
Referenced "ClusterIssuer" not found: clusterissuer.cert-manager.io "letsencrypt" not found
```

`describe certificate` solo dice que está emitiendo; la causa aparece en el CertificateRequest.

**Arreglo:** el `apply` de siempre. En unos segundos `READY` vuelve a `True`.

## Preguntas de entrevista

Responde en voz alta antes de abrir cada una.

<details>
<summary>¿Qué diferencia hay entre un Ingress y un controlador de Ingress?</summary>

El Ingress es un objeto con reglas; por sí solo no hace nada. El controlador es el programa que lee esas reglas y mueve el tráfico. Kubernetes incluye el objeto, pero no un controlador. Por eso un Ingress puede existir, verse correcto y no funcionar.

</details>

<details>
<summary>¿Por qué usar un Ingress y no un LoadBalancer por aplicación?</summary>

En la nube, cada Service de tipo LoadBalancer suele crear un balanceador que se paga. Con Ingress, uno solo recibe todo y reparte por nombre o ruta, y los certificados se manejan en un lugar. El costo es que esa entrada pasa a ser crítica, por lo que necesita varias réplicas.

</details>

<details>
<summary>Un usuario ve un error 502, 503 o 404. ¿Por dónde empiezas?</summary>

Primero distingo quién responde, la entrada o la aplicación. Con un 404 de la entrada reviso nombre, clase y puerto del Ingress. Con un 503 reviso los EndpointSlices, porque no hay pods listos. Un 502 suele indicar que el pod existe, pero la conexión falló: puerto equivocado, proceso caído o un protocolo distinto al esperado.

</details>

<details>
<summary>¿Dónde termina TLS y qué implica?</summary>

En este lab termina en Traefik, y hasta el pod el tráfico viaja sin cifrar dentro del clúster. Es lo más común, porque centraliza los certificados. Si se exige cifrado de extremo a extremo, se vuelve a cifrar hacia el pod, se deja pasar TLS sin abrirlo o se usa un service mesh con mTLS.

</details>

<details>
<summary>¿Cómo sabe Traefik qué certificado entregar si muchas webs comparten la IP?</summary>

Por SNI: al iniciar la conexión, el navegador envía el nombre del sitio antes de cifrar. Traefik busca un certificado para ese nombre y, si no lo tiene, entrega el suyo.

</details>

<details>
<summary>¿Cómo valida Let's Encrypt que el dominio es tuyo?</summary>

Con un desafío. En HTTP-01 pide un archivo en el puerto 80 del dominio, por lo que debe ser accesible desde internet. En DNS-01 pide un registro TXT; sirve para servicios internos y es el único que permite certificados comodín. cert-manager automatiza ambos.

</details>

<details>
<summary>¿Cómo evitas que un certificado venza sin que nadie lo note?</summary>

La renovación es automática, pero puede fallar en silencio, así que además se vigila. blackbox exporter publica `probe_ssl_earliest_cert_expiry`; una alerta a 14 días del vencimiento deja tiempo para reaccionar, porque aquí la renovación debió ocurrir a los 30.

</details>

<details>
<summary>¿Cómo actualizas el controlador sin cortar el tráfico?</summary>

Con varias réplicas no basta, y en este lab se midió: al reiniciar Traefik con 8 clientes pidiendo sin parar, fallaron 2.789 peticiones. Hay dos momentos de riesgo. La réplica nueva puede recibir visitas antes de haber leído las reglas, y la antigua puede cerrarse cuando todavía le llega tráfico. Se corrige demorando la readinessProbe y dando un periodo de gracia al salir. Repetida la prueba, no falló ninguna de 3.921.

</details>

<details>
<summary>¿Por qué Traefik y no ingress-nginx?</summary>

ingress-nginx, el más usado durante años, fue archivado y ya no recibe parches de seguridad. No es buena idea que la pieza más expuesta quede sin mantenimiento. Las reglas de Ingress son estándar, así que cambiar de controlador es sencillo, salvo por las anotaciones propias de cada uno. Para proyectos nuevos también evaluaría Gateway API.

</details>

## Ejercicio opcional

Grafana todavía necesita `port-forward`. Este ejercicio usa el lab de Observabilidad.

**Tu tarea:** publica Grafana en https://grafana.localhost:8443, con su propio certificado y sin modificar ningún archivo existente.

Está bien resuelta si `curl -k https://grafana.localhost:8443` responde sin error y el certificado lo emitió `Bitacora CA local`, no `TRAEFIK DEFAULT CERT`.

<details>
<summary>Pista</summary>

Basta con un Ingress nuevo, parecido a `ingress.yaml`. Piensa en qué namespace debe estar, y mira en `labs/observabilidad/manifests/grafana.yaml` cómo se llaman el Service y su puerto.

</details>
