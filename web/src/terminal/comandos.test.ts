import { beforeEach, expect, it, vi } from 'vitest'
import { bloquesDe, labs } from '../labs'
import * as DS from '../simuladores/daemonset'
import * as D from '../simuladores/deployment'
import * as O from '../simuladores/observabilidad'
import * as I from '../simuladores/ingress'
import * as C from '../simuladores/cicd'
import * as Q from '../simuladores/colas'
import * as SS from '../simuladores/statefulset'
import * as SG from '../simuladores/seguridad'
import * as DG from '../simuladores/diagnostico'
import * as G from '../simuladores/gitops'
import * as H from '../simuladores/helm'
import * as TF from '../simuladores/terraform'
import * as AP from '../simuladores/api'
import * as TZ from '../simuladores/trazas'
import * as RE from '../simuladores/recuperacion'
import * as A from '../simuladores/autoescalado'
import { COMANDOS, completar, ejecutar, type Contexto } from './comandos'

let c: Contexto
const en = (id: string | null) => {
  const lab = labs.find((l) => l.id === id) ?? null
  c = {
    lab, seccion: lab && 'que-es', letra: 2, letraMax: 5, ponerLetra: vi.fn(), seleccion: lab && { archivo: lab.archivos[0]!.nombre, bloque: 0 }, efecto: true, brillo: 6,
    deployment: { e: D.inicial(), enviar: vi.fn() }, daemonset: { e: DS.inicial(), enviar: vi.fn() }, observabilidad: { e: O.inicial(), enviar: vi.fn() }, ingress: { e: I.inicial(), enviar: vi.fn() }, cicd: { e: C.inicial(), enviar: vi.fn() }, colas: { e: Q.inicial(), enviar: vi.fn() }, statefulset: { e: SS.inicial(), enviar: vi.fn() }, seguridad: { e: SG.inicial(), enviar: vi.fn() }, autoescalado: { e: A.inicial(), enviar: vi.fn() }, gitops: { e: G.inicial(), enviar: vi.fn() }, diagnostico: { e: DG.inicial(0), enviar: vi.fn() }, helm: { e: H.inicial(), enviar: vi.fn() }, terraform: { e: TF.inicial(), enviar: vi.fn() }, api: { e: AP.inicial(), enviar: vi.fn() }, trazas: { e: TZ.inicial(), enviar: vi.fn() }, recuperacion: { e: RE.inicial(), enviar: vi.fn() },
    abrir: vi.fn(),
    irA: vi.fn(), elegir: vi.fn(), ponerEfecto: vi.fn(), ponerBrillo: vi.fn(), limpiar: vi.fn(),
  }
}
beforeEach(() => en('deployment'))

it('ningún comando empieza con Z ni X, que con la línea vacía eligen el menú o el lab', () => {
  expect(COMANDOS.filter((x) => /^[zx]/i.test(x))).toEqual([])
})

it('ls agrupa los labs y el número que muestra es el que abre cd', () => {
  en(null)
  const lista = ejecutar('ls', c)
  expect(lista[0]).toBe('Kubernetes')
  expect(lista).toContain('Otros labs')
  const filas = lista.filter((f) => /^ +\d/.test(f)).map((f) => f.trim().split(/ +/))
  expect(filas).toHaveLength(labs.length)
  for (const [n, id] of filas) { ejecutar(`cd ${n}`, c); expect(c.abrir).toHaveBeenLastCalledWith(id, undefined) }
})

it('navega entre labs y secciones', () => {
  ejecutar('cd daemonset', c); expect(c.abrir).toHaveBeenLastCalledWith('daemonset', undefined)
  ejecutar('cd 1', c); expect(c.abrir).toHaveBeenLastCalledWith('deployment', undefined)
  ejecutar('cd ..', c); expect(c.abrir).toHaveBeenLastCalledWith(null)
  expect(ejecutar('cd nada', c)[0]).toContain('No existe')
  ejecutar('cd daemonset/romper', c); expect(c.abrir).toHaveBeenLastCalledWith('daemonset', 'romper')
  ejecutar('ir código', c); expect(c.irA).toHaveBeenLastCalledWith('codigo', 0)
  ejecutar('ir romper 3', c); expect(c.irA).toHaveBeenLastCalledWith('romper', 3)
  ejecutar('cd simulador', c); expect(c.irA).toHaveBeenLastCalledWith('simulador')
})

it('explica campos sin importar mayúsculas y también los de otro archivo', () => {
  ejecutar('explica livenessprobe', c)
  const bloque = bloquesDe(c.lab!, 'deployment.yaml').findIndex((b) => b.ruta.endsWith('livenessProbe'))
  expect(c.elegir).toHaveBeenLastCalledWith({ archivo: 'deployment.yaml', bloque })
  expect(ejecutar('explica type', c)[0]).toContain('service.yaml')
  expect(ejecutar('explica nada', c)[0]).toContain('no tiene explicación')
})

