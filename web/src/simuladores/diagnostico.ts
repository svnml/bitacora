import casos from '../../../labs/diagnostico/casos.json'
import salidas from '../../../labs/diagnostico/salidas.json'
import type { Mando } from './mando'

/** Los mismos casos del clúster, con lo que kubectl mostró de verdad en cada uno. */
export type Caso = (typeof casos)[number]
export const PIEZAS = ['web', 'menu', 'almacen'] as const
export const GRUPOS: { nombre: string; consultas: { id: string; nombre: string }[] }[] = [
  { nombre: 'General', consultas: [
    { id: 'probar', nombre: 'Pedir la carta' }, { id: 'pods', nombre: 'pods' }, { id: 'deployments', nombre: 'deployments' }, { id: 'eventos', nombre: 'events' },
  ] },
  { nombre: 'Red', consultas: [
    { id: 'services', nombre: 'services' }, { id: 'endpointslices', nombre: 'endpointslices' }, { id: 'red', nombre: 'networkpolicies' },
  ] },
  { nombre: 'Ajustes', consultas: [{ id: 'config', nombre: 'configmaps' }, { id: 'cuota', nombre: 'resourcequota' }] },
  { nombre: 'Describe', consultas: PIEZAS.map((p) => ({ id: `describe-${p}`, nombre: p })) },
  { nombre: 'Logs', consultas: PIEZAS.map((p) => ({ id: `logs-${p}`, nombre: p })) },
]
export const CONSULTAS = GRUPOS.flatMap((g) => g.consultas.map((c) => c.id))

export type Estado = {
  id: string
  opciones: string[]
  actual: string | null
  vistas: string[]
  pistas: number
  fallidas: string[]
  resuelto: boolean
  resueltos: string[]
}
export type Accion =
  | { tipo: 'ver'; consulta: string }
  | { tipo: 'pista' }
  | { tipo: 'responder'; id: string }
  | { tipo: 'nuevo'; azar: number }

export const TOTAL = casos.length
export const casoDe = (id: string): Caso => casos.find((c) => c.id === id)!
export const salidaDe = (e: Estado) => (e.actual ? (salidas as Record<string, Record<string, string>>)[e.id]![e.actual]! : null)

/** azar va de 0 a 1. Elige entre los casos sin resolver y nunca repite el que se acaba de ver. */
function abrir(azar: number, resueltos: string[], previo?: string): Estado {
  const quedan = casos.filter((c) => !resueltos.includes(c.id))
  const base = quedan.length ? quedan : casos
  const posibles = base.length > 1 ? base.filter((c) => c.id !== previo) : base
  const caso = posibles[Math.floor(azar * posibles.length)]!
  const opciones = [...caso.confunde]
  opciones.splice(Math.floor(azar * 997) % (opciones.length + 1), 0, caso.id)
  return { id: caso.id, opciones, actual: null, vistas: [], pistas: 0, fallidas: [], resuelto: false, resueltos: quedan.length ? resueltos : [] }
}
export const inicial = (azar: number = Math.random()): Estado => abrir(azar, [])

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'ver': return { ...e, actual: a.consulta, vistas: e.vistas.includes(a.consulta) ? e.vistas : [...e.vistas, a.consulta] }
    case 'pista': return e.resuelto ? e : { ...e, pistas: Math.min(e.pistas + 1, casoDe(e.id).pistas.length) }
    case 'responder':
      if (e.resuelto || e.fallidas.includes(a.id) || !e.opciones.includes(a.id)) return e
      return a.id === e.id ? { ...e, resuelto: true, resueltos: [...e.resueltos, e.id] } : { ...e, fallidas: [...e.fallidas, a.id] }
    case 'nuevo': return abrir(a.azar, e.resueltos, e.id)
  }
}

const RECURSOS: [RegExp, string][] = [
  [/^(po|pods?)$/, 'pods'], [/^(deploy|deployments?)$/, 'deployments'], [/^(svc|services?)$/, 'services'],
  [/^(endpointslices?|endpoints|ep)$/, 'endpointslices'], [/^(ev|events?)$/, 'eventos'], [/^(netpol|networkpolic(y|ies))$/, 'red'],
  [/^(quota|resourcequotas?)$/, 'cuota'], [/^(cm|configmaps?)$/, 'config'],
]
const recurso = (t = '') => RECURSOS.find(([r]) => r.test(t))?.[1]
const pieza = (t = '') => PIEZAS.find((p) => t.replace(/^\w+\//, '').split('-')[0] === p)

function consultaDe(args: string[]): string | null {
  const [verbo, ...resto] = args.filter((a, i) => a !== '-n' && args[i - 1] !== '-n' && !a.startsWith('-'))
  if (verbo === 'get') return recurso(resto[0]) ?? null
  if (verbo === 'logs') { const p = pieza(resto[0]); return p ? `logs-${p}` : null }
  if (verbo !== 'describe') return null
  const [tipo, nombre] = resto[0]?.includes('/') ? resto[0].split('/') : resto
  const r = recurso(tipo)
  if (r === 'red' || r === 'cuota' || r === 'config') return r
  const p = r === 'pods' ? pieza(nombre) : undefined
  return p ? `describe-${p}` : null
}

export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: kubectl get pods, kubectl describe pod menu, kubectl logs web, probar, pista, responder 2, caso',
  ordenes: {
    kubectl(args, _, enviar) {
      const consulta = consultaDe(args)
      if (!consulta) return null
      enviar({ tipo: 'ver', consulta })
      return []
    },
    probar(_, __, enviar) { enviar({ tipo: 'ver', consulta: 'probar' }); return [] },
    pista(_, e, enviar) {
      const p = casoDe(e.id).pistas[e.pistas]
      if (e.resuelto || !p) return ['No quedan pistas.']
      enviar({ tipo: 'pista' })
      return [p]
    },
    responder(args, e, enviar) {
      const id = e.opciones[Number(args[0]) - 1]
      if (!id) return [`Elige de 1 a ${e.opciones.length}, por ejemplo: responder 2`]
      if (e.resuelto) return ['Este caso ya está resuelto. Abre otro con: caso']
      enviar({ tipo: 'responder', id })
      return [id === e.id ? 'Correcto.' : 'No es esa.']
    },
    caso(_, __, enviar) { enviar({ tipo: 'nuevo', azar: Math.random() }); return ['Caso nuevo.'] },
  },
  opciones(orden, previos, e) {
    if (orden === 'responder') return previos.length ? [] : e.opciones.map((_, i) => String(i + 1))
    if (orden !== 'kubectl') return []
    if (!previos.length) return ['get', 'describe', 'logs']
    if (previos[0] === 'get') return previos.length > 1 ? [] : ['pods', 'deployments', 'services', 'endpointslices', 'events', 'networkpolicies', 'resourcequota', 'configmaps']
    if (previos[0] === 'logs') return previos.length > 1 ? [] : [...PIEZAS]
    if (previos[0] !== 'describe') return []
    return previos.length === 1 ? ['pod', 'networkpolicies', 'resourcequota', 'configmaps'] : previos.length === 2 && previos[1] === 'pod' ? [...PIEZAS] : []
  },
}
