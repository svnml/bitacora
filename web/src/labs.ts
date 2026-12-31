import { parse } from 'yaml'
import { colorearGo, ubicarGo } from './go'
import { colorearHcl, ubicarHcl } from './hcl'
import { colorearGuion, ubicarGuion } from './guion'
import { colorearSql, ubicarSql } from './sql'
import { colorear, esPlantilla, ubicar, ubicarPlantilla, type Rango } from './yaml'

export type Anotacion = { archivo: string; ruta: string; titulo: string; texto: string; siFalta: string }

export type Lab = {
  id: string
  titulo: string
  resumen: string
  carpeta: string
  archivos: { nombre: string; fuente: string }[]
  anotaciones: Anotacion[]
  guia: string
}

const fuentes = import.meta.glob<string>(['../../labs/**/*.{yaml,yml,md,go}', '!../../labs/**/*_test.go', '../../labs/helm/**/*.{tpl,json}', '../../labs/terraform/**/*.{tf,tfvars,hcl}', '../../labs/api/**/*.sql', '../../labs/recuperacion/**/*.sh', '../../.github/**/*.yml'], { query: '?raw', import: 'default', eager: true })

function leer(ruta: string): string {
  const fuente = fuentes[`../../${ruta}`]
  if (fuente === undefined) throw new Error(`Falta el archivo ${ruta}`)
  return fuente
}

/** Arma un lab desde labs/<id>/. Los archivos se muestran en el orden indicado y se nombran sin su carpeta, salvo que se repitan. */
function armar(id: string, titulo: string, resumen: string, archivos: string[], carpeta = `labs/${id}/manifests`): Lab {
  const corto = (ruta: string) => ruta.split('/').pop()!
  const nombre = (ruta: string) => (archivos.filter((a) => corto(a) === corto(ruta)).length > 1 ? ruta.split('/').slice(-2).join('/') : corto(ruta))
  return {
    id, titulo, resumen,
    carpeta,
    archivos: archivos.map((ruta) => ({ nombre: nombre(ruta), fuente: leer(`${carpeta}/${ruta}`) })),
    anotaciones: parse(leer(`labs/${id}/anotaciones.yaml`)) as Anotacion[],
    guia: leer(`labs/${id}/README.md`),
  }
}

const todos: Lab[] = [
  armar('deployment', 'Deployment',
    'Mantiene corriendo la cantidad de copias que pediste y cambia de versión sin cortar el servicio.',
    ['deployment.yaml', 'service.yaml', 'namespace.yaml']),
  armar('daemonset', 'DaemonSet',
    'Pone un pod en cada nodo del clúster, también en los que se agreguen después.',
    ['daemonset.yaml', 'service.yaml', 'namespace.yaml']),
  armar('observabilidad', 'Observabilidad',
    'Mide los nodos y la web de los otros labs, los muestra en un tablero y avisa cuando algo falla.',
    ['prometheus.yml', 'alertas.yml', 'servidor.yaml', 'permisos.yaml', 'blackbox.yaml', 'grafana.yaml', 'fuentes.yml', 'kustomization.yaml']),
  armar('ingress', 'Ingress con TLS',
    'Recibe a los visitantes por HTTPS, con un nombre propio y un certificado que se renueva solo.',
    ['ingress.yaml', 'traefik.yaml', 'certificados.yaml', 'permisos.yaml', 'namespace.yaml']),
  armar('cicd', 'CI/CD',
    'Prueba cada cambio, revisa la imagen y la publica solo si todo pasa, con GitHub Actions.',
    ['workflows/ci.yml', 'dependabot.yml'], '.github'),
  armar('colas', 'Colas y DLQ',
    'Procesa pedidos con un consumidor en Go: reintenta, no cobra dos veces y aparta lo que no tiene arreglo.',
    ['app/aplicacion/procesar.go', 'app/aplicacion/puertos.go', 'app/dominio/pedido.go', 'app/adaptadores/sqs.go', 'app/adaptadores/valkey.go',
      'manifests/cola.yaml', 'manifests/consumidor.yaml', 'manifests/valkey.yaml', 'manifests/namespace.yaml'], 'labs/colas'),
  armar('statefulset', 'StatefulSet',
    'Corre una base de datos que conserva sus datos, guarda su clave en un Secret y se respalda sola.',
    ['postgres.yaml', 'respaldo.yaml', 'inicio.yaml', 'namespace.yaml']),
  armar('seguridad', 'Permisos y red',
    'Decide qué puede hacer cada pod en el clúster y con quién puede hablar, con RBAC y NetworkPolicy.',
    ['permisos.yaml', 'negar-todo.yaml', 'dns.yaml', 'api-entrada.yaml', 'panel-salida.yaml', 'clientes.yaml', 'api.yaml', 'namespace.yaml']),
  armar('autoescalado', 'Autoescalado',
    'Agrega y quita pods según la carga, reparte la CPU y mantiene el servicio durante un mantenimiento.',
    ['hpa.yaml', 'calculadora.yaml', 'pdb.yaml', 'cuota.yaml', 'carga.yaml', 'namespace.yaml']),
  armar('gitops', 'GitOps',
    'Lleva al clúster lo que dice Git, y deshace lo que se cambie a mano, con Argo CD.',
    ['manifests/aplicacion.yaml', 'manifests/proyecto.yaml', 'repo/deployment.yaml', 'repo/service.yaml', 'argocd/kustomization.yaml', 'manifests/git.yaml'], 'labs/gitops'),
  armar('diagnostico', 'Diagnóstico',
    'Rompe un sistema de tres piezas sin decirte cómo, para que encuentres la causa y lo arregles.',
    ['web.yaml', 'menu.yaml', 'almacen.yaml', 'red.yaml', 'config.yaml', 'cuota.yaml', 'codigo.yaml', 'cliente.yaml']),
  armar('helm', 'Helm',
    'Convierte los manifiestos en un paquete con valores: el mismo para cada ambiente, con historial y vuelta atrás.',
    ['chart/Chart.yaml', 'chart/values.yaml', 'chart/values.schema.json', 'ambientes/pruebas.yaml', 'ambientes/produccion.yaml', 'chart/templates/_ayudas.tpl',
      'chart/templates/deployment.yaml', 'chart/templates/service.yaml', 'chart/templates/configmap.yaml', 'chart/templates/migracion.yaml', 'chart/templates/prueba.yaml'], 'labs/helm'),
  armar('terraform', 'Terraform',
    'Describe la infraestructura en archivos, muestra qué cambiaría y recuerda lo que creó.',
    ['infra/terraform.tf', 'infra/main.tf', 'infra/variables.tf', 'infra/terraform.tfvars', 'infra/outputs.tf',
      'infra/modulos/equipo/main.tf', 'infra/modulos/equipo/variables.tf', 'infra/modulos/equipo/outputs.tf', 'infra/tests/equipo.tftest.hcl'], 'labs/terraform'),
  armar('api', 'API en Go',
    'Vende entradas con Gin y PostgreSQL, sin vender de más aunque muchos compren a la vez.',
    ['app/web/rutas.go', 'app/web/manejadores.go', 'app/web/intermedios.go', 'app/dominio/reserva.go', 'app/postgres/repositorio.go', 'app/postgres/migrar.go',
      'app/postgres/migraciones/001_inicial.sql', 'app/main.go', 'manifests/api.yaml'], 'labs/api'),
  armar('trazas', 'Logs y trazas',
    'Sigue una compra por todos los programas que toca, y encuentra dónde se fue el tiempo.',
    ['api/app/trazas/trazas.go', 'api/app/taquilla/taquilla.go', 'trazas/manifests/recolector.yml', 'trazas/manifests/recolector.yaml', 'trazas/manifests/conexion.yaml',
      'trazas/manifests/loki.yml', 'trazas/manifests/tempo.yml', 'observabilidad/manifests/fuentes.yml', 'trazas/manifests/taquilla.yaml'], 'labs'),
  armar('recuperacion', 'Recuperación',
    'Borra una base a propósito, vuélvela al segundo que elijas y mide cuánto se perdió.',
    ['manifests/postgres.yaml', 'manifests/guiones/archivar.sh', 'manifests/guiones/respaldar.sh', 'manifests/guiones/restaurar.sh', 'restaurar.yaml', 'manifests/guiones/probar.sh',
      'manifests/prueba.yaml', 'manifests/copia.yaml', 'manifests/guiones/preparar.sh', 'manifests/guiones/cajero.sh'], 'labs/recuperacion'),
]