it('todos los campos que ofrece Tab se pueden explicar', () => {
  for (const { id } of labs) {
    en(id)
    for (const campo of completar('explica ', c).opciones) expect(ejecutar(`explica ${campo}`, c)[0]).toMatch(/línea \d+/)
  }
})

it('kubectl maneja el simulador del lab abierto', () => {
  const pod = `web-${c.deployment.e.pods[0]!.id}`
  expect(ejecutar('kubectl get pods', c)).toHaveLength(4)
  ejecutar(`kubectl delete pod ${pod}`, c)
  expect(c.deployment.enviar).toHaveBeenLastCalledWith({ tipo: 'borrar', id: pod.slice(4) })
  ejecutar('kubectl scale deployment web --replicas=5', c)
  expect(c.deployment.enviar).toHaveBeenLastCalledWith({ tipo: 'escalar', replicas: 5 })
  expect(ejecutar('kubectl scale deployment web --replicas=99', c)[0]).toContain('entre 1 y')
  en('daemonset')
  expect(ejecutar('kubectl scale daemonset x --replicas=2', c)[0]).toContain('no se escala')
  expect(ejecutar('k get nodes', c)).toHaveLength(4)
})

it('avisa cuando falta abrir un lab o el comando no existe', () => {
  en(null)
  for (const o of ['cat service.yaml', 'explica replicas', 'sig', 'publicar', 'kubectl get pods', 'ir preguntas']) expect(ejecutar(o, c)[0]).toContain('cd deployment')
  expect(ejecutar('sudo rm', c)[0]).toContain('No existe el comando')
})

it('completa con Tab', () => {
  expect(completar('exp', c)).toEqual({ linea: 'explica ', opciones: [] })
  expect(completar('cd da', c).linea).toBe('cd daemonset ')
  expect(completar('explica liven', c).linea).toBe('explica livenessProbe ')
  expect(completar('c', c).opciones).toEqual(['cd', 'cat', 'consulta', 'curl', 'correr', 'caer', 'carga', 'commit', 'caso', 'cortar', 'causa', 'copias', 'crt'])
  expect(completar('kubectl scale deployment web ', c).linea).toBe('kubectl scale deployment web --replicas=')
})

it('ajusta el brillo solo dentro del rango', () => {
  ejecutar('brillo 8', c); expect(c.ponerBrillo).toHaveBeenLastCalledWith(8)
  for (const o of ['brillo', 'brillo 0', 'brillo 11', 'brillo x']) expect(ejecutar(o, c)[0]).toContain('de 1 a 10')
  expect(c.ponerBrillo).toHaveBeenCalledTimes(1)
})

it('cambia el tamaño de letra sin pasarse de los extremos', () => {
  ejecutar('letra +', c); expect(c.ponerLetra).toHaveBeenLastCalledWith(3)
  c.letra = 5; expect(ejecutar('letra +', c)[0]).toContain('máximo')
  c.letra = 1; expect(ejecutar('letra -', c)[0]).toContain('mínimo')
  expect(c.ponerLetra).toHaveBeenCalledTimes(1)
})

it('en observabilidad consulta y cambia objetivos', () => {
  expect(ejecutar('consulta up', c)[0]).toContain('cd observabilidad')
  en('observabilidad')
  expect(ejecutar('consulta up', c)).toHaveLength(3)
  expect(ejecutar('consulta up == 0', c)).toEqual(['(sin resultados)'])
  expect(ejecutar('consulta count(up)', c)).toEqual(['{}  3'])
  ejecutar('quitar agent-1', c)
  expect(c.observabilidad.enviar).toHaveBeenLastCalledWith({ tipo: 'cambiar', nombre: 'agent-1', situacion: 'ausente' })
  expect(ejecutar('quitar web', c)[0]).toContain('fallar web')
  expect(ejecutar('kubectl get pods', c)[0]).toContain('no usa pods')
})

it('en ingress sigue peticiones y provoca fallas', () => {
  expect(ejecutar('curl https://bitacora.localhost', c)[0]).toContain('cd ingress')
  en('ingress')
  expect(ejecutar('curl https://bitacora.localhost:8443/labs', c)).toEqual(['200 OK'])
  expect(ejecutar('curl -k https://otra.localhost', c)).toHaveLength(2)
  expect(ejecutar('curl bitacora.localhost', c)[0]).toContain('301')
  expect(ejecutar('curl https://google.com', c)[0]).toContain('conoce estos nombres')
  ejecutar('fallar pods', c)
  expect(c.ingress.enviar).toHaveBeenLastCalledWith({ tipo: 'falla', id: 'pods', activa: true })
  ejecutar('volver pods', c)
  expect(c.ingress.enviar).toHaveBeenLastCalledWith({ tipo: 'falla', id: 'pods', activa: false })
  expect(ejecutar('fallar agent-0', c)[0]).toContain('certificado')
  expect(ejecutar('publicar', c)[0]).toContain('curl')
})

