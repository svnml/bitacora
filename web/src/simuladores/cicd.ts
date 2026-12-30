/** Versión reducida del workflow: cada trabajo parte cuando terminan los que necesita. */
export type Evento = 'pr' | 'main'
export const TRABAJOS = [
  { id: 'web', hace: 'Tipos y pruebas de la web', necesita: [], dura: 3 },
  { id: 'colas', hace: 'Consumidor en Go, e imagen', necesita: [], dura: 3 },
  { id: 'api', hace: 'API en Go, con PostgreSQL', necesita: [], dura: 3 },
  { id: 'manifiestos', hace: 'YAML, workflow y alertas', necesita: [], dura: 2 },
  { id: 'imagen', hace: 'Construye y busca vulnerabilidades', necesita: ['web', 'colas', 'api', 'manifiestos'], dura: 5 },
  { id: 'prueba', hace: 'Despliega en un clúster temporal', necesita: ['imagen'], dura: 6 },
  { id: 'publicar', hace: 'Sube la imagen al registro', necesita: ['prueba'], dura: 2 },
] as const
export type IdTrabajo = (typeof TRABAJOS)[number]['id']
export const FALLAS: { id: string; nombre: string; trabajo: IdTrabajo }[] = [
  { id: 'pruebas', nombre: 'Prueba rota', trabajo: 'web' },
  { id: 'yaml', nombre: 'Manifiesto inválido', trabajo: 'manifiestos' },
  { id: 'vulnerable', nombre: 'Imagen vulnerable', trabajo: 'imagen' },
  { id: 'arranque', nombre: 'No arranca', trabajo: 'prueba' },
]
export type EstadoTrabajo = 'espera' | 'corre' | 'pasa' | 'falla' | 'omitido'
export type Trabajo = { id: IdTrabajo; hace: string; estado: EstadoTrabajo; desde: number; hasta: number }
export type Estado = { evento: Evento; fallas: string[]; t: number }
export type Accion =
  | { tipo: 'paso' }
  | { tipo: 'correr'; evento: Evento }
  | { tipo: 'falla'; id: string; activa: boolean }
  | { tipo: 'reiniciar' }

export const inicial = (): Estado => ({ evento: 'pr', fallas: [], t: 0 })
export const TOTAL = 16

/** Calcula el plan completo; el reloj solo decide cuánto se ha recorrido. */
export function trabajos(e: Estado): Trabajo[] {
  const plan = new Map<string, { fin: number; bien: boolean }>()
  return TRABAJOS.map(({ id, hace, necesita, dura }) => {
    const previos = necesita.map((n) => plan.get(n)!)
    const desde = Math.max(0, ...previos.map((p) => p.fin))
    // Un trabajo se omite si algo de lo que necesita falló o se omitió, o si su condición no se cumple.
    if (previos.some((p) => !p.bien) || (id === 'publicar' && e.evento !== 'main')) {
      plan.set(id, { fin: desde, bien: false })
      return { id, hace, estado: e.t >= desde ? 'omitido' : 'espera', desde, hasta: desde }
    }
    const bien = !FALLAS.some((f) => f.trabajo === id && e.fallas.includes(f.id))
    const hasta = desde + dura
    plan.set(id, { fin: hasta, bien })
    return { id, hace, desde, hasta, estado: e.t >= hasta ? (bien ? 'pasa' : 'falla') : e.t >= desde ? 'corre' : 'espera' }
  })
}

export const terminado = (e: Estado) => trabajos(e).every((t) => t.estado !== 'espera' && t.estado !== 'corre')

export function resultado(e: Estado): string {
  const lista = trabajos(e)
  const mala = lista.find((t) => t.estado === 'falla')
  if (!terminado(e)) return mala ? `${mala.id} falló. Los trabajos que no dependen de él terminan igual.` : 'En curso'
  if (mala) return `Falló ${mala.id}. No se publicó nada.`
  return e.evento === 'main' ? 'Todo pasó. La imagen quedó publicada.' : 'Todo pasó. El cambio se puede integrar; publicar espera a main.'
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'paso': return terminado(e) ? e : { ...e, t: e.t + 1 }
    case 'correr': return { ...e, evento: a.evento, t: 0 }
    // Cambiar el código dispara una ejecución nueva.
    case 'falla': return { ...e, t: 0, fallas: [...e.fallas.filter((f) => f !== a.id), ...(a.activa ? [a.id] : [])] }
    case 'reiniciar': return inicial()
  }
}
