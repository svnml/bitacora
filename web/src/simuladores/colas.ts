/** Versión reducida de una cola con DLQ. Un paso equivale a un segundo. */
export type Tipo = 'normal' | 'defectuoso'
export type Lugar = 'cola' | 'proceso' | 'hecho' | 'dlq'
export type Mensaje = { n: number; pedido: number; tipo: Tipo; lugar: Lugar; intentos: number; faltan: number }
export type Estado = {
  mensajes: Mensaje[]
  cobros: Record<number, number>
  conDlq: boolean
  idempotente: boolean
  ultimo: number
  n: number
  nota: string
}
export type Accion =
  | { tipo: 'paso' }
  | { tipo: 'enviar'; clase: Tipo | 'repetido' }
  | { tipo: 'caer' }
  | { tipo: 'devolver' }
  | { tipo: 'dlq'; valor: boolean }
  | { tipo: 'idempotencia'; valor: boolean }
  | { tipo: 'reiniciar' }

export const CONSUMIDORES = 2
export const MAX_INTENTOS = 3
export const PLAZO = 5
const TRABAJO = 2
const MAX_MENSAJES = 24

export const inicial = (): Estado => ({ mensajes: [], cobros: {}, conDlq: true, idempotente: true, ultimo: 0, n: 0, nota: 'Envía un pedido para empezar.' })
export const en = (e: Estado, lugar: Lugar) => e.mensajes.filter((m) => m.lugar === lugar)
export const deMas = (e: Estado) => Object.values(e.cobros).filter((n) => n > 1).length
/** Un mensaje pospuesto espera en la cola, pero nadie lo puede ver todavía. */
export const oculto = (m: Mensaje) => m.lugar === 'cola' && m.faltan > 0
export const quieto = (e: Estado) => !e.mensajes.some((m) => m.lugar === 'cola' || m.lugar === 'proceso')

function agregar(e: Estado, pedido: number, tipo: Tipo): Estado {
  const mensaje: Mensaje = { n: e.n + 1, pedido, tipo, lugar: 'cola', intentos: 0, faltan: 0 }
  // Los terminados más antiguos se olvidan, para que el tablero no crezca sin fin.
  let sobran = e.mensajes.length + 1 - MAX_MENSAJES
  const mensajes = e.mensajes.filter((m) => !(m.lugar === 'hecho' && sobran-- > 0))
  return { ...e, n: e.n + 1, mensajes: [...mensajes, mensaje] }
}

function terminar(e: Estado, m: Mensaje): [Mensaje, Estado] {
  if (m.tipo === 'defectuoso') {
    const espera = Math.min(2 ** m.intentos, 8)
    return [{ ...m, lugar: 'cola', faltan: espera }, { ...e, nota: `El pedido ${m.pedido} es inválido, intento ${m.intentos}. Vuelve en ${espera} s.` }]
  }
  if (e.idempotente && e.cobros[m.pedido]) return [{ ...m, lugar: 'hecho' }, { ...e, nota: `El pedido ${m.pedido} ya estaba cobrado. Se descarta.` }]
  const veces = (e.cobros[m.pedido] ?? 0) + 1
  return [{ ...m, lugar: 'hecho' }, { ...e, cobros: { ...e.cobros, [m.pedido]: veces }, nota: veces > 1 ? `El pedido ${m.pedido} se cobró ${veces} veces.` : `Pedido ${m.pedido} cobrado.` }]
}

function paso(e: Estado): Estado {
  let sig = e
  let mensajes = e.mensajes.map((m) => {
    if (m.faltan === 0) return m
    if (m.lugar === 'cola') return { ...m, faltan: m.faltan - 1 }
    if (m.lugar !== 'proceso') return m
    if (m.faltan > 1) return { ...m, faltan: m.faltan - 1 }
    const [despues, estado] = terminar(sig, m)
    sig = estado
    return despues
  })
  // La cola entrega lo visible. Al superar los intentos, en vez de entregarlo lo aparta.
  let libres = CONSUMIDORES - mensajes.filter((m) => m.lugar === 'proceso').length
  mensajes = mensajes.map((m) => {
    if (m.lugar !== 'cola' || m.faltan > 0) return m
    if (sig.conDlq && m.intentos >= MAX_INTENTOS) {
      sig = { ...sig, nota: `El pedido ${m.pedido} agotó sus ${MAX_INTENTOS} intentos y pasó a la DLQ.` }
      return { ...m, lugar: 'dlq' as const }
    }
    if (libres <= 0) return m
    // El registro evita que dos consumidores cobren a la vez el mismo pedido.
    if (sig.idempotente && mensajes.some((x) => x.lugar === 'proceso' && x.pedido === m.pedido)) return m
    libres--
    return { ...m, lugar: 'proceso' as const, intentos: m.intentos + 1, faltan: TRABAJO }
  })
  return { ...sig, mensajes }
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'paso': return quieto(e) ? e : paso(e)
    case 'enviar': {
      const pedido = e.ultimo + 1
      const nuevo = { ...e, ultimo: pedido, nota: `Pedido ${pedido} enviado${a.clase === 'repetido' ? ' dos veces' : ''}.` }
      if (a.clase !== 'repetido') return agregar(nuevo, pedido, a.clase)
      return agregar(agregar(nuevo, pedido, 'normal'), pedido, 'normal')
    }
    case 'caer': {
      const cuantos = en(e, 'proceso').length
      if (!cuantos) return { ...e, nota: 'Nadie estaba procesando. No se perdió nada.' }
      return {
        ...e, nota: `Los consumidores cayeron. Lo que procesaban vuelve en ${PLAZO} s.`,
        mensajes: e.mensajes.map((m) => (m.lugar === 'proceso' ? { ...m, lugar: 'cola', faltan: PLAZO } : m)),
      }
    }
    // Se supone que ya se corrigió la causa: por eso vuelven como pedidos normales.
    case 'devolver': return {
      ...e, nota: en(e, 'dlq').length ? 'Corregiste la causa y devolviste los mensajes.' : 'La DLQ está vacía.',
      mensajes: e.mensajes.map((m) => (m.lugar === 'dlq' ? { ...m, lugar: 'cola', tipo: 'normal', intentos: 0, faltan: 0 } : m)),
    }
    case 'dlq': return { ...e, conDlq: a.valor }
    case 'idempotencia': return { ...e, idempotente: a.valor }
    case 'reiniciar': return inicial()
  }
}