it('en cicd ejecuta el pipeline y provoca fallas', () => {
  expect(ejecutar('correr main', c)[0]).toContain('cd cicd')
  en('cicd')
  ejecutar('correr main', c); expect(c.cicd.enviar).toHaveBeenLastCalledWith({ tipo: 'correr', evento: 'main' })
  ejecutar('fallar yaml', c); expect(c.cicd.enviar).toHaveBeenLastCalledWith({ tipo: 'falla', id: 'yaml', activa: true })
  expect(ejecutar('correr tag', c)[0]).toContain('correr pr')
  expect(ejecutar('fallar nada', c)[0]).toContain('vulnerable')
})

it('en colas envía mensajes y muestra el estado', () => {
  expect(ejecutar('enviar pedido', c)[0]).toContain('cd colas')
  en('colas')
  ejecutar('enviar', c); expect(c.colas.enviar).toHaveBeenLastCalledWith({ tipo: 'enviar', clase: 'normal' })
  ejecutar('enviar defectuoso', c); expect(c.colas.enviar).toHaveBeenLastCalledWith({ tipo: 'enviar', clase: 'defectuoso' })
  ejecutar('caer', c); expect(c.colas.enviar).toHaveBeenLastCalledWith({ tipo: 'caer' })
  ejecutar('devolver', c); expect(c.colas.enviar).toHaveBeenLastCalledWith({ tipo: 'devolver' })
  expect(ejecutar('enviar nada', c)[0]).toContain('repetido')
  expect(ejecutar('estado', c)).toHaveLength(5)
})

it('en statefulset maneja pods y volúmenes', () => {
  expect(ejecutar('escribir', c)[0]).toContain('cd statefulset')
  en('statefulset')
  expect(ejecutar('kubectl get pods', c)).toEqual(['postgres-0   Running'])
  ejecutar('k scale statefulset postgres --replicas=3', c); expect(c.statefulset.enviar).toHaveBeenLastCalledWith({ tipo: 'escalar', replicas: 3 })
  expect(ejecutar('kubectl scale statefulset postgres', c)[0]).toContain('entre 0 y 3')
  ejecutar('kubectl delete pod postgres-0', c); expect(c.statefulset.enviar).toHaveBeenLastCalledWith({ tipo: 'borrar', i: 0 })
  expect(ejecutar('kubectl delete pod postgres-2', c)[0]).toContain('No existe')
  expect(ejecutar('kubectl delete pvc datos-postgres-0', c)[0]).toContain('en uso')
  expect(completar('kubectl delete pvc ', c).linea).toBe('kubectl delete pvc datos-postgres-0 ')
  expect(ejecutar('kubectl drain', c)[0]).toContain('Prueba')
  expect(ejecutar('publicar', c)[0]).toContain('Prueba')
})

it('en seguridad prueba accesos y quita reglas', () => {
  en('seguridad')
  expect(ejecutar('probar panel api', c)[0]).toContain('200')
  expect(ejecutar('probar panel secretos', c)[0]).toContain('403')
  expect(ejecutar('probar nadie', c)[0]).toContain('Usa: probar')
  ejecutar('quitar dns', c); expect(c.seguridad.enviar).toHaveBeenLastCalledWith({ tipo: 'regla', id: 'dns', activa: false })
  ejecutar('volver RoleBinding', c); expect(c.seguridad.enviar).toHaveBeenLastCalledWith({ tipo: 'regla', id: 'binding', activa: true })
  expect(completar('probar panel ', c).opciones).toContain('secretos')
  expect(ejecutar('kubectl get pods', c)[0]).toContain('Prueba')
})

it('en autoescalado cambia la carga', () => {
  en('autoescalado')
  ejecutar('carga 3', c); expect(c.autoescalado.enviar).toHaveBeenLastCalledWith({ tipo: 'carga', n: 3 })
  for (const o of ['carga', 'carga 9', 'carga x']) expect(ejecutar(o, c)[0]).toContain('de 0 a 5')
  expect(ejecutar('kubectl get hpa', c)[1]).toContain('cpu: 0%/60%')
  ejecutar('quitar requests', c); expect(c.autoescalado.enviar).toHaveBeenLastCalledWith({ tipo: 'requests', valor: false })
})

