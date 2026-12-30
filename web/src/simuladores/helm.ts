import type { Mando } from './mando'

/** Versión reducida de Helm: mezcla valores, guarda revisiones y vuelve a una anterior. */
export type Valores = { replicas: number; titulo: string; etiqueta: string }
export const CLAVES = ['replicas', 'titulo', 'etiqueta'] as const
export const BASE: Valores = { replicas: 1, titulo: 'Librería', etiqueta: '1.38.0' }
export const PRODUCCION: Partial<Valores> = { replicas: 3, titulo: 'Librería Central' }
const MALA = '1.99.0'

export type Opcion = 'archivo' | 'replicas' | 'etiqueta' | 'reuse' | 'rollback'
export const OPCIONES: { id: Opcion; texto: string }[] = [
  { id: 'archivo', texto: '-f produccion.yaml' },
  { id: 'replicas', texto: '--set replicas=5' },
  { id: 'etiqueta', texto: `--set imagen.etiqueta=${MALA}` },
  { id: 'reuse', texto: '--reuse-values' },
  { id: 'rollback', texto: '--rollback-on-failure' },
]
export type Situacion = 'deployed' | 'superseded' | 'failed' | 'pending-upgrade'
/** "dados" es lo que escribió la persona; lo demás sale del chart. */
export type Revision = { n: number; estado: Situacion; dados: Partial<Valores>; nota: string }
export type Estado = {
  opciones: Opcion[]
  revisiones: Revision[]
  /** Lo que corre: una actualización cortada o fallida no siempre lo cambia. */
  cluster: Valores
  mensaje: string
}
export type Accion =
  | { tipo: 'opcion'; id: Opcion; activa: boolean }
  | { tipo: 'actualizar'; opciones?: Opcion[]; cortar?: boolean }
  | { tipo: 'volver'; a?: number }
  | { tipo: 'reiniciar' }

export const inicial = (): Estado => ({
  opciones: ['archivo'],
  revisiones: [{ n: 1, estado: 'deployed', dados: PRODUCCION, nota: 'Install complete' }],
  cluster: { ...BASE, ...PRODUCCION },
  mensaje: 'Producción corre la revisión 1.',
})

export const ultima = (e: Estado) => e.revisiones.at(-1)!
const desplegada = (e: Estado) => e.revisiones.findLast((r) => r.estado === 'deployed')!
export const completos = (dados: Partial<Valores>): Valores => ({ ...BASE, ...dados })
export const sana = (v: Valores) => v.etiqueta !== MALA

/** Lo que Helm guardaría como valores de la persona con estas opciones. */
export function mezclar(e: Estado, opciones = e.opciones): Partial<Valores> {
  const dados: Partial<Valores> = {
    ...(opciones.includes('archivo') ? PRODUCCION : {}),
    ...(opciones.includes('replicas') ? { replicas: 5 } : {}),
    ...(opciones.includes('etiqueta') ? { etiqueta: MALA } : {}),
  }
  // Helm reutiliza lo anterior si se lo piden, o si no recibe ningún valor.
  return opciones.includes('reuse') || !Object.keys(dados).length ? { ...desplegada(e).dados, ...dados } : dados
}

/** De dónde sale cada valor de la próxima revisión. */
export function origen(e: Estado, clave: keyof Valores): string {
  if (clave === 'replicas' && e.opciones.includes('replicas')) return '--set'
  if (clave === 'etiqueta' && e.opciones.includes('etiqueta')) return '--set'
  if (e.opciones.includes('archivo') && clave in PRODUCCION) return '-f'
  return clave in mezclar(e) ? 'anterior' : 'chart'
}

export const orden = (e: Estado) => ['helm upgrade libreria chart', ...OPCIONES.filter((o) => e.opciones.includes(o.id)).map((o) => o.texto)].join(' ')

const decir = (e: Estado, mensaje: string): Estado => ({ ...e, mensaje })
const agregar = (e: Estado, estado: Situacion, dados: Partial<Valores>, nota: string): Estado => ({
  ...e,
  revisiones: [...e.revisiones.map((r) => (estado === 'deployed' && r.estado === 'deployed' ? { ...r, estado: 'superseded' as const } : r)), { n: ultima(e).n + 1, estado, dados, nota }],
})
const restaurar = (e: Estado, r: Revision): Estado => ({ ...agregar(e, 'deployed', r.dados, `Rollback to ${r.n}`), cluster: completos(r.dados) })

function actualizar(e: Estado, opciones: Opcion[], cortar: boolean): Estado {
  if (ultima(e).estado === 'pending-upgrade') return decir(e, 'Error: another operation is in progress. La revisión anterior quedó a medias.')
  const dados = mezclar(e, opciones), nuevos = completos(dados)
  if (cortar) return decir(agregar(e, 'pending-upgrade', dados, 'Preparing upgrade'), 'El proceso muere antes de terminar. Nadie marca la revisión como fallida.')
  if (sana(nuevos)) return decir({ ...agregar(e, 'deployed', dados, 'Upgrade complete'), cluster: nuevos }, `Aplica la revisión ${ultima(e).n + 1}.`)
  if (!opciones.includes('rollback')) return decir({ ...agregar(e, 'deployed', dados, 'Upgrade complete'), cluster: nuevos }, 'Aplica y dice "deployed", sin esperar a los pods. La imagen no existe.')
  return decir(restaurar(agregar(e, 'failed', dados, 'Upgrade failed'), desplegada(e)), `Espera a los pods, se cansa y vuelve solo a la revisión ${desplegada(e).n}.`)
}

