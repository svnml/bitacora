# Permisos y red

## Qué es y cuándo usarlo

Por defecto, en Kubernetes cualquier pod puede hablar con cualquier otro. Si alguien entra a uno, desde ahí llega a los demás. Este lab lo limita con tres barreras:

| Barrera | Pregunta que responde |
|---|---|
| RBAC | ¿Qué puede pedirle este pod a Kubernetes? |
| NetworkPolicy | ¿Con quién puede hablar por la red? |
| Pod Security | ¿Qué tipo de pods se aceptan aquí? |

Hay tres pods para probarlo:

| Pod | Quién es |
|---|---|
| `api` | Tiene un dato que cuidar: el saldo |
| `panel` | Puede ver el saldo y listar pods |
| `intruso` | No debería poder nada |

La idea común es el **mínimo privilegio**: cerrar todo y abrir solo lo necesario.

**Cuándo usarlo:** siempre que haya más de una aplicación o más de un equipo en el clúster. Aplicarlo desde el principio cuesta poco; agregarlo después obliga a descubrir quién habla con quién.

**Requisito:** las NetworkPolicy las aplica el plugin de red. k3s trae uno que lo hace. Si el tuyo no las soporta, Kubernetes las acepta igual y no hacen nada.

## Cómo ejecutarlo

```bash
make arriba                    # si el clúster no existe
make desplegar LAB=seguridad
```

Pide el saldo desde los dos clientes:

```bash
kubectl -n seguridad exec deploy/panel -- curl -sS -m 5 http://api
kubectl -n seguridad exec deploy/intruso -- curl -sS -m 5 http://api
```

```text
{"saldo": 1200}
curl: (7) Failed to connect to api:80 after 5 ms: Could not connect to server
```

Pregunta qué puede hacer la cuenta del panel, sin entrar al pod:

```bash
CUENTA=system:serviceaccount:seguridad:panel
kubectl -n seguridad auth can-i list pods --as=$CUENTA      # yes
kubectl -n seguridad auth can-i delete pods --as=$CUENTA    # no
kubectl -n seguridad auth can-i --list --as=$CUENTA         # todo lo que puede
```

## Cómo romperlo y diagnosticarlo

Lo primero es saber qué barrera te detuvo:

| Ves | Barrera |
|---|---|
| `403 Forbidden`, o `forbidden: User ... cannot` | RBAC |
| `401 Unauthorized` | Sin token, o vencido |
| `Resolving timed out` | Red: no llega al DNS |
| `Could not connect` o tiempo agotado | Red: una política, o nadie escucha |
| `violates PodSecurity` | Pod Security |

La diferencia clave: RBAC contesta y explica; la red no da razones. k3s rechaza la conexión al instante, pero otros plugins, como el de EKS, la dejan esperando hasta que se agota el tiempo.

### 1. Una acción sin permiso

Pide los Secrets como lo haría un programa dentro del pod:

```bash
kubectl -n seguridad exec deploy/panel -- sh -c '
  D=/var/run/secrets/kubernetes.io/serviceaccount
  curl -sS --cacert $D/ca.crt -H "Authorization: Bearer $(cat $D/token)" \
    https://kubernetes.default.svc/api/v1/namespaces/seguridad/secrets'
```

```text
"message": "secrets is forbidden: User \"system:serviceaccount:seguridad:panel\"
  cannot list resource \"secrets\" in API group \"\" in the namespace \"seguridad\"",
"code": 403
```

El mensaje trae todo lo que necesitas para escribir la regla: quién, qué verbo, qué recurso, qué grupo y dónde.

**Arreglo:** aquí ninguno, el panel no debe leer Secrets. Si fuera legítimo, se agrega el verbo exacto al Role.

### 2. Un nombre mal escrito

En `permisos.yaml`, dentro de `subjects`, cambia `panel` por `panell` y aplica:

```bash
kubectl apply -f labs/seguridad/manifests/permisos.yaml
kubectl -n seguridad get rolebinding -o wide
kubectl -n seguridad auth can-i list pods --as=system:serviceaccount:seguridad:panel
```

```text
rolebinding.rbac.authorization.k8s.io/panel-ve-pods configured

NAME            ROLE            SERVICEACCOUNTS
panel-ve-pods   Role/ver-pods   seguridad/panell

no
```

Kubernetes lo aceptó sin advertir nada, porque la cuenta podría crearse después. Lo mismo pasa si el `namespace` del subject es otro.

**Arreglo:** corrige el nombre y aplica de nuevo.

### 3. Bloqueaste el DNS

Es el error clásico al cerrar la salida:

```bash
kubectl -n seguridad delete networkpolicy dns
kubectl -n seguridad exec deploy/panel -- curl -sS -m 4 http://api
```

```text
curl: (28) Resolving timed out after 4001 milliseconds
```

Prueba con la IP del Service en vez del nombre:

```bash
IP=$(kubectl -n seguridad get service api -o jsonpath='{.spec.clusterIP}')
kubectl -n seguridad exec deploy/panel -- curl -sS -m 4 http://$IP
```

```text
{"saldo": 1200}
```

Por IP funciona y por nombre no: es el DNS. La aplicación solo dirá que no encuentra a la api, y parecerá un problema de ella.

**Arreglo:** `make desplegar LAB=seguridad`.

### 4. El puerto equivocado

En `api-entrada.yaml`, cambia el puerto `8080` por `80`, el del Service, y aplica:

