import type { Mando } from './mando'

/** Dos clientes quieren los mismos asientos. Tú decides en qué orden avanza cada uno, como lo haría la base de datos. */
export type Persona = 'ana' | 'beto'
export const PERSONAS: Persona[] = ['ana', 'beto']
export const CUPO = 3
export const PIDE = 2
export type Fase = 'inicio' | 'leyo' | 'espera' | 'desconto' | 'listo'
export type Cliente = { fase: Fase; leido?: number; codigo?: 200 | 201 | 409 }
export type Regla = 'control' | 'clave'
export const REGLAS: { id: Regla; texto: string }[] = [
  { id: 'control', texto: 'Descuento en una instrucción' },
  { id: 'clave', texto: 'Idempotency-Key' },
]
export type Estado = {
  reglas: Regla[]
  /** Lo que dice la columna "libres", ya confirmado. */
  libres: number
  reservas: Persona[]
  clientes: Record<Persona, Cliente>
  mensaje: string
}
export type Accion =
  | { tipo: 'regla'; id: Regla; activa: boolean }
  | { tipo: 'avanzar' | 'reintentar'; quien: Persona }
  | { tipo: 'reiniciar' }

const limpio = (reglas: Regla[], mensaje: string): Estado => ({
  reglas, libres: CUPO, reservas: [], clientes: { ana: { fase: 'inicio' }, beto: { fase: 'inicio' } }, mensaje,
})
export const inicial = (): Estado => limpio(REGLAS.map((r) => r.id), `Quedan ${CUPO} asientos, y ana y beto quieren ${PIDE} cada uno.`)

export const vendidos = (e: Estado) => e.reservas.length * PIDE
export const deMas = (e: Estado) => Math.max(0, vendidos(e) - CUPO)
const otro = (q: Persona): Persona => (q === 'ana' ? 'beto' : 'ana')
const poner = (e: Estado, quien: Persona, c: Cliente, mensaje: string): Estado => ({ ...e, clientes: { ...e.clientes, [quien]: c }, mensaje })

/** La instrucción que ejecutaría al avanzar. */
export function siguiente(e: Estado, quien: Persona): string {
  const c = e.clientes[quien]
  switch (c.fase) {
    case 'inicio': return e.reglas.includes('control') ? `UPDATE libres - ${PIDE} WHERE libres >= ${PIDE}` : 'SELECT libres'
    case 'leyo': return `UPDATE libres = ${c.leido! - PIDE}`
    case 'espera': return `espera a ${otro(quien)}`
    case 'desconto': return 'COMMIT'
    case 'listo': return ''
  }
}

/** Con el descuento en una instrucción, la fila queda tomada hasta el COMMIT. */
function descontar(e: Estado, quien: Persona): Estado {
  if (e.clientes[otro(quien)].fase === 'desconto') return poner(e, quien, { fase: 'espera' }, `${quien} encuentra la fila tomada y espera a que ${otro(quien)} termine.`)
  if (e.libres < PIDE) return poner(e, quien, { fase: 'listo', codigo: 409 }, `Quedan ${e.libres}: no alcanzan. ${quien} recibe un 409 y no se guarda nada.`)
  return poner(e, quien, { fase: 'desconto' }, `${quien} toma la fila. Nadie más puede cambiarla hasta su COMMIT.`)
}

function avanzar(e: Estado, quien: Persona): Estado {
  const c = e.clientes[quien]
  switch (c.fase) {
    case 'inicio':
      if (e.reglas.includes('control')) return descontar(e, quien)
      return e.libres < PIDE
        ? poner(e, quien, { fase: 'listo', codigo: 409 }, `${quien} lee ${e.libres}: no alcanzan.`)
        : poner(e, quien, { fase: 'leyo', leido: e.libres }, `${quien} lee ${e.libres} y calcula que quedarán ${e.libres - PIDE}.`)
    case 'leyo': {
      const viejo = c.leido !== e.libres
      const sig = { ...e, libres: c.leido! - PIDE, reservas: [...e.reservas, quien] }
      return poner(sig, quien, { fase: 'listo', codigo: 201 }, viejo
        ? `${quien} escribe ${sig.libres}, calculado con un dato viejo. Pisa el cambio de ${otro(quien)}.`
        : `${quien} escribe ${sig.libres} y confirma.`)
    }
    case 'desconto': {
      const sig = poner({ ...e, libres: e.libres - PIDE, reservas: [...e.reservas, quien] }, quien, { fase: 'listo', codigo: 201 }, `${quien} confirma y suelta la fila.`)
      if (sig.clientes[otro(quien)].fase !== 'espera') return sig
      const despues = descontar(sig, otro(quien))
      return { ...despues, mensaje: `${sig.mensaje} ${despues.mensaje}` }
    }
    default: return e
  }
}

/** El cliente no recibió la respuesta y manda lo mismo otra vez. */
function reintentar(e: Estado, quien: Persona): Estado {
  const { codigo } = e.clientes[quien]
  if (!codigo) return e
  if (e.reglas.includes('clave') && codigo !== 409) return poner(e, quien, { fase: 'listo', codigo: 200 }, `Misma clave: ${quien} recibe su reserva original, y no se crea otra.`)
  return poner(e, quien, { fase: 'inicio' }, codigo === 409 ? `${quien} vuelve a intentarlo.` : `Sin clave, para la API es una compra nueva de ${quien}.`)
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'regla': return limpio(REGLAS.map((r) => r.id).filter((r) => (r === a.id ? a.activa : e.reglas.includes(r))), 'Cambiaste la API. La sala parte de cero.')
    case 'avanzar': return avanzar(e, a.quien)
    case 'reintentar': return reintentar(e, a.quien)
    case 'reiniciar': return limpio(e.reglas, 'La sala parte de cero.')
  }
}

const persona = (t?: string) => PERSONAS.find((p) => p === t)
const regla = (activa: boolean): Mando<Estado, Accion>['ordenes'][string] => ([id], _, enviar) => {
  const r = REGLAS.find((x) => x.id === id)
  if (!r) return [`Usa: ${activa ? 'volver' : 'quitar'} ${REGLAS.map((x) => x.id).join('|')}`]
  enviar({ tipo: 'regla', id: r.id, activa })
  return [`${r.texto}: ${activa ? 'activo' : 'quitado'}`]
}
export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: quitar control, avanzar ana, avanzar beto, reintentar ana, quitar clave, estado',
  ordenes: {
    avanzar([q], e, enviar) {
      const quien = persona(q)
      if (!quien) return ['Usa: avanzar ana|beto']
      const paso = siguiente(e, quien)
      if (!paso) return [`${quien} ya terminó. Prueba: reintentar ${quien}`]
      enviar({ tipo: 'avanzar', quien })
      return [`${quien}: ${paso}`]
    },
    reintentar([q], e, enviar) {
      const quien = persona(q)
      if (!quien) return ['Usa: reintentar ana|beto']
      if (!e.clientes[quien].codigo) return [`${quien} todavía no tiene respuesta. Usa: avanzar ${quien}`]
      enviar({ tipo: 'reintentar', quien })
      return [`${quien} manda lo mismo otra vez.`]
    },
    quitar: regla(false),
    volver: regla(true),
    estado: (_, e) => [`cupo ${CUPO}   libres ${e.libres}   vendidos ${vendidos(e)}`],
  },
  opciones(orden, previos) {
    if (previos.length) return []
    return ['avanzar', 'reintentar'].includes(orden) ? PERSONAS : ['quitar', 'volver'].includes(orden) ? REGLAS.map((r) => r.id) : []
  },
}
