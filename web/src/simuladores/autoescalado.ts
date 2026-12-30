import type { Mando } from './mando'

/** Versión reducida de un HPA. Un paso equivale a 15 segundos, lo que tarda cada revisión. */
export type Muestra = { uso: number | null; pods: number }
export type Estado = {
  carga: number
  objetivo: number
  conRequests: boolean
  listos: number
  iniciando: number
  uso: number | null
  /** Lo que recomendó en cada revisión reciente: para bajar manda la más alta. */
  recomendadas: number[]
  historia: Muestra[]
  nota: string
}
export type Accion =
  | { tipo: 'paso' }
  | { tipo: 'carga'; n: number }
  | { tipo: 'objetivo'; n: number }
  | { tipo: 'requests'; valor: boolean }
  | { tipo: 'reiniciar' }

export const MIN = 2, MAX = 6, MAX_CARGA = 5, REQUEST = 100, LIMIT = 200
export const OBJETIVOS = [40, 60, 80]
const VENTANA = 4, HISTORIA = 40
/** Milésimas de CPU que consume cada cliente. */
const POR_CLIENTE = 80

export const inicial = (): Estado => ({
  carga: 0, objetivo: 60, conRequests: true, listos: MIN, iniciando: 0, uso: 0, recomendadas: [],
  historia: Array.from({ length: HISTORIA }, () => ({ uso: 0, pods: MIN })), nota: 'Sin carga: se queda en el mínimo, 2 pods.',
})

/** La fórmula del HPA: réplicas x uso / objetivo, hacia arriba. Con menos de 10 % de diferencia no se mueve. */
export function deseadas(actuales: number, uso: number, objetivo: number): number {
  const razon = uso / objetivo
  return Math.min(MAX, Math.max(MIN, Math.abs(razon - 1) <= 0.1 ? actuales : Math.ceil(actuales * razon)))
}

function paso(e: Estado): Estado {
  const listos = e.listos + e.iniciando
  const uso = e.conRequests ? Math.round((Math.min((e.carga * POR_CLIENTE) / listos, LIMIT) / REQUEST) * 100) : null
  const historia = [...e.historia.slice(1), { uso, pods: listos }]
  const base = { ...e, listos, iniciando: 0, uso, historia }
  if (uso === null) return { ...base, recomendadas: [], nota: 'Uso desconocido: sin requests no hay contra qué comparar. No escala.' }
  const recomendada = deseadas(listos, uso, e.objetivo)
  const recomendadas = [...e.recomendadas, recomendada].slice(-VENTANA)
  const cuenta = `${listos} x ${uso} / ${e.objetivo}`
  if (recomendada > listos) return { ...base, iniciando: recomendada - listos, recomendadas, nota: `Sube a ${recomendada}: ${cuenta}, hacia arriba${recomendada === MAX ? '. Es el máximo' : ''}.` }
  const alta = Math.max(...recomendadas)
  if (recomendada < listos && recomendadas.length === VENTANA && alta < listos) return { ...base, listos: alta, recomendadas, nota: `Baja a ${alta}: lleva un minuto sin necesitar más.` }
  if (recomendada < listos) return { ...base, recomendadas, nota: `Bastarían ${recomendada}, pero espera un minuto antes de bajar.` }
  if (listos === MAX && uso > e.objetivo * 1.1) return { ...base, recomendadas, nota: `Le falta CPU, pero ya está en el máximo de ${MAX}.` }
  return { ...base, recomendadas, nota: listos === MIN && uso < e.objetivo ? 'Está en el mínimo, 2 pods.' : `Se queda en ${listos}: el uso está cerca del objetivo.` }
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'paso': return paso(e)
    case 'carga': return { ...e, carga: Math.min(MAX_CARGA, Math.max(0, a.n)) }
    case 'objetivo': return OBJETIVOS.includes(a.n) ? { ...e, objetivo: a.n, recomendadas: [] } : e
    case 'requests': return { ...e, conRequests: a.valor }
    case 'reiniciar': return inicial()
  }
}

const requests = (valor: boolean): Mando<Estado, Accion>['ordenes'][string] => (args, _, enviar) => {
  if (args[0] !== 'requests') return ['Aquí solo puedes usar: requests']
  enviar({ tipo: 'requests', valor })
  return [valor ? 'Los pods vuelven a declarar sus requests.' : 'Los pods ya no declaran requests.']
}
export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: carga 3, carga 0, kubectl get hpa, quitar requests, volver requests',
  ordenes: {
    carga(args, _, enviar) {
      const n = Number(args[0] || NaN)
      if (!Number.isInteger(n) || n < 0 || n > MAX_CARGA) return [`Indica de 0 a ${MAX_CARGA} clientes, por ejemplo: carga 3`]
      enviar({ tipo: 'carga', n })
      return [`${n} ${n === 1 ? 'cliente' : 'clientes'} pidiendo sin parar.`]
    },
    kubectl(args, e) {
      if (args[0] !== 'get') return null
      if (args[1] === 'hpa') return ['NAME          TARGETS            MINPODS   MAXPODS   REPLICAS', `calculadora   ${`cpu: ${e.uso === null ? '<unknown>' : `${e.uso}%`}/${e.objetivo}%`.padEnd(16)}   ${MIN}         ${MAX}         ${e.listos + e.iniciando}`]
      return /^(po|pods?)$/.test(args[1] ?? '') ? [`calculadora: ${e.listos} listos, ${e.iniciando} iniciando`] : null
    },
    quitar: requests(false),
    volver: requests(true),
  },
  opciones: (orden, previos) => (orden === 'kubectl' ? [['get'], ['hpa', 'pods']][previos.length] ?? [] : orden === 'carga' || previos.length ? [] : ['requests']),
}
