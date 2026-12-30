import { parse } from 'yaml'
import anotacionesDeployment from '../../labs/deployment/anotaciones.yaml?raw'
import guiaDeployment from '../../labs/deployment/README.md?raw'
import deployment from '../../labs/deployment/manifests/deployment.yaml?raw'
import namespace from '../../labs/deployment/manifests/namespace.yaml?raw'
import service from '../../labs/deployment/manifests/service.yaml?raw'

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

export const labs: Lab[] = [
  {
    id: 'deployment',
    titulo: 'Deployment',
    resumen:
      'Mantiene corriendo la cantidad de copias que pediste y cambia de versión sin cortar el servicio.',
    carpeta: 'labs/deployment/manifests',
    archivos: [
      { nombre: 'deployment.yaml', fuente: deployment },
      { nombre: 'service.yaml', fuente: service },
      { nombre: 'namespace.yaml', fuente: namespace },
    ],
    anotaciones: parse(anotacionesDeployment) as Anotacion[],
    guia: guiaDeployment,
  },
]

export const pendientes = [
  { titulo: 'DaemonSet', resumen: 'Un pod por nodo, con node-exporter.' },
  { titulo: 'Observabilidad', resumen: 'Prometheus, Grafana y una alerta.' },
  { titulo: 'Ingress con TLS', resumen: 'Entrada HTTPS al clúster.' },
  { titulo: 'CI/CD', resumen: 'Pruebas, escaneo e imágenes con GitHub Actions.' },
]