function volver(e: Estado, a?: number): Estado {
  // Sin número, Helm usa la revisión anterior, aunque haya fallado.
  const r = a === undefined ? e.revisiones.at(-2) : e.revisiones.find((x) => x.n === a)
  if (!r) return decir(e, a === undefined ? 'Todavía no hay una revisión anterior.' : `No existe la revisión ${a}.`)
  return decir(restaurar(e, r), `Copia la revisión ${r.n} en una nueva, la ${ultima(e).n + 1}.${r.estado === 'failed' ? ' Pero esa había fallado.' : ''}`)
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'opcion': return { ...e, opciones: OPCIONES.map((o) => o.id).filter((o) => (o === a.id ? a.activa : e.opciones.includes(o))) }
    case 'actualizar': {
      const opciones = a.opciones ?? e.opciones
      return actualizar({ ...e, opciones }, opciones, a.cortar ?? false)
    }
    case 'volver': return volver(e, a.a)
    case 'reiniciar': return inicial()
  }
}

const SUBORDENES = ['upgrade', 'rollback', 'history', 'get', 'status']
/** Lee las opciones escritas a mano; devuelve null si alguna no existe en el simulador. */
function leer(args: string[]): Opcion[] | null {
  const pedidas: Opcion[] = []
  let texto = args.filter((x) => !['libreria', 'chart', './chart', 'labs/helm/chart'].includes(x)).join(' ').replace(/(^| )(-n|--namespace) \S+/g, '').replace(/--values /g, '-f ').replace(/\S*\/produccion\.yaml/g, 'produccion.yaml')
  for (const o of OPCIONES) if (texto.includes(o.texto)) { pedidas.push(o.id); texto = texto.replace(o.texto, '') }
  return texto.trim() ? null : pedidas
}

export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: helm upgrade libreria chart --set replicas=5, helm history libreria, helm rollback libreria 1, helm get values libreria, cortar, kubectl get pods',
  ordenes: {
    helm(args, e, enviar) {
      const [sub, ...resto] = args
      if (sub === 'upgrade') {
        const opciones = leer(resto)
        if (!opciones) return [`El simulador conoce estas opciones: ${OPCIONES.map((o) => o.texto).join(' | ')}`]
        if (ultima(e).estado === 'pending-upgrade') { enviar({ tipo: 'actualizar', opciones }); return ['Error: UPGRADE FAILED: another operation (install/upgrade/rollback) is in progress'] }
        const falla = !sana(completos(mezclar(e, opciones))) && opciones.includes('rollback')
        enviar({ tipo: 'actualizar', opciones })
        return [falla ? 'Error: UPGRADE FAILED: release libreria failed, and has been rolled back' : 'Release "libreria" has been upgraded. Happy Helming!']
      }
      if (sub === 'rollback') {
        const numero = resto.find((x) => x !== 'libreria' && !x.startsWith('-'))
        const a = numero === undefined ? undefined : Number(numero)
        if (a === undefined ? e.revisiones.length < 2 : !e.revisiones.some((r) => r.n === a)) return ['Error: release: not found. Mira las revisiones con: helm history libreria']
        enviar({ tipo: 'volver', a })
        return ['Rollback was a success! Happy Helming!']
      }
      if (sub === 'history') return e.revisiones.map((r) => `${String(r.n).padEnd(3)} ${r.estado.padEnd(16)} ${r.nota}`)
      if (sub === 'status') return [`libreria   revisión ${ultima(e).n}   ${ultima(e).estado}`]
      if (sub === 'get') return Object.entries(ultima(e).dados).map(([k, v]) => `${k === 'etiqueta' ? 'imagen.etiqueta' : k}: ${v}`)
      return null
    },
    cortar(_, __, enviar) { enviar({ tipo: 'actualizar', cortar: true }); return ['El proceso de helm murió a mitad de camino.'] },
    kubectl(args, { cluster }) {
      if (args[0] !== 'get') return null
      return sana(cluster) ? [`libreria   ${cluster.replicas}/${cluster.replicas}   Running`] : [`libreria   busybox:${cluster.etiqueta}   ImagePullBackOff`, 'Los pods anteriores siguen respondiendo.']
    },
  },
  opciones(nombre, previos, e) {
    if (nombre === 'kubectl') return previos.length ? [] : ['get']
    if (nombre !== 'helm') return []
    if (!previos.length) return SUBORDENES
    if (previos[0] === 'get' && previos.length === 1) return ['values']
    if (!previos.includes('libreria')) return ['libreria']
    if (previos[0] === 'rollback') return previos.length === 2 ? e.revisiones.map((r) => String(r.n)) : []
    if (previos[0] !== 'upgrade') return []
    if (!previos.includes('chart')) return ['chart']
    if (previos.at(-1) === '-f') return ['produccion.yaml']
    return previos.at(-1) === '--set' ? ['replicas=5', `imagen.etiqueta=${MALA}`] : ['-f', '--set', '--reuse-values', '--rollback-on-failure']
  },
}
