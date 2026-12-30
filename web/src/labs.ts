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

const fuentes = import.meta.glob<string>('../../labs/**/*.{yaml,yml,md}', { query: '?raw', import: 'default', eager: true })

function leer(ruta: string): string {
  const fuente = fuentes[`../../labs/${ruta}`]
  if (fuente === undefined) throw new Error(`Falta el archivo labs/${ruta}`)
  return fuente
}

/** Arma un lab desde labs/<id>/. Los archivos se muestran en el orden indicado. */
function armar(id: string, titulo: string, resumen: string, archivos: string[]): Lab {
  return {
    id, titulo, resumen,
    carpeta: `labs/${id}/manifests`,
    archivos: archivos.map((nombre) => ({ nombre, fuente: leer(`${id}/manifests/${nombre}`) })),
    anotaciones: parse(leer(`${id}/anotaciones.yaml`)) as Anotacion[],
    guia: leer(`${id}/README.md`),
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
]

export type Bloque = Anotacion & { rango: Rango }

/** Los bloques explicados de un archivo, en el orden en que aparecen. */
export function bloquesDe(lab: Lab, archivo: string): Bloque[] {
  const { fuente } = lab.archivos.find((a) => a.nombre === archivo)!
  return lab.anotaciones
    .filter((a) => a.archivo === archivo)
    .map((a) => ({ ...a, rango: ubicar(fuente, a.ruta)! }))
    .sort((a, b) => a.rango.desde - b.rango.desde)
}

export const pendientes = [
  { titulo: 'CI/CD', resumen: 'Pruebas, escaneo e imágenes con GitHub Actions.' },
]
