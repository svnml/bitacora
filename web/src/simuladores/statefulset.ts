import type { Evento, Fase } from './comun'
import type { Mando } from './mando'

/** Versión reducida de un StatefulSet: orden, nombres fijos y un volumen por pod. */
export type Ordinal = { fase: Fase | null; faltan: number; volumen: boolean; filas: number }
export type Estado = { replicas: number; ordinales: Ordinal[]; turno: number; eventos: Evento[]; n: number }
export type Accion =
  | { tipo: 'paso' }
  | { tipo: 'escalar'; replicas: number }
  | { tipo: 'borrar'; i: number }
  | { tipo: 'borrarVolumen'; i: number }
  | { tipo: 'escribir'; por: 'servicio' | 'pod' }
  | { tipo: 'reiniciar' }

export const MAX_REPLICAS = 3
const DEMORA = 2

export const inicial = (): Estado => ({
  replicas: 1, turno: 0, n: 1, eventos: [{ n: 1, texto: 'postgres-0 está listo, con su volumen.' }],
  ordinales: [{ fase: 'lista', faltan: 0, volumen: true, filas: 2 }, ...Array.from({ length: MAX_REPLICAS - 1 }, () => ({ fase: null, faltan: 0, volumen: false, filas: 0 }))],
})

export const listos = (e: Estado) => e.ordinales.flatMap((o, i) => (o.fase === 'lista' ? [i] : []))
const anotar = (e: Estado, texto: string): Estado => ({ ...e, n: e.n + 1, eventos: [{ n: e.n + 1, texto }, ...e.eventos].slice(0, 5) })
const poner = (e: Estado, i: number, o: Partial<Ordinal>): Estado => ({ ...e, ordinales: e.ordinales.map((x, j) => (j === i ? { ...x, ...o } : x)) })
export const estable = (e: Estado) => e.ordinales.every((o, i) => o.fase === (i < e.replicas ? 'lista' : null))

function paso(e: Estado): Estado {
  let sig = e
  e.ordinales.forEach((o, i) => {
    if (o.fase !== 'iniciando' && o.fase !== 'terminando') return
    if (o.faltan > 1) { sig = poner(sig, i, { faltan: o.faltan - 1 }); return }
    sig = o.fase === 'iniciando' ? anotar(poner(sig, i, { fase: 'lista', faltan: 0 }), `postgres-${i} está listo.`) : poner(sig, i, { fase: null, faltan: 0 })
  })
  // De a uno: si algo está cambiando, el siguiente espera.
  if (sig.ordinales.some((o) => o.fase === 'iniciando' || o.fase === 'terminando')) return sig
  const falta = sig.ordinales.findIndex((o, i) => i < sig.replicas && !o.fase)
  if (falta !== -1) {
    const nuevo = !sig.ordinales[falta]!.volumen
    return anotar(poner(sig, falta, { fase: 'iniciando', faltan: DEMORA, volumen: true }), `Crea postgres-${falta} con ${nuevo ? 'un volumen nuevo y vacío' : 'el volumen que ya tenía'}.`)
  }
  const sobra = sig.ordinales.findLastIndex((o, i) => i >= sig.replicas && o.fase)
  if (sobra !== -1) return anotar(poner(sig, sobra, { fase: 'terminando', faltan: DEMORA }), `Quita postgres-${sobra}, el de número más alto. Su volumen queda.`)
  return sig
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'paso': return estable(e) ? e : paso(e)
    case 'escalar': return a.replicas === e.replicas || a.replicas < 0 || a.replicas > MAX_REPLICAS ? e : anotar({ ...e, replicas: a.replicas }, `Pediste ${a.replicas} ${a.replicas === 1 ? 'réplica' : 'réplicas'}.`)
    case 'borrar': {
      const o = e.ordinales[a.i]
      return o?.fase && o.fase !== 'terminando' ? anotar(poner(e, a.i, { fase: 'terminando', faltan: DEMORA }), `Borraste postgres-${a.i}. Sus datos están en el volumen.`) : e
    }
    case 'borrarVolumen': {
      const o = e.ordinales[a.i]
      if (!o?.volumen) return e
      if (o.fase || a.i < e.replicas) return anotar(e, `El volumen de postgres-${a.i} está en uso: Kubernetes no lo borra hasta que el pod se vaya.`)
      return anotar(poner(e, a.i, { volumen: false, filas: 0 }), `Borraste el volumen de postgres-${a.i}${o.filas ? ` y sus ${o.filas} filas` : ''}. No se recupera.`)
    }
    case 'escribir': {
      const destinos = a.por === 'pod' ? listos(e).filter((i) => i === 0) : listos(e)
      if (!destinos.length) return anotar(e, 'Nadie recibió la fila: no hay un pod listo.')
      const i = destinos[e.turno % destinos.length]!
      return anotar({ ...poner(e, i, { filas: e.ordinales[i]!.filas + 1 }), turno: a.por === 'servicio' ? e.turno + 1 : e.turno }, `La fila quedó solo en postgres-${i}.`)
    }
    case 'reiniciar': return inicial()
  }
}