```bash
kubectl apply -f labs/seguridad/manifests/api-entrada.yaml
kubectl -n seguridad exec deploy/panel -- curl -sS -m 4 http://api
kubectl -n seguridad get pods -l app.kubernetes.io/name=api
```

```text
curl: (7) Failed to connect to api:80 after 0 ms: Could not connect to server

api-55b448c86f-gjq74   1/1   Running
```

Parece correcto, porque el panel sí llama al puerto 80. Pero el Service ya lo tradujo a 8080 cuando se revisa la política. El pod se ve sano, porque las probes vienen del nodo y no se bloquean.

**Arreglo:** usa el puerto del contenedor.

### 5. Un pod que no cumple las reglas

```bash
kubectl -n seguridad create deployment raiz --image=busybox:1.38.0 -- sleep 1000
kubectl -n seguridad get deployment raiz
kubectl -n seguridad get events --field-selector reason=FailedCreate
```

```text
deployment.apps/raiz created
raiz   0/1     0            0

Error creating: pods "raiz-7b4b99746f-995m2" is forbidden: violates PodSecurity
"restricted:latest": allowPrivilegeEscalation != false, unrestricted capabilities,
runAsNonRoot != true, seccompProfile
```

El Deployment se crea, solo con una advertencia, pero sus pods nunca aparecen. No hay pod que describir ni logs que leer: el motivo está en los eventos del ReplicaSet.

**Arreglo:** agrega el `securityContext` que pide el mensaje, como en `api.yaml`. Para limpiar: `kubectl -n seguridad delete deployment raiz`.

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Qué diferencia hay entre Role y ClusterRole?</summary>

Un Role vale en un namespace. Un ClusterRole sirve para recursos que no viven en ninguno, como los nodos, o para reutilizar las mismas reglas en varios. Un ClusterRole unido con un RoleBinding da permisos solo en ese namespace; con un ClusterRoleBinding, en todo el clúster.

</details>

<details>
<summary>¿Cómo se niega algo con RBAC?</summary>

No se puede: solo suma permisos. Lo que nadie permite está prohibido. Para quitar un acceso hay que encontrar todos los bindings que lo dan. Si necesito prohibir algo con condiciones, uso políticas de admisión, como ValidatingAdmissionPolicy o Kyverno.

</details>

<details>
<summary>¿Por qué dar permiso para crear pods es delicado?</summary>

Quien crea pods puede usar cualquier ServiceAccount del namespace y montar cualquiera de sus Secrets, aunque no pueda leerlos directamente. Sin Pod Security, además podría crear un pod privilegiado y tomar el nodo. Por eso las barreras se usan juntas.

</details>

<details>
<summary>¿Qué pasa cuando varias NetworkPolicy eligen el mismo pod?</summary>

Se suman: basta que una permita la conexión. No hay orden ni reglas para negar. En cuanto una política elige un pod en una dirección, esa dirección queda cerrada salvo lo permitido. Sin ninguna, todo está abierto.

</details>

<details>
<summary>Aplicaste una NetworkPolicy y no bloquea nada. ¿Qué revisas?</summary>

Primero, que el plugin de red las aplique, porque Kubernetes las acepta aunque nadie las cumpla. Luego, que `podSelector` calce con las etiquetas reales y que esté en el namespace correcto. Por último, que otra política no esté permitiendo lo mismo.

</details>

<details>
<summary>¿Cómo le das acceso a AWS a un pod?</summary>

Con IRSA o EKS Pod Identity, que asocian la ServiceAccount con un rol de IAM. El pod recibe credenciales temporales, y no hay llaves guardadas en un Secret. En GKE, el equivalente es Workload Identity.

</details>

<details>
<summary>¿Cómo agregas políticas de red a un clúster que ya está en producción?</summary>

De a un namespace. Primero observo el tráfico real, por ejemplo con Hubble de Cilium o con los flow logs. Escribo los permisos, los aplico y dejo el cierre total para el final. Lo pruebo antes en otro ambiente, y mantengo a mano el comando para borrarlo.

</details>

## Ejercicio opcional

**Situación:** `blackbox`, del lab de Observabilidad, quiere vigilar la api desde otro namespace. Hoy no puede:

```bash
make desplegar LAB=observabilidad     # si no lo tienes
kubectl -n observabilidad exec deploy/blackbox -- wget -qO- -T 4 http://api.seguridad
```

```text
wget: can't connect to remote host (10.43.71.136): Connection refused
```

**Tu tarea:** crea una NetworkPolicy que deje entrar solo a `blackbox`.

Está bien resuelta si `blackbox` recibe el saldo y `grafana`, que vive en el mismo namespace, sigue sin poder.

<details>
<summary>Ver solución</summary>

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-monitoreo
  namespace: seguridad
spec:
  podSelector:
    matchLabels:
      app.kubernetes.io/name: api
  policyTypes: [Ingress]
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: observabilidad
          podSelector:
            matchLabels:
              app.kubernetes.io/name: blackbox
      ports:
        - port: 8080
```

La trampa es un guion. Así, los dos selectores van en el mismo elemento y se exigen ambos. Si escribes `- podSelector`, pasan a ser dos opciones, y todo el namespace `observabilidad` entra:

```text
blackbox: {"saldo": 1200}
grafana:  {"saldo": 1200}
```

La política nueva no reemplaza a `api-entrada`: se suman. Para limpiar: `kubectl -n seguridad delete networkpolicy api-monitoreo`.

</details>
