import type { Mando } from './mando'

/** Versión reducida de Terraform: compara el código, el estado y lo que existe. Cada equipo es un solo recurso. */
export type Equipo = 'pagos' | 'catalogo' | 'datos'
export const EQUIPOS: Equipo[] = ['pagos', 'catalogo', 'datos']
export type Cambio = 'memoria' | 'quitar' | 'agregar' | 'renombrar' | 'moved'
export const CAMBIOS: { id: Cambio; texto: string }[] = [
  { id: 'memoria', texto: 'pagos a 1Gi' },
  { id: 'quitar', texto: 'Quitar catalogo' },
  { id: 'agregar', texto: 'Agregar datos' },
  { id: 'renombrar', texto: 'Renombrar el módulo' },
  { id: 'moved', texto: 'Bloque moved' },
]
export const MANUALES = { cambiar: 'Subir pagos a 4Gi', borrar: 'Borrar catalogo', crear: 'Crear datos' } as const
export type Manual = keyof typeof MANUALES
/** "ocupado": tiene pods adentro, que se pierden si se borra. */
export type Real = { memoria: string; ocupado: boolean }
export type Estado = {
  cambios: Cambio[]
  /** Dirección, como equipo.pagos, y la memoria anotada en el último refresco. */
  estado: Record<string, string>
  cluster: Partial<Record<Equipo, Real>>
  bloqueado: boolean
  mensaje: string
}
export type Accion =
  | { tipo: 'cambio'; id: Cambio; activo: boolean }
  | { tipo: 'mano'; id: Manual }
  | { tipo: 'apply' | 'import' | 'cortar' | 'desbloquear' | 'perder' | 'reiniciar' }

export const inicial = (): Estado => ({
  cambios: [],
  estado: { 'equipo.pagos': '512Mi', 'equipo.catalogo': '256Mi' },
  cluster: { pagos: { memoria: '512Mi', ocupado: true }, catalogo: { memoria: '256Mi', ocupado: true } },
  bloqueado: false,
  mensaje: 'Los tres coinciden: no hay nada que hacer.',
})

export function codigo(e: Estado): Partial<Record<Equipo, string>> {
  const tiene = (c: Cambio) => e.cambios.includes(c)
  return {
    pagos: tiene('memoria') ? '1Gi' : '512Mi',
    ...(tiene('quitar') ? {} : { catalogo: '256Mi' }),
    ...(tiene('agregar') ? { datos: '128Mi' } : {}),
  }
}
const modulo = (e: Estado) => (e.cambios.includes('renombrar') ? 'equipos' : 'equipo')
const equipoDe = (dir: string) => dir.split('.')[1] as Equipo

/** Antes de comparar, Terraform aplica los "moved" y actualiza el estado con lo que existe de verdad. */
export function refrescar(e: Estado): Record<string, string> {
  const mueve = e.cambios.includes('renombrar') && e.cambios.includes('moved')
  return Object.fromEntries(Object.keys(e.estado)
    .filter((dir) => e.cluster[equipoDe(dir)])
    .map((dir) => [mueve ? dir.replace(/^equipo\./, 'equipos.') : dir, e.cluster[equipoDe(dir)]!.memoria]))
}

export type Paso = { signo: '+' | '~' | '-'; dir: string; equipo: Equipo; memoria?: string }
export function plan(e: Estado): Paso[] {
  const estado = refrescar(e), pedido = codigo(e)
  const deseados = Object.fromEntries(Object.entries(pedido).map(([q, m]) => [`${modulo(e)}.${q}`, m]))
  return [
    ...Object.keys(estado).filter((dir) => !(dir in deseados)).map((dir) => ({ signo: '-' as const, dir, equipo: equipoDe(dir) })),
    ...Object.entries(deseados).filter(([dir, m]) => estado[dir] !== m)
      .map(([dir, memoria]) => ({ signo: dir in estado ? '~' as const : '+' as const, dir, equipo: equipoDe(dir), memoria })),
  ]
}
export const importables = (e: Estado) => plan(e).filter((p) => p.signo === '+' && e.cluster[p.equipo] && !(Object.keys(refrescar(e)).some((d) => equipoDe(d) === p.equipo)))
const contar = (pasos: Paso[], signo: Paso['signo']) => pasos.filter((p) => p.signo === signo).length
export function resumen(e: Estado): string {
  const p = plan(e)
  return p.length ? `Plan: ${contar(p, '+')} to add, ${contar(p, '~')} to change, ${contar(p, '-')} to destroy.` : 'No changes. Your infrastructure matches the configuration.'
}
const BLOQUEO = 'Error acquiring the state lock. Un proceso anterior dejó el candado puesto.'

function aplicar(e: Estado): Estado {
  if (e.bloqueado) return { ...e, mensaje: BLOQUEO }
  const pasos = plan(e), estado = refrescar(e), cluster = { ...e.cluster }
  const perdidos: string[] = [], chocan: string[] = []
  for (const p of pasos) {
    if (p.signo === '-') {
      if (cluster[p.equipo]?.ocupado) perdidos.push(p.equipo)
      delete estado[p.dir]
      delete cluster[p.equipo]
    } else if (p.signo === '+' && cluster[p.equipo]) chocan.push(p.equipo)
    else {
      estado[p.dir] = p.memoria!
      cluster[p.equipo] = { memoria: p.memoria!, ocupado: cluster[p.equipo]?.ocupado ?? false }
    }
  }
  const lista = (q: string[]) => q.map((x) => `equipo-${x}`).join(' y ')
  const mensaje = !pasos.length ? 'No había nada que cambiar.'
    : [
        chocan.length ? `Error: ${lista(chocan)} already exists. Está en el clúster, pero no en el estado.` : 'Apply complete!',
        perdidos.length ? `Se perdió lo que corría en ${lista(perdidos)}.` : '',
      ].filter(Boolean).join(' ')
  return { ...e, estado, cluster, mensaje }
}

