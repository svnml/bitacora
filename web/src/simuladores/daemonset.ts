import type { Evento, Fase } from './comun'

/**
 * Versión reducida del controlador de DaemonSets, con maxUnavailable 1.
 * No hay "replicas": la cantidad de pods sale de los nodos.
 */
export type Pod = { id: string; version: number; fase: Fase; pasos: number }
export type Nodo = { nombre: string; control: boolean; pod: Pod | null }
export type Estado = {
  nodos: Nodo[]
  tolera: boolean
  version: number
  rotas: number[]
  creados: number
  agregados: number
  eventos: Evento[]
}
export type Accion =
  | { tipo: 'paso' }
  | { tipo: 'agregarNodo' }
  | { tipo: 'quitarNodo' }
  | { tipo: 'tolerar'; valor: boolean }
  | { tipo: 'borrar'; id: string }
  | { tipo: 'publicar'; rota: boolean }
  | { tipo: 'reiniciar' }

export const MAX_NODOS = 6

const nombre = (n: number) => ((n * 7919 + 9203) % 46656).toString(36).padStart(3, '0')

export function inicial(): Estado {
  const nodo = (n: number, nom: string, control = false): Nodo =>
    ({ nombre: nom, control, pod: { id: nombre(n), version: 1, fase: 'lista', pasos: 0 } })
  return {
    nodos: [nodo(1, 'server-0', true), nodo(2, 'agent-0'), nodo(3, 'agent-1')],
    tolera: true, version: 1, rotas: [], creados: 3, agregados: 0,
    eventos: [{ n: 1, texto: 'Hay 3 nodos y cada uno tiene su pod. No hay nada que hacer.' }],
  }
}

/** El nodo de control tiene un taint NoSchedule: solo entra quien lo tolera. */
export const admite = (e: Estado, n: Nodo) => !n.control || e.tolera
export const deseados = (e: Estado) => e.nodos.filter((n) => admite(e, n)).length
export const listos = (e: Estado) => e.nodos.filter((n) => n.pod?.fase === 'lista').length
export const estable = (e: Estado) =>
  e.nodos.every((n) => admite(e, n) ? n.pod?.fase === 'lista' && n.pod.version === e.version : !n.pod)

const anotar = (e: Estado, texto: string): Estado =>
  ({ ...e, eventos: [{ n: e.eventos[0]!.n + 1, texto }, ...e.eventos].slice(0, 5) })

const cambiarPod = (e: Estado, nodo: string, pod: Pod | null): Estado =>
  ({ ...e, nodos: e.nodos.map((n) => (n.nombre === nodo ? { ...n, pod } : n)) })

function avanzarPods(e: Estado): Estado {
  let sig = e
  for (const n of e.nodos) {
    if (!n.pod) continue
    const p = { ...n.pod, pasos: n.pod.pasos + 1 }
    if (p.fase === 'terminando' && p.pasos >= 2) sig = cambiarPod(sig, n.nombre, null)
    else if (p.fase === 'iniciando' && p.pasos >= 2) {
      const rota = e.rotas.includes(p.version)
      sig = anotar(cambiarPod(sig, n.nombre, { ...p, fase: rota ? 'fallando' : 'lista', pasos: 0 }), rota
        ? `El pod de ${n.nombre} no queda listo. El despliegue se detiene y ese nodo queda sin métricas.`
        : `El pod de ${n.nombre} está listo.`)
    } else sig = cambiarPod(sig, n.nombre, p)
  }
  return sig
}

function reconciliar(e: Estado): Estado {
  let sig = e
  for (const n of e.nodos) {
    if (n.pod || !admite(e, n)) continue
    const creados = sig.creados + 1
    sig = anotar({ ...cambiarPod(sig, n.nombre, { id: nombre(creados), version: e.version, fase: 'iniciando', pasos: 0 }), creados },
      `${n.nombre} no tiene pod. Se crea uno de la v${e.version} para ese nodo.`)
  }
  if (sig !== e) return sig

  // Los pods antiguos que ya no funcionan se reemplazan sin gastar el margen de maxUnavailable.
  const viejos = e.nodos.filter((n) => n.pod && n.pod.fase !== 'terminando' && (n.pod.version !== e.version || !admite(e, n)))
  const caidos = e.nodos.filter((n) => admite(e, n) && n.pod?.fase !== 'lista').length
  const turno = viejos.find((n) => n.pod!.fase !== 'lista' || !admite(e, n)) ?? (caidos < 1 ? viejos[0] : undefined)
  if (!turno) return e
  return anotar(cambiarPod(e, turno.nombre, { ...turno.pod!, fase: 'terminando', pasos: 0 }), admite(e, turno)
    ? `Se retira el pod de ${turno.nombre} antes de crear su reemplazo. Va un nodo a la vez.`
    : `${turno.nombre} tiene un taint que el pod ya no tolera. Se retira y no se repone.`)
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'paso':
      return reconciliar(avanzarPods(e))
    case 'agregarNodo': {
      if (e.nodos.length >= MAX_NODOS) return e
      const agregados = e.agregados + 1
      const nom = `agent-${agregados + 1}`
      return anotar({ ...e, agregados, nodos: [...e.nodos, { nombre: nom, control: false, pod: null }] }, `Se unió el nodo ${nom} al clúster.`)
    }
    case 'quitarNodo': {
      const ultimo = e.nodos.at(-1)!
      return e.nodos.length <= 2 ? e : anotar({ ...e, nodos: e.nodos.slice(0, -1) }, `Salió el nodo ${ultimo.nombre}. Su pod se va con él y no se crea en otro lado.`)
    }
    case 'tolerar': {
      if (a.valor === e.tolera) return e
      const version = e.version + 1
      // La imagen no cambia: si estaba rota, lo sigue estando.
      const rotas = e.rotas.includes(e.version) ? [...e.rotas, version] : e.rotas
      return anotar({ ...e, tolera: a.valor, version, rotas }, a.valor
        ? 'Agregaste la toleration. El molde cambió, así que se actualizan todos los pods.'
        : 'Quitaste la toleration. El molde cambió, así que se actualizan todos los pods.')
    }
    case 'borrar': {
      const n = e.nodos.find((x) => x.pod?.id === a.id)
      if (!n || n.pod!.fase === 'terminando') return e
      return anotar(cambiarPod(e, n.nombre, { ...n.pod!, fase: 'terminando', pasos: 0 }), `Borraste el pod de ${n.nombre}. El reemplazo irá al mismo nodo.`)
    }
    case 'publicar': {
      const version = e.version + 1
      return anotar({ ...e, version, rotas: a.rota ? [...e.rotas, version] : e.rotas }, `Cambiaste la imagen a la v${version}.`)
    }
    case 'reiniciar':
      return inicial()
  }
}