const DE_KUBERNETES = ['deployment', 'daemonset', 'statefulset', 'autoescalado', 'seguridad', 'ingress', 'helm', 'gitops', 'diagnostico']

/** Los labs como se muestran: primero los de Kubernetes, en orden de estudio. Un lab que no esté en esa lista cae en el segundo grupo. */
export const grupos: { titulo: string; labs: Lab[] }[] = [
  { titulo: 'Kubernetes', labs: DE_KUBERNETES.map((id) => todos.find((l) => l.id === id)!) },
  { titulo: 'Otros labs', labs: todos.filter((l) => !DE_KUBERNETES.includes(l.id)) },
]
export const labs = grupos.flatMap((g) => g.labs)

export type Bloque = Anotacion & { rango: Rango }

const esHcl = (archivo: string) => /\.(tf|tfvars|hcl)$/.test(archivo)
export const ubicarEn = (archivo: string, fuente: string, ruta: string) =>
  (archivo.endsWith('.go') ? ubicarGo : esHcl(archivo) ? ubicarHcl : archivo.endsWith('.sql') ? ubicarSql : archivo.endsWith('.sh') ? ubicarGuion : esPlantilla(fuente) ? ubicarPlantilla : ubicar)(fuente, ruta)
export const colorearEn = (archivo: string) => (archivo.endsWith('.go') ? colorearGo : esHcl(archivo) ? colorearHcl : archivo.endsWith('.sql') ? colorearSql : archivo.endsWith('.sh') ? colorearGuion : colorear)

const calculados = new Map<string, Bloque[]>()

/** Los bloques explicados de un archivo, en el orden en que aparecen. Los archivos no cambian, así que se calcula una vez. */
export function bloquesDe(lab: Lab, archivo: string): Bloque[] {
  const clave = `${lab.id}/${archivo}`
  const previo = calculados.get(clave)
  if (previo) return previo
  const { fuente } = lab.archivos.find((a) => a.nombre === archivo)!
  const bloques = lab.anotaciones
    .filter((a) => a.archivo === archivo)
    .map((a) => ({ ...a, rango: ubicarEn(archivo, fuente, a.ruta)! }))
    .sort((a, b) => a.rango.desde - b.rango.desde)
  calculados.set(clave, bloques)
  return bloques
}

export const pendientes: { titulo: string; resumen: string }[] = []