const AYUDA = 'kubectl get pods, kubectl scale statefulset postgres --replicas=3, kubectl delete pod postgres-0, kubectl delete pvc datos-postgres-2, escribir servicio'
export const mando: Mando<Estado, Accion> = {
  pista: `Prueba: ${AYUDA}`,
  ordenes: {
    kubectl(args, e, enviar) {
      const [verbo, tipo = '', nombre = ''] = args
      if (verbo === 'get' && /^(po|pods?)$/.test(tipo)) return e.ordinales.flatMap((o, i) => (o.fase ? [`postgres-${i}   ${{ lista: 'Running', iniciando: 'Starting', fallando: 'Error', terminando: 'Terminating' }[o.fase]}`] : [])).concat(e.ordinales.some((o) => o.fase) ? [] : ['No resources found.'])
      if (verbo === 'get' && tipo === 'pvc') return e.ordinales.flatMap((o, i) => (o.volumen ? [`datos-postgres-${i}   Bound   ${o.filas} filas`] : []))
      if (verbo === 'scale') {
        const n = Number(/--replicas[= ](\d+)/.exec(args.join(' '))?.[1] ?? NaN)
        if (!(n >= 0 && n <= MAX_REPLICAS)) return [`Indica entre 0 y ${MAX_REPLICAS}: kubectl scale statefulset postgres --replicas=3`]
        enviar({ tipo: 'escalar', replicas: n })
        return ['statefulset.apps/postgres scaled']
      }
      const i = Number(/^(?:datos-)?postgres-(\d)$/.exec(nombre)?.[1] ?? NaN)
      if (verbo === 'delete' && tipo === 'pod') {
        if (!e.ordinales[i]?.fase) return ['No existe ese pod. Mira los nombres con: kubectl get pods']
        enviar({ tipo: 'borrar', i })
        return [`pod "${nombre}" deleted`]
      }
      if (verbo === 'delete' && tipo === 'pvc') {
        if (!e.ordinales[i]?.volumen) return ['No existe ese volumen. Mira los nombres con: kubectl get pvc']
        enviar({ tipo: 'borrarVolumen', i })
        return [e.ordinales[i]!.fase || i < e.replicas ? 'Está en uso: no se borra hasta que el pod se vaya.' : `persistentvolumeclaim "${nombre}" deleted`]
      }
      return null
    },
    escribir(args, _, enviar) {
      const por = args[0] || 'servicio'
      if (por !== 'servicio' && por !== 'pod') return ['Usa: escribir servicio, escribir pod']
      enviar({ tipo: 'escribir', por })
      return ['Fila enviada.']
    },
  },
  opciones(orden, previos, e) {
    if (orden === 'escribir') return previos.length ? [] : ['servicio', 'pod']
    if (!previos.length) return ['get', 'delete', 'scale']
    if (previos[0] === 'get') return previos.length === 1 ? ['pods', 'pvc'] : []
    if (previos[0] === 'scale') return [['statefulset'], ['postgres'], ['--replicas=']][previos.length - 1] ?? []
    if (previos[0] === 'delete' && previos.length === 1) return ['pod', 'pvc']
    if (previos[0] === 'delete' && previos.length === 2) return e.ordinales.flatMap((o, i) => (previos[1] === 'pvc' ? (o.volumen ? [`datos-postgres-${i}`] : []) : o.fase ? [`postgres-${i}`] : []))
    return []
  },
}