it('en gitops sube cambios y se salta Git', () => {
  expect(ejecutar('commit version', c)[0]).toContain('cd gitops')
  en('gitops')
  ejecutar('commit roto', c); expect(c.gitops.enviar).toHaveBeenLastCalledWith({ tipo: 'commit', cambio: 'roto' })
  expect(ejecutar('commit nada', c)[0]).toContain('Usa: commit')
  ejecutar('kubectl scale deployment tienda --replicas=5', c); expect(c.gitops.enviar).toHaveBeenLastCalledWith({ tipo: 'escalar', replicas: 5 })
  ejecutar('quitar selfHeal', c); expect(c.gitops.enviar).toHaveBeenLastCalledWith({ tipo: 'opcion', id: 'selfHeal', activa: false })
  expect(ejecutar('estado', c)[0]).toContain('Synced')
})

it('en diagnóstico consulta el caso con kubectl', () => {
  expect(ejecutar('pista', c)[0]).toContain('cd diagnostico')
  en('diagnostico')
  const ve = (orden: string, consulta: string) => { ejecutar(orden, c); expect(c.diagnostico.enviar).toHaveBeenLastCalledWith({ tipo: 'ver', consulta }) }
  ve('kubectl get pods', 'pods')
  ve('kubectl -n cafeteria get svc', 'services')
  ve('kubectl describe pod menu-6c7bbd7cd5-67nfh', 'describe-menu')
  ve('kubectl logs deployment/web', 'logs-web')
  ve('kubectl describe networkpolicies', 'red')
  expect(ejecutar('kubectl delete pod web', c)[0]).toContain('Prueba:')
  expect(ejecutar('responder 9', c)[0]).toContain('de 1 a 4')
  ejecutar('responder 1', c); expect(c.diagnostico.enviar).toHaveBeenLastCalledWith({ tipo: 'responder', id: c.diagnostico.e.opciones[0] })
  expect(completar('kubectl describe pod ', c).opciones).toEqual(['web', 'menu', 'almacen'])
})

it('en helm actualiza y vuelve atrás', () => {
  expect(ejecutar('helm history', c)[0]).toContain('cd helm')
  en('helm')
  ejecutar('helm upgrade libreria chart --set replicas=5', c); expect(c.helm.enviar).toHaveBeenLastCalledWith({ tipo: 'actualizar', opciones: ['replicas'] })
  ejecutar('cortar', c); expect(c.helm.enviar).toHaveBeenLastCalledWith({ tipo: 'actualizar', cortar: true })
  expect(ejecutar('helm history libreria', c)[0]).toContain('deployed')
  expect(ejecutar('helm lint', c)[0]).toContain('Prueba:')
  expect(completar('helm rollback libreria ', c).linea).toBe('helm rollback libreria 1 ')
})

it('en terraform edita, corta y desbloquea', () => {
  expect(ejecutar('terraform plan', c)[0]).toContain('cd terraform')
  en('terraform')
  ejecutar('editar agregar', c); expect(c.terraform.enviar).toHaveBeenLastCalledWith({ tipo: 'cambio', id: 'agregar', activo: true })
  ejecutar('mano borrar', c); expect(c.terraform.enviar).toHaveBeenLastCalledWith({ tipo: 'mano', id: 'borrar' })
  // "cortar" existe en dos labs: manda el que está abierto.
  ejecutar('cortar', c); expect(c.terraform.enviar).toHaveBeenLastCalledWith({ tipo: 'cortar' })
  expect(ejecutar('terraform fmt', c)[0]).toContain('Prueba:')
  expect(completar('terraform state ', c).linea).toBe('terraform state list ')
})

it('en api avanza a cada cliente', () => {
  expect(ejecutar('avanzar ana', c)[0]).toContain('cd api')
  en('api')
  ejecutar('avanzar ana', c); expect(c.api.enviar).toHaveBeenLastCalledWith({ tipo: 'avanzar', quien: 'ana' })
  ejecutar('quitar control', c); expect(c.api.enviar).toHaveBeenLastCalledWith({ tipo: 'regla', id: 'control', activa: false })
  expect(ejecutar('kubectl get pods', c)[0]).toContain('Prueba:')
  expect(completar('avanzar b', c).linea).toBe('avanzar beto ')
})

it('en trazas abre, mira y responde', () => {
  expect(ejecutar('traza 2', c)[0]).toContain('cd trazas')
  en('trazas')
  ejecutar('traza 2', c); expect(c.trazas.enviar).toHaveBeenLastCalledWith({ tipo: 'caso', n: 1 })
  expect(ejecutar('causa conexiones', c)[0]).toContain('Correcto')
  expect(completar('causa cons', c).linea).toBe('causa consulta ')
})

it('en recuperacion elige estrategia y hora', () => {
  expect(ejecutar('desastre disco', c)[0]).toContain('cd recuperacion')
  en('recuperacion')
  ejecutar('estrategia continua', c); expect(c.recuperacion.enviar).toHaveBeenLastCalledWith({ tipo: 'estrategia', id: 'continua' })
  expect(completar('desastre b', c).linea).toBe('desastre borrado ')
})
