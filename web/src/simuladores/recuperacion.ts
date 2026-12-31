import type { Mando } from './mando'

/** Un día de la base, en minutos desde las 00:00. La copia completa es a las 03:00, y el desastre a las 15:30. */
export const COPIA = 3 * 60
export const DESASTRE = 15 * 60 + 30
export const AVISO = 16 * 60
export type Estrategia = 'diaria' | 'continua' | 'replica'
export const ESTRATEGIAS: { id: Estrategia; texto: string }[] = [
  { id: 'diaria', texto: 'Copia diaria' },
  { id: 'continua', texto: 'Copia y diario' },
  { id: 'replica', texto: 'Solo réplica' },
]
export type Desastre = 'disco' | 'borrado'
export const DESASTRES: { id: Desastre; texto: string }[] = [
  { id: 'disco', texto: 'Se pierde el disco' },
  { id: 'borrado', texto: 'Borran una tabla' },
]
export type Estado = { estrategia: Estrategia; desastre: Desastre; copias: 1 | 4; hasta: number }
export type Accion =
  | { tipo: 'estrategia'; id: Estrategia } | { tipo: 'desastre'; id: Desastre }
  | { tipo: 'copias'; n: 1 | 4 } | { tipo: 'hasta'; minuto: number } | { tipo: 'reiniciar' }
export const inicial = (): Estado => ({ estrategia: 'diaria', desastre: 'borrado', copias: 1, hasta: DESASTRE + 10 })

export const hora = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
export const duracion = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`)
/** Hasta cuándo escribió la gente: con el borrado, siguieron hasta que alguien avisó. */
export const fin = (e: Estado) => (e.desastre === 'borrado' ? AVISO : DESASTRE)
const elige = (e: Estado) => e.estrategia === 'continua' && e.desastre === 'borrado'

/** La última copia completa que sirve para volver a ese minuto. */
function copiaPara(e: Estado, minuto: number): number {
  const cada = (24 * 60) / e.copias
  return COPIA + Math.floor((minuto - COPIA) / cada) * cada
}

export type Resultado = { vuelve: number | null; perdido: number; demora: number; bien: boolean; texto: string }
export function resultado(e: Estado): Resultado {
  if (e.estrategia === 'replica') {
    return e.desastre === 'disco'
      ? { vuelve: DESASTRE, perdido: 0, demora: 1, bien: true, texto: 'La réplica toma el lugar de la principal. Para esto existe.' }
      : { vuelve: null, perdido: fin(e), demora: 0, bien: false, texto: 'La réplica copió también el borrado, en menos de un segundo. No hay a dónde volver.' }
  }
  const limite = e.desastre === 'disco' ? DESASTRE - 1 : e.hasta
  const base = copiaPara(e, limite)
  const vuelve = e.estrategia === 'diaria' ? copiaPara(e, DESASTRE - 1) : limite
  // Estimado: 10 minutos en traer la copia, y uno por cada hora de diario que hay que repetir.
  const demora = 10 + (e.estrategia === 'continua' ? Math.ceil((vuelve - base) / 60) : 0)
  const perdido = fin(e) - vuelve
  if (elige(e) && vuelve >= DESASTRE) return { vuelve, perdido: fin(e), demora, bien: false, texto: `A las ${hora(vuelve)} la tabla ya no estaba. PostgreSQL repitió el diario, borrado incluido.` }
  const texto = e.estrategia === 'diaria'
    ? `Vuelve a las ${hora(vuelve)}, que fue la última copia. Lo escrito después no está en ninguna parte.`
    : e.desastre === 'disco' ? 'Solo falta lo que no alcanzó a archivarse, un minuto como máximo.'
    : vuelve === DESASTRE - 1 ? 'Justo antes del borrado. Lo de después se puede rescatar aparte: es el ejercicio.'
    : 'La tabla está, y volviste más atrás de lo necesario. Acércate a las 15:30.'
  return { vuelve, perdido, demora, bien: true, texto }
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'estrategia': return { ...e, estrategia: a.id }
    case 'desastre': return { ...e, desastre: a.id }
    case 'copias': return { ...e, copias: a.n }
    case 'hasta': return { ...e, hasta: Math.min(AVISO, Math.max(COPIA, a.minuto)) }
    case 'reiniciar': return inicial()
  }
}

export const sePuedeElegirHora = elige
const resumen = (e: Estado) => { const r = resultado(e); return `${r.vuelve === null ? 'No se recupera' : `Vuelve a las ${hora(r.vuelve)}, en ${r.demora} min`}. Se pierde: ${duracion(r.perdido)}` }
export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: estrategia continua, desastre disco, hasta 15:29, copias 4, estado',
  ordenes: {
    estrategia([id], _, enviar) {
      const x = ESTRATEGIAS.find((s) => s.id === id)
      if (!x) return [`Usa: estrategia ${ESTRATEGIAS.map((s) => s.id).join('|')}`]
      enviar({ tipo: 'estrategia', id: x.id })
      return [x.texto]
    },
    desastre([id], _, enviar) {
      const x = DESASTRES.find((s) => s.id === id)
      if (!x) return [`Usa: desastre ${DESASTRES.map((s) => s.id).join('|')}`]
      enviar({ tipo: 'desastre', id: x.id })
      return [x.texto]
    },
    copias([n], _, enviar) {
      if (n !== '1' && n !== '4') return ['Usa: copias 1|4']
      enviar({ tipo: 'copias', n: n === '1' ? 1 : 4 })
      return [`${n} al día`]
    },
    hasta([t], e, enviar) {
      const m = /^(\d{1,2}):(\d{2})$/.exec(t ?? '')
      if (!m || Number(m[2]) > 59) return ['Usa: hasta 15:29']
      if (!elige(e)) return ['La hora se elige con estrategia continua y desastre borrado.']
      const minuto = Number(m[1]) * 60 + Number(m[2])
      if (minuto < COPIA || minuto > AVISO) return [`Elige entre ${hora(COPIA)} y ${hora(AVISO)}`]
      enviar({ tipo: 'hasta', minuto })
      return [resumen({ ...e, hasta: minuto })]
    },
    estado: (_, e) => [resumen(e)],
  },
  opciones(orden, previos) {
    if (previos.length) return []
    return orden === 'estrategia' ? ESTRATEGIAS.map((s) => s.id) : orden === 'desastre' ? DESASTRES.map((s) => s.id) : orden === 'copias' ? ['1', '4'] : []
  },
}
