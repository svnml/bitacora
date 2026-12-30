# Terraform

## Qué es y cuándo usarlo

Terraform crea infraestructura a partir de archivos. Escribes lo que quieres que exista, te muestra qué cambiaría, y lo aplica si lo apruebas. Sirve para AWS, Kubernetes, GitHub y cientos de servicios más.

La clave para entenderlo son **tres cosas que deberían coincidir**:

| | Qué es | Dónde está aquí |
|---|---|---|
| Código | Lo que quieres | `labs/terraform/infra` |
| Estado | Lo que Terraform recuerda haber creado | Un Secret en el namespace `terraform` |
| Realidad | Lo que existe | El clúster |

Casi todos los problemas de Terraform son dos de ellas que no coinciden.

Este lab prepara el clúster para varios equipos. Cada uno recibe un namespace con su cuota de memoria, permisos, red cerrada y una clave. Sumar un equipo son tres líneas.

**Terraform, Helm o Argo CD.** Se complementan:

| Herramienta | Para qué |
|---|---|
| Terraform | Lo que cambia poco y va debajo: redes, clústeres, bases, permisos |
| Helm | Empaquetar una aplicación |
| Argo CD | Mantener las aplicaciones iguales a Git, sin parar |

Terraform solo actúa cuando lo ejecutas. Si alguien cambia algo a mano, no se entera hasta el próximo plan.

**Cuándo no usarlo:** para desplegar aplicaciones varias veces al día.

## Cómo ejecutarlo

