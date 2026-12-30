import type { Evento } from './comun'
import type { Mando } from './mando'

/** Versión reducida de Argo CD: mira Git cada cierto tiempo, compara con el clúster y corrige. */
export type Contenido = { version: number; replicas: number; servicio: boolean; valido: boolean }
export type Opcion = 'auto' | 'selfHeal' | 'prune'
export const OPCIONES: Opcion[] = ['auto', 'selfHeal', 'prune']
export type Cambio = 'version' | 'roto' | 'sin-service'
export type Estado = {
  /** Los commits; el último es el actual. */
  git: Contenido[]
  visto: Contenido
  cluster: Contenido
  opciones: Opcion[]
  /** Cuántos commits había en la última sincronización: sin selfHeal, solo actúa ante uno nuevo. */
  sincronizado: number
  commitsVistos: number
  reloj: number
  eventos: Evento[]
  n: number
}
export type Accion =
  | { tipo: 'paso' }
  | { tipo: 'commit'; cambio: Cambio }
  | { tipo: 'revertir' }
  | { tipo: 'escalar'; replicas: number }
  | { tipo: 'opcion'; id: Opcion; activa: boolean }
  | { tipo: 'sincronizar' }
  | { tipo: 'reiniciar' }

export const CADA = 4
const base: Contenido = { version: 1, replicas: 2, servicio: true, valido: true }

export const inicial = (): Estado => ({
  git: [base], visto: base, cluster: base, opciones: [...OPCIONES], sincronizado: 1, commitsVistos: 1, reloj: 0,
  eventos: [{ n: 1, texto: 'Git y el clúster coinciden.' }], n: 1,
})

export const actual = (e: Estado) => e.git.at(-1)!
export const diferencias = (e: Estado) => (['version', 'replicas', 'servicio'] as const).filter((k) => e.visto[k] !== e.cluster[k])
export function estadoSync(e: Estado): 'Synced' | 'OutOfSync' | 'Unknown' {
  return !e.visto.valido ? 'Unknown' : diferencias(e).length ? 'OutOfSync' : 'Synced'
}
/** Lo que todavía puede cambiar solo. */
export const quieto = (e: Estado) => e.commitsVistos === e.git.length && !tocaSincronizar(e)

const anotar = (e: Estado, texto: string): Estado => ({ ...e, n: e.n + 1, eventos: [{ n: e.n + 1, texto }, ...e.eventos].slice(0, 5) })

/** Con prune apagado, un objeto borrado de Git se queda en el clúster. */
const corregible = (e: Estado) => diferencias(e).some((d) => d !== 'servicio' || e.visto.servicio || e.opciones.includes('prune'))
function tocaSincronizar(e: Estado) {
  return e.visto.valido && corregible(e) && e.opciones.includes('auto') && (e.sincronizado < e.commitsVistos || e.opciones.includes('selfHeal'))
}

function sincronizar(e: Estado): Estado {
  if (!e.visto.valido) return anotar(e, 'No puede sincronizar: el YAML de Git no se entiende.')
  const servicio = e.visto.servicio || (e.cluster.servicio && !e.opciones.includes('prune'))
  const sig = { ...e, cluster: { ...e.visto, servicio }, sincronizado: e.commitsVistos }
  return anotar(sig, servicio !== e.visto.servicio ? 'Aplica Git, pero deja el Service: prune está apagado.' : 'Aplica Git en el clúster.')
}

function paso(e: Estado): Estado {
  if (tocaSincronizar(e)) return sincronizar(e)
  const reloj = (e.reloj + 1) % CADA
  if (reloj || e.commitsVistos === e.git.length) return { ...e, reloj }
  const visto = actual(e)
  return anotar({ ...e, reloj, visto, commitsVistos: e.git.length }, visto.valido ? 'Ve un commit nuevo en Git.' : 'Ve un commit nuevo, pero no lo entiende. No toca el clúster.')
}

export function reducir(e: Estado, a: Accion): Estado {
  const subir = (c: Contenido, texto: string) => anotar({ ...e, git: [...e.git, c] }, texto)
  switch (a.tipo) {
    case 'paso': return quieto(e) ? e : paso(e)
    case 'commit':
      if (a.cambio === 'version') return subir({ ...actual(e), version: Math.max(...e.git.map((c) => c.version)) + 1, valido: true }, 'Commit: publica otra versión.')
      if (a.cambio === 'roto') return actual(e).valido ? subir({ ...actual(e), valido: false }, 'Commit: con un error en el YAML.') : e
      return actual(e).servicio ? subir({ ...actual(e), servicio: false }, 'Commit: borra service.yaml.') : e
    case 'revertir': return e.git.length > 1 ? subir(e.git.at(-2)!, 'Commit: revierte el anterior.') : anotar(e, 'No hay nada que revertir.')
    case 'escalar': return anotar({ ...e, cluster: { ...e.cluster, replicas: a.replicas } }, `Alguien escala a mano a ${a.replicas}, sin pasar por Git.`)
    case 'opcion': return { ...e, opciones: OPCIONES.filter((o) => (o === a.id ? a.activa : e.opciones.includes(o))) }
    case 'sincronizar': return sincronizar({ ...e, visto: actual(e), commitsVistos: e.git.length })
    case 'reiniciar': return inicial()
  }
}

const opcion = (activa: boolean): Mando<Estado, Accion>['ordenes'][string] => (args, _, enviar) => {
  const id = OPCIONES.find((o) => o.toLowerCase() === args[0])
  if (!id) return [`Opciones: ${OPCIONES.join(', ')}`]
  enviar({ tipo: 'opcion', id, activa })
  return [`${id}: ${activa ? 'encendido' : 'apagado'}`]
}
const CAMBIOS: Cambio[] = ['version', 'roto', 'sin-service']
export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: commit version, commit roto, revertir, kubectl scale deployment tienda --replicas=5, quitar selfHeal, sincronizar, estado',
  ordenes: {
    commit(args, _, enviar) {
      const cambio = CAMBIOS.find((c) => c === (args[0] || 'version'))
      if (!cambio) return [`Usa: commit ${CAMBIOS.join('|')}`]
      enviar({ tipo: 'commit', cambio })
      return ['Subido a main.']
    },
    revertir(_, __, enviar) { enviar({ tipo: 'revertir' }); return ['git revert HEAD, subido a main.'] },
    sincronizar(_, __, enviar) { enviar({ tipo: 'sincronizar' }); return ['Sincronización pedida.'] },
    estado: (_, e) => [`tienda   ${estadoSync(e)}   v${e.cluster.version}, ${e.cluster.replicas} réplicas`],
    kubectl(args, e, enviar) {
      if (args[0] === 'get') return [`tienda   ${e.cluster.replicas}/${e.cluster.replicas}   v${e.cluster.version}${e.cluster.servicio ? '   service/tienda' : ''}`]
      if (args[0] !== 'scale') return null
      const n = Number(/--replicas[= ](\d+)/.exec(args.join(' '))?.[1])
      if (!(n >= 1 && n <= 9)) return ['Indica entre 1 y 9: kubectl scale deployment tienda --replicas=5']
      enviar({ tipo: 'escalar', replicas: n })
      return ['deployment.apps/tienda scaled']
    },
    quitar: opcion(false),
    volver: opcion(true),
  },
  opciones(orden, previos) {
    if (orden === 'kubectl') return [['get', 'scale'], ['deployment'], ['tienda'], ['--replicas=']][previos.length] ?? []
    if (previos.length) return []
    return orden === 'commit' ? CAMBIOS : orden === 'quitar' || orden === 'volver' ? OPCIONES : []
  },
}
