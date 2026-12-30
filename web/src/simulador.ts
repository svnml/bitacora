/**
 * Versión reducida del controlador de Deployments, con maxSurge 1 y maxUnavailable 0.
 * Cada "paso" equivale a una vuelta del ciclo de reconciliación.
 */
export type Fase = 'iniciando' | 'lista' | 'fallando' | 'terminando'
export type Pod = { id: string; version: number; fase: Fase; pasos: number }
export type Estado = {
  replicas: number
  version: number
  anterior: number | null
  ultima: number
  rotas: number[]
  pods: Pod[]
  creados: number
  eventos: { n: number; texto: string }[]
}
export type Accion =
  | { tipo: 'paso' }
  | { tipo: 'escalar'; replicas: number }
  | { tipo: 'borrar'; id: string }
  | { tipo: 'publicar'; rota: boolean }
  | { tipo: 'volver' }
  | { tipo: 'reiniciar' }

const EXTRA = 1
export const MAX_REPLICAS = 6

const nombre = (n: number) => ((n * 7919 + 4801) % 46656).toString(36).padStart(3, '0')

export function inicial(): Estado {
  const pods = [1, 2, 3].map((n): Pod => ({ id: nombre(n), version: 1, fase: 'lista', pasos: 0 }))
  return {
    replicas: 3, version: 1, anterior: null, ultima: 1, rotas: [], pods, creados: 3,
    eventos: [{ n: 1, texto: 'Hay 3 pods listos y pediste 3. No hay nada que hacer.' }],
  }
}

function anotar(e: Estado, texto: string): Estado {
  return { ...e, eventos: [{ n: e.eventos[0]!.n + 1, texto }, ...e.eventos].slice(0, 5) }
}

const terminar = (e: Estado, ids: string[]): Estado => ({
  ...e,
  pods: e.pods.map((p) => (ids.includes(p.id) ? { ...p, fase: 'terminando', pasos: 0 } : p)),
})

export const activos = (e: Estado) => e.pods.filter((p) => p.fase !== 'terminando')
export const listos = (e: Estado) => e.pods.filter((p) => p.fase === 'lista')
export const estable = (e: Estado) =>
  e.pods.length === e.replicas && e.pods.every((p) => p.version === e.version && p.fase === 'lista')

function avanzarPods(e: Estado): Estado {
  let sig = e
  const pods: Pod[] = []
  for (const p of e.pods) {
    const pasos = p.pasos + 1
    if (p.fase === 'terminando' && pasos >= 2) continue
    if (p.fase === 'iniciando' && pasos >= 2) {
      const rota = e.rotas.includes(p.version)
      pods.push({ ...p, fase: rota ? 'fallando' : 'lista', pasos: 0 })
      sig = anotar(sig, rota
        ? `El pod ${p.id} no pasa la readinessProbe. No recibe tráfico y el despliegue se detiene.`
        : `El pod ${p.id} está listo. El Service empieza a enviarle tráfico.`)
    } else pods.push({ ...p, pasos })
  }
  return { ...sig, pods }
}

function reconciliar(e: Estado): Estado {
  const vivos = activos(e)
  const nuevos = vivos.filter((p) => p.version === e.version)
  const viejos = vivos.filter((p) => p.version !== e.version)

  const crear = Math.min(e.replicas - nuevos.length, e.replicas + (viejos.length ? EXTRA : 0) - vivos.length)
  if (crear > 0) {
    const pods = Array.from({ length: crear }, (_, i): Pod => (
      { id: nombre(e.creados + i + 1), version: e.version, fase: 'iniciando', pasos: 0 }))
    return anotar({ ...e, creados: e.creados + crear, pods: [...e.pods, ...pods] },
      `${crear === 1 ? 'Falta 1 pod' : `Faltan ${crear} pods`} de la v${e.version}. El ReplicaSet ${crear === 1 ? 'lo crea' : 'los crea'}.`)
  }

  // Primero se retiran los que no sirven; los listos solo si sobra capacidad.
  const inutiles = viejos.filter((p) => p.fase !== 'lista')
  if (inutiles.length) {
    return anotar(terminar(e, inutiles.map((p) => p.id)), 'Se retiran los pods de la otra versión que no estaban listos.')
  }
  const sobran = listos(e).length - e.replicas
  const retirar = viejos.slice(0, Math.max(0, sobran))
  if (retirar.length) {
    return anotar(terminar(e, retirar.map((p) => p.id)),
      `Hay capacidad de sobra, así que sale ${retirar.map((p) => `${p.id} (v${p.version})`).join(', ')}.`)
  }
  if (!viejos.length && nuevos.length > e.replicas) {
    const orden = [...nuevos].sort((a, b) => Number(a.fase === 'lista') - Number(b.fase === 'lista'))
    return terminar(e, orden.slice(0, nuevos.length - e.replicas).map((p) => p.id))
  }
  return e
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'paso':
      return reconciliar(avanzarPods(e))
    case 'escalar': {
      const replicas = Math.min(MAX_REPLICAS, Math.max(1, a.replicas))
      return replicas === e.replicas ? e : anotar({ ...e, replicas }, `Ahora pides ${replicas} ${replicas === 1 ? 'réplica' : 'réplicas'}.`)
    }
    case 'borrar': {
      const pod = e.pods.find((p) => p.id === a.id)
      if (!pod || pod.fase === 'terminando') return e
      return anotar(terminar(e, [a.id]), `Borraste el pod ${a.id}. Sale del Service y empieza a apagarse.`)
    }
    case 'publicar': {
      const version = e.ultima + 1
      return anotar(
        { ...e, version, ultima: version, anterior: e.version, rotas: a.rota ? [...e.rotas, version] : e.rotas },
        `Cambiaste la imagen a la v${version}. El Deployment crea un ReplicaSet nuevo.`)
    }
    case 'volver':
      return e.anterior === null ? e : anotar(
        { ...e, version: e.anterior, anterior: e.version },
        `Vuelves a la v${e.anterior}. Se reutiliza su ReplicaSet, que seguía guardado.`)
    case 'reiniciar':
      return inicial()
  }
}
