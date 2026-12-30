import { parse } from 'yaml'
import { ubicar, type Rango } from './yaml'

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

const fuentes = import.meta.glob<string>(['../../labs/**/*.{yaml,yml,md}', '../../.github/**/*.yml'], { query: '?raw', import: 'default', eager: true })

function leer(ruta: string): string {
  const fuente = fuentes[`../../${ruta}`]
  if (fuente === undefined) throw new Error(`Falta el archivo ${ruta}`)
  return fuente
}

/** Arma un lab desde labs/<id>/. Los archivos se muestran en el orden indicado y se nombran sin su carpeta. */
function armar(id: string, titulo: string, resumen: string, archivos: string[], carpeta = `labs/${id}/manifests`): Lab {
  return {
    id, titulo, resumen,
    carpeta,
    archivos: archivos.map((ruta) => ({ nombre: ruta.split('/').pop()!, fuente: leer(`${carpeta}/${ruta}`) })),
    anotaciones: parse(leer(`labs/${id}/anotaciones.yaml`)) as Anotacion[],
    guia: leer(`labs/${id}/README.md`),
  }
}

export const labs: Lab[] = [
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
]

export type Bloque = Anotacion & { rango: Rango }

const calculados = new Map<string, Bloque[]>()

/** Los bloques explicados de un archivo, en el orden en que aparecen. Los archivos no cambian, así que se calcula una vez. */
export function bloquesDe(lab: Lab, archivo: string): Bloque[] {
  const clave = `${lab.id}/${archivo}`
  const previo = calculados.get(clave)
  if (previo) return previo
  const { fuente } = lab.archivos.find((a) => a.nombre === archivo)!
  const bloques = lab.anotaciones
    .filter((a) => a.archivo === archivo)
    .map((a) => ({ ...a, rango: ubicar(fuente, a.ruta)! }))
    .sort((a, b) => a.rango.desde - b.rango.desde)
  calculados.set(clave, bloques)
  return bloques
}

export const pendientes: { titulo: string; resumen: string }[] = []