const A_MANO: Record<Manual, (c: Estado['cluster']) => Estado['cluster']> = {
  cambiar: (c) => (c.pagos ? { ...c, pagos: { ...c.pagos, memoria: '4Gi' } } : c),
  borrar: ({ catalogo: _, ...c }) => c,
  crear: (c) => ({ ...c, datos: c.datos ?? { memoria: 'sin cuota', ocupado: true } }),
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'cambio': {
      const cambios = CAMBIOS.map((c) => c.id).filter((c) => (c === a.id ? a.activo : e.cambios.includes(c)))
      return { ...e, cambios, mensaje: 'Cambiaste el código. El clúster sigue igual hasta el apply.' }
    }
    case 'mano': return { ...e, cluster: A_MANO[a.id](e.cluster), mensaje: 'Alguien usó kubectl. El código no lo sabe; el próximo plan lo verá solo si está en el estado.' }
    case 'apply': return aplicar(e)
    case 'import': {
      if (e.bloqueado) return { ...e, mensaje: BLOQUEO }
      const nuevos = importables(e)
      if (!nuevos.length) return { ...e, mensaje: 'Nada que importar: hace falta algo que esté en el código y en el clúster, pero no en el estado.' }
      return { ...e, estado: { ...refrescar(e), ...Object.fromEntries(nuevos.map((p) => [p.dir, e.cluster[p.equipo]!.memoria])) }, mensaje: `Ahora el estado conoce ${nuevos.map((p) => p.equipo).join(' y ')}. No cambió nada en el clúster.` }
    }
    case 'cortar': return { ...e, bloqueado: true, mensaje: 'El proceso murió esperando un "yes". El candado quedó puesto.' }
    case 'desbloquear': return { ...e, bloqueado: false, mensaje: e.bloqueado ? 'Candado quitado.' : 'No había ningún candado.' }
    case 'perder': return { ...e, estado: {}, mensaje: 'Se borró el estado. El clúster sigue igual, pero Terraform ya no sabe que es suyo.' }
    case 'reiniciar': return inicial()
  }
}

const VERBOS: Record<Paso['signo'], string> = { '+': 'created', '~': 'updated in-place', '-': 'destroyed' }
const enPlan = (e: Estado) => [...plan(e).map((p) => `${p.signo} module.${p.dir.replace('.', '["')}"] will be ${VERBOS[p.signo]}`), resumen(e)]
export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: terraform plan, terraform apply, terraform import, terraform state list, terraform force-unlock, editar agregar, mano cambiar, cortar',
  ordenes: {
    terraform([sub, que], e, enviar) {
      const bloqueable = ['plan', 'apply', 'import'].includes(sub ?? '')
      if (bloqueable && e.bloqueado) return ['Error: Error acquiring the state lock', 'Quítalo con: terraform force-unlock']
      switch (sub) {
        case 'plan': return enPlan(e)
        case 'apply': enviar({ tipo: 'apply' }); return enPlan(e)
        case 'import': enviar({ tipo: 'import' }); return importables(e).length ? ['Import successful!'] : ['No hay nada que importar.']
        case 'force-unlock': enviar({ tipo: 'desbloquear' }); return [e.bloqueado ? 'Terraform state has been successfully unlocked!' : 'No había ningún candado.']
        case 'state': {
          if (que !== 'list') return null
          const dirs = Object.keys(e.estado)
          return dirs.length ? dirs.map((d) => `module.${d.replace('.', '["')}"]`) : ['El estado está vacío.']
        }
        default: return null
      }
    },
    editar([id], e, enviar) {
      const c = CAMBIOS.find((x) => x.id === id)
      if (!c) return [`Usa: editar ${CAMBIOS.map((x) => x.id).join('|')}. Repetirlo lo deshace.`]
      const activo = !e.cambios.includes(c.id)
      enviar({ tipo: 'cambio', id: c.id, activo })
      return [`${c.texto}: ${activo ? 'en el código' : 'deshecho'}`]
    },
    mano([id], _, enviar) {
      if (!id || !Object.hasOwn(MANUALES, id)) return [`Usa: mano ${Object.keys(MANUALES).join('|')}`]
      enviar({ tipo: 'mano', id: id as Manual })
      return [`${MANUALES[id as Manual]}, con kubectl.`]
    },
    cortar(_, __, enviar) { enviar({ tipo: 'cortar' }); return ['Killed'] },
    perder(_, __, enviar) { enviar({ tipo: 'perder' }); return ['Se borró el estado.'] },
  },
  opciones(orden, previos) {
    if (orden === 'terraform') return !previos.length ? ['plan', 'apply', 'import', 'state', 'force-unlock'] : previos.length === 1 && previos[0] === 'state' ? ['list'] : []
    if (previos.length) return []
    return orden === 'editar' ? CAMBIOS.map((c) => c.id) : orden === 'mano' ? Object.keys(MANUALES) : []
  },
}
