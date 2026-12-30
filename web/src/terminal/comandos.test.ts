import { beforeEach, expect, it, vi } from 'vitest'
import { bloquesDe, labs } from '../labs'
import * as DS from '../simuladores/daemonset'
import * as D from '../simuladores/deployment'
import * as O from '../simuladores/observabilidad'
import * as I from '../simuladores/ingress'
import * as C from '../simuladores/cicd'
import * as Q from '../simuladores/colas'
import { completar, ejecutar, type Contexto } from './comandos'

let c: Contexto
const en = (id: string | null) => {
  const lab = labs.find((l) => l.id === id) ?? null
  c = {
    lab, seccion: lab && 'que-es', letra: 2, letraMax: 5, ponerLetra: vi.fn(), seleccion: lab && { archivo: lab.archivos[0]!.nombre, bloque: 0 }, efecto: true, brillo: 6,
    deployment: { e: D.inicial(), enviar: vi.fn() }, daemonset: { e: DS.inicial(), enviar: vi.fn() }, observabilidad: { e: O.inicial(), enviar: vi.fn() }, ingress: { e: I.inicial(), enviar: vi.fn() }, cicd: { e: C.inicial(), enviar: vi.fn() }, colas: { e: Q.inicial(), enviar: vi.fn() },
    abrir: vi.fn(),
    irA: vi.fn(), elegir: vi.fn(), ponerEfecto: vi.fn(), ponerBrillo: vi.fn(), limpiar: vi.fn(),
  }
}
beforeEach(() => en('deployment'))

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
  expect(completar('c', c).opciones).toEqual(['cd', 'cat', 'consulta', 'curl', 'correr', 'caer', 'crt'])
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