Necesitas [Terraform](https://developer.hashicorp.com/terraform/install) 1.11 o superior.

```bash
make arriba                     # si el clúster no existe
make desplegar LAB=terraform
```

Todo queda en tu clúster local: el código fija el contexto `k3d-bitacora` y no usa ninguna nube. Los comandos que siguen van dentro de esta carpeta:

```bash
cd labs/terraform/infra
terraform state list
terraform output
```

Comprueba que cada equipo solo puede entrar a lo suyo:

```bash
kubectl auth can-i create deployments -n equipo-pagos --as ana --as-group equipo-pagos
kubectl auth can-i create deployments -n equipo-catalogo --as ana --as-group equipo-pagos
```

```text
yes
no
```

Ahora agrega un equipo en `terraform.tfvars`:

```hcl
equipos = {
  pagos = {
    memoria = "512Mi"
  }
  catalogo = {
    memoria = "256Mi"
    pods    = 5
  }
  datos = {
    memoria = "128Mi"
  }
}
```

Mira el plan, léelo y aplica:

```bash
terraform plan
terraform apply
```

```text
Plan: 7 to add, 0 to change, 0 to destroy.
```

Lo primero que se lee es esa línea, y en especial el último número. Los signos: `+` crea, `~` modifica, `-` borra y `-/+` borra y crea de nuevo.

Las pruebas del módulo no necesitan clúster:

```bash
terraform test
```

Para dejarlo como estaba, quita `datos` y aplica otra vez. Para borrarlo todo:

```bash
terraform destroy
kubectl delete namespace terraform
```

## Cómo romperlo y diagnosticarlo

Ante cualquier problema, pregunta cuál de las tres cosas es distinta:

```bash
terraform plan                    # código contra realidad
terraform state list              # qué recuerda
kubectl get namespaces            # qué existe
```

| Ves | Suele ser |
|---|---|
| Cambios que nadie escribió | Alguien tocó el clúster a mano |
| `already exists` | Existe, pero no está en el estado |
| Muchos `destroy` que no esperabas | Cambió una dirección, o falta el estado |
| `state lock` | Otra persona está aplicando, o un proceso murió |

**Nunca apliques un plan que no entiendes.** Los comandos van dentro de `labs/terraform/infra`.

### 1. Alguien cambia algo a mano

```bash
kubectl -n equipo-pagos patch resourcequota cuota -p '{"spec":{"hard":{"limits.memory":"4Gi"}}}'
terraform plan
```

```text
  # module.equipo["pagos"].kubernetes_resource_quota_v1.cuota will be updated in-place
          ~ hard   = {
              ~ "limits.memory" = "4Gi" -> "512Mi"

Plan: 0 to add, 1 to change, 0 to destroy.
```

Se llama *drift*. La flecha va de lo que hay a lo que quedará.

**Arreglo:** decidir cuál de los dos es el correcto. Si es el código, `terraform apply`. Si es el cambio a mano, llévalo primero a `terraform.tfvars`; el plan debe quedar en "No changes".

Terraform solo ve lo que administra. Un namespace nuevo creado con kubectl no aparece en ningún plan.

### 2. Ya existe

Alguien creó el namespace antes de que lo hiciera Terraform:

```bash
kubectl create namespace equipo-datos
```

Agrega `datos` en `terraform.tfvars`, como en la sección anterior, y aplica:

```text
Error: Error creating namespace

  with module.equipo["datos"].kubernetes_namespace_v1.equipo,

namespaces "equipo-datos" already exists
```

El plan no lo advirtió: decía "7 to add". Solo compara con el estado, y ahí no está.

**Arreglo:** decirle que ese objeto ahora es suyo. No lo borres para crearlo de nuevo, porque perderías lo que tenga adentro.

```bash
terraform import 'module.equipo["datos"].kubernetes_namespace_v1.equipo' equipo-datos
terraform plan
```

```text
Plan: 5 to add, 1 to change, 0 to destroy.
```

Revisa el plan después de importar: el `1 to change` son las etiquetas que le faltaban. Para muchos recursos conviene un bloque `import` en el código, que pasa por el pull request.

Para seguir con las otras fallas, aplica y después quita el equipo:

```bash
terraform apply
git checkout terraform.tfvars
terraform apply
```

### 3. Un cambio de nombre que borra todo

En `main.tf`, cambia `module "equipo"` por `module "equipos"`, y en `outputs.tf`, `module.equipo` por `module.equipos`. Parece un cambio de estilo:

```bash
terraform init
terraform plan
```

```text
  # module.equipo["pagos"].kubernetes_namespace_v1.equipo will be destroyed
  # module.equipos["pagos"].kubernetes_namespace_v1.equipo will be created

Plan: 14 to add, 0 to change, 14 to destroy.
```

**No lo apliques.** Terraform reconoce las cosas por su dirección. Para él desaparecieron unas y aparecieron otras, y al borrar un namespace se va todo lo que corre adentro.

**Arreglo:** contarle que es lo mismo con otro nombre. Agrega en `main.tf`:

```hcl
moved {
  from = module.equipo
  to   = module.equipos
}
```

```text
Plan: 0 to add, 0 to change, 0 to destroy.
```

Ese es el plan que se puede aplicar. Para seguir con el lab, deshaz los cambios y ejecuta otra vez `terraform init`:

```bash
git checkout main.tf outputs.tf
terraform init
```

### 4. Quedó un candado puesto

`timeout` mata a Terraform mientras espera tu respuesta, como un pipeline cancelado. No escribas `yes`:

```bash
sleep 12 | timeout --foreground -s KILL 9 terraform apply \
  -replace='module.equipo["pagos"].kubernetes_limit_range_v1.limites'
terraform plan
```

```text
Error: Error acquiring the state lock

Error message: the state is already locked by another terraform client
  ID:        c959c770-2c16-3fce-35ca-8fce5fa5522a
  Operation: OperationTypeApply
  Who:       ana@notebook
  Created:   2026-12-30 22:14:32 UTC
```

**Arreglo:** antes que nada, mira `Who` y `Created`, y pregunta. Si esa persona sigue aplicando, quitar el candado deja a dos escribiendo el mismo estado. Si el proceso murió:

```bash
terraform force-unlock ID
```

Evita `-lock=false`: no quita el candado, lo ignora.

### 5. Se aplica solo una parte

En `terraform.tfvars`, sube `pagos` a `1Gi` y agrega un equipo con un valor que no existe:

```hcl
  datos = {
    memoria   = "128Mi"
    seguridad = "estricta"
  }
```

El plan sale bien, `7 to add, 1 to change`. El apply no:

```text
Error: Error creating namespace

Namespace "equipo-datos" is invalid:
metadata.labels[pod-security.kubernetes.io/enforce]: Invalid value:
"estricta": must be one of privileged, baseline, restricted
```

```bash
kubectl -n equipo-pagos get resourcequota
terraform plan
```

```text
cuota   pods: 0/10   limits.memory: 0/512Mi

Plan: 6 to add, 1 to change, 0 to destroy.
```

El error de un equipo dejó sin aplicar el cambio de otro. Y la clave de `datos` sí se creó: por eso ahora son 6 y no 7. **Terraform no deshace lo que alcanzó a hacer.**

**Arreglo:** corregir el valor y volver a aplicar. Continúa desde donde quedó. Para dejar todo como al principio, `git checkout terraform.tfvars` y `terraform apply`.

**Para que no pase:** que falle en el plan. En `modulos/equipo/variables.tf`:

```hcl
variable "seguridad" {
  type = string

  validation {
    condition     = contains(["privileged", "baseline", "restricted"], var.seguridad)
    error_message = "Usa privileged, baseline o restricted."
  }
}
```

### 6. Se pierde el estado

Primero guarda una copia. Contiene claves: no la subas a Git ni la compartas.

```bash
terraform state pull > respaldo.tfstate
kubectl -n terraform delete secret tfstate-default-equipos
terraform plan
```

```text
Plan: 14 to add, 0 to change, 0 to destroy.
```

El clúster sigue intacto, pero Terraform olvidó que es suyo. Si aplicas, todo choca con `already exists`.

**Arreglo:** devolver la copia, y borrarla al terminar:

```bash
terraform state push respaldo.tfstate
terraform plan
rm respaldo.tfstate
```

```text
No changes. Your infrastructure matches the configuration.
```

Si alguien alcanzó a aplicar, ya hay un estado nuevo y el push se niega: `cannot import state with lineage ... over unrelated state`. Confirma que el tuyo es el bueno y usa `-force`.

Sin copia, queda importar uno por uno. Por eso el estado se guarda en un lugar con versiones, como un bucket de S3 con versionado.

## Preguntas de entrevista

Intenta responder en voz alta antes de abrir cada una.

<details>
<summary>¿Para qué sirve el estado? ¿No bastaría con mirar la nube?</summary>

Une cada bloque del código con un objeto real. Sin él, Terraform no sabría cuáles de los miles de objetos de una cuenta son suyos, ni qué borrar cuando quitas un bloque. También guarda el orden en que dependen unos de otros.

</details>

<details>
<summary>¿Dónde guardas el estado y por qué?</summary>

En un lugar remoto, compartido, con candado, cifrado y con versiones: en AWS, un bucket de S3. Nunca en Git, porque contiene claves en texto claro y no tiene candado. Y separado por ambiente, para que un error en pruebas no pueda tocar producción.

</details>

<details>
<summary>¿count o for_each?</summary>

`for_each` casi siempre. Identifica cada copia por una clave, así que quitar una no afecta a las demás. Con `count` se identifican por posición: al quitar la primera, todas las siguientes cambian de número y se modifican o se recrean. Uso `count` para encender o apagar algo, con 0 o 1.

</details>

<details>
<summary>El plan quiere borrar y crear una base de datos. ¿Qué haces?</summary>

No aplico. Busco en el plan la línea que dice `forces replacement`, que indica qué campo lo causa. Si cambió una dirección, uso `moved`. Si cambió un campo que no se puede modificar, planifico una migración con respaldo. A lo que nunca debe borrarse le pongo `prevent_destroy`.

</details>

<details>
<summary>¿Cómo lo usas en un pipeline?</summary>

En el pull request corro `fmt`, `validate`, las pruebas y el plan, y dejo el plan a la vista de quien revisa. Al integrar, aplico **ese mismo plan guardado** con `-out`, no uno nuevo. Las credenciales son temporales, con OIDC, y nunca corren dos a la vez.

</details>

<details>
<summary>¿Cómo detectas que alguien cambió algo a mano?</summary>

Con un plan programado, por ejemplo cada noche, usando `-detailed-exitcode`: devuelve 0 si no hay cambios, 1 si hubo un error y 2 si hay diferencias. Con un 2, aviso al equipo. Y quito los permisos de escritura a mano, que es la causa.

</details>

<details>
<summary>¿Quién crea el lugar donde se guarda el estado?</summary>

Es el problema del huevo y la gallina. En este lab, `make` crea el namespace con kubectl antes de usar Terraform. En AWS se crea el bucket una sola vez, a mano o con un proyecto muy pequeño aparte, y se protege contra borrado.

</details>

<details>
<summary>¿Marcar algo como sensitive lo protege?</summary>

Solo lo oculta en la pantalla. En el estado queda en texto claro. Para que no se guarde existen los valores efímeros y los campos de solo escritura, o se deja la clave en un gestor de secretos y Terraform maneja nada más que la referencia.

</details>

## Ejercicio opcional

**Situación:** en una auditoría preguntan quién puede leer las claves de los equipos. Míralo tú:

```bash
terraform state pull | grep '"result"'
```

Cualquiera que lea el estado las ve.

**Tu tarea:** que las claves lleguen al Secret de Kubernetes sin quedar en el estado. Terraform tiene bloques `ephemeral`, y el recurso `kubernetes_secret_v1` tiene los campos `data_wo` y `data_wo_revision`.

Está bien resuelta si este comando no muestra nada, y el Secret `base` sigue teniendo una clave de 24 caracteres:

```bash
terraform state pull | grep -E '"(clave|result)": "'
kubectl -n equipo-pagos get secret base -o jsonpath='{.data.clave}' | base64 -d | wc -c
```

<details>
<summary>Ver solución</summary>

En `modulos/equipo/main.tf`:

```hcl
ephemeral "random_password" "clave" {
  length  = 24
  special = false
}

resource "kubernetes_secret_v1" "base" {
  metadata {
    name      = "base"
    namespace = local.namespace
  }
  data_wo = {
    clave = ephemeral.random_password.clave.result
  }
  data_wo_revision = 1
}
```

Con `terraform apply` la clave cambia, y la nueva no se guarda. Pero el comando de revisión **todavía muestra algo**: con el proveedor 3.6.0, el estado conserva la clave anterior en el campo `data`. Hay que crear el Secret de nuevo:

```bash
terraform apply \
  -replace='module.equipo["pagos"].kubernetes_secret_v1.base' \
  -replace='module.equipo["catalogo"].kubernetes_secret_v1.base'
```

Como Terraform ya no conoce el valor, tampoco nota si alguien lo cambia. Para generar otra clave, sube `data_wo_revision`.

En un caso real, las claves antiguas se dan por conocidas: siguen en las versiones anteriores del estado y en sus respaldos.

Para volver atrás, `git checkout modulos/equipo/main.tf` y repite el mismo comando con `-replace`.

</details>
