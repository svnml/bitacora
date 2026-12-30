import type { Mando } from './mando'

/** Cinco trazas grabadas en el clúster, sin decir qué tienen. Los tiempos van en milisegundos. */
export type Causa = 'bien' | 'consulta' | 'conexiones' | 'vueltas' | 'cortada'
export const CAUSAS: { id: Causa; texto: string }[] = [
  { id: 'bien', texto: 'Está bien' },
  { id: 'consulta', texto: 'Una consulta espera' },
  { id: 'conexiones', texto: 'Faltan conexiones' },
  { id: 'vueltas', texto: 'Pide de más' },
  { id: 'cortada', texto: 'Traza cortada' },
]
export type Tramo = { servicio: 'taquilla' | 'api'; nivel: number; nombre: string; desde: number; dura: number }
export type Caso = { causa: Causa; tramos: Tramo[]; clave: string; explica: string }

const t = (nivel: number, servicio: Tramo['servicio'], nombre: string, desde: number, dura: number): Tramo => ({ nivel, servicio, nombre, desde, dura })
export const CASOS: Caso[] = [
  {
    causa: 'conexiones', clave: 'pool.acquire', explica: 'La consulta tardó 4,5 ms. Lo lento fue esperar una conexión libre: las tenían otras compras. Hay que buscar quién las retiene.',
    tramos: [
      t(0, 'taquilla', 'POST /comprar/:funcion', 0, 888), t(1, 'taquilla', 'GET', 0, 880), t(2, 'api', 'GET /v1/funciones/:id', 3, 876), t(3, 'api', 'pool.acquire', 3, 871), t(3, 'api', 'query SELECT', 874, 4.5),
      t(1, 'taquilla', 'POST', 880, 8.5), t(2, 'api', 'POST /v1/funciones/:id/reservas', 880, 7.8), t(3, 'api', 'pool.acquire', 880, 0), t(3, 'api', 'query INSERT', 881, 3.9), t(3, 'api', 'query UPDATE', 885, 1.1), t(3, 'api', 'query COMMIT', 886, 1.9),
    ],
  },
  {
    causa: 'bien', clave: 'POST /comprar/:funcion', explica: 'Ningún tramo se come el tiempo, y no hay esperas. Una traza sana sirve para comparar.',
    tramos: [
      t(0, 'taquilla', 'POST /comprar/:funcion', 0, 36), t(1, 'taquilla', 'GET', 0, 23), t(2, 'api', 'GET /v1/funciones/:id', 10, 13), t(3, 'api', 'pool.acquire', 11, 1), t(3, 'api', 'query SELECT', 12, 11),
      t(1, 'taquilla', 'POST', 24, 12), t(2, 'api', 'POST /v1/funciones/:id/reservas', 24, 12), t(3, 'api', 'pool.acquire', 24, 0), t(3, 'api', 'query INSERT', 25, 5.8), t(3, 'api', 'query UPDATE', 31, 1.2), t(3, 'api', 'query COMMIT', 32, 4.2),
    ],
  },
  {
    causa: 'vueltas', clave: 'GET /cartelera', explica: 'Ningún tramo es lento, pero hacen fila: la lista, y después una petición por cada función. Con 3 son 27 ms; con 300 serían casi un segundo.',
    tramos: [
      t(0, 'taquilla', 'GET /cartelera', 0, 27), t(1, 'taquilla', 'GET', 7, 9.8), t(2, 'api', 'GET /v1/funciones', 9, 7.7),
      t(1, 'taquilla', 'GET', 19, 2.7), t(2, 'api', 'GET /v1/funciones/:id', 20, 1.4), t(1, 'taquilla', 'GET', 21.7, 2.8), t(2, 'api', 'GET /v1/funciones/:id', 22.5, 1.4),
      t(1, 'taquilla', 'GET', 24.3, 2.7), t(2, 'api', 'GET /v1/funciones/:id', 25, 1.5),
    ],
  },
  {
    causa: 'cortada', clave: 'POST', explica: 'La API atendió las dos peticiones, y no aparece. La taquilla no le pasó la cabecera traceparent, así que la API empezó otras trazas.',
    tramos: [t(0, 'taquilla', 'POST /comprar/:funcion', 0, 15), t(1, 'taquilla', 'GET', 0, 2.8), t(1, 'taquilla', 'POST', 3, 12)],
  },
  {
    causa: 'consulta', clave: 'query UPDATE', explica: 'Consiguió conexión al instante, y el UPDATE tardó 806 ms en cambiar una fila. No está trabajando: espera que otra transacción la suelte.',
    tramos: [
      t(0, 'taquilla', 'POST /comprar/:funcion', 0, 842), t(1, 'taquilla', 'GET', 0, 8.6), t(2, 'api', 'GET /v1/funciones/:id', 2, 5.5), t(3, 'api', 'pool.acquire', 2, 0), t(3, 'api', 'query SELECT', 2, 4.6),
      t(1, 'taquilla', 'POST', 9, 833), t(2, 'api', 'POST /v1/funciones/:id/reservas', 9, 832), t(3, 'api', 'pool.acquire', 9, 0), t(3, 'api', 'query INSERT', 10, 6.1), t(3, 'api', 'query UPDATE', 17, 806), t(3, 'api', 'query COMMIT', 823, 18),
    ],
  },
]

export type Estado = { caso: number; tramo: number | null; respuesta: Causa | null; resueltas: number[] }
export type Accion = { tipo: 'caso'; n: number } | { tipo: 'tramo'; n: number } | { tipo: 'causa'; id: Causa } | { tipo: 'reiniciar' }
export const inicial = (): Estado => ({ caso: 0, tramo: null, respuesta: null, resueltas: [] })

/** Lo que tardó el tramo en sí, sin contar a los que llamó. Un padre siempre dura al menos lo que sus hijos. */
export function propio({ tramos }: Caso, n: number): number {
  let suma = 0
  for (let i = n + 1; i < tramos.length && tramos[i]!.nivel > tramos[n]!.nivel; i++) if (tramos[i]!.nivel === tramos[n]!.nivel + 1) suma += tramos[i]!.dura
  return Math.max(0, tramos[n]!.dura - suma)
}
export const cifra = (ms: number) => `${(ms < 10 ? ms.toFixed(1).replace(/\.0$/, '') : String(Math.round(ms))).replace('.', ',')} ms`

export function detalle(caso: Caso, n: number): string {
  const x = caso.tramos[n]!
  return `${x.servicio}, ${x.nombre}: dura ${cifra(x.dura)}, y ${cifra(propio(caso, n))} son suyos, sin contar a los que llamó.`
}

export function mensaje(e: Estado): string {
  const caso = CASOS[e.caso]!
  if (e.respuesta === caso.causa) return `Correcto. ${caso.explica}`
  if (e.respuesta) return `No es eso. ${e.tramo === null ? 'Elige un tramo para ver cuánto tiempo es suyo.' : detalle(caso, e.tramo)}`
  return e.tramo === null ? 'Elige un tramo para ver su detalle.' : detalle(caso, e.tramo)
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'caso': return CASOS[a.n] ? { ...e, caso: a.n, tramo: null, respuesta: null } : e
    // Mirar otro tramo borra una respuesta equivocada, no una correcta.
    case 'tramo': return CASOS[e.caso]!.tramos[a.n] ? { ...e, tramo: a.n, respuesta: e.respuesta === CASOS[e.caso]!.causa ? e.respuesta : null } : e
    case 'causa': return { ...e, respuesta: a.id, resueltas: a.id === CASOS[e.caso]!.causa && !e.resueltas.includes(e.caso) ? [...e.resueltas, e.caso] : e.resueltas }
    case 'reiniciar': return inicial()
  }
}

export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: traza 2, tramo 4, causa consulta, estado',
  ordenes: {
    traza([n], _, enviar) {
      const i = Number(n) - 1
      if (!CASOS[i]) return [`Usa: traza 1 a ${CASOS.length}`]
      enviar({ tipo: 'caso', n: i })
      return [`Traza ${n}: ${CASOS[i].tramos.length} tramos, ${cifra(CASOS[i].tramos[0]!.dura)}`]
    },
    tramo([n], e, enviar) {
      const caso = CASOS[e.caso]!, i = Number(n) - 1
      if (!caso.tramos[i]) return [`Usa: tramo 1 a ${caso.tramos.length}`]
      enviar({ tipo: 'tramo', n: i })
      return [detalle(caso, i)]
    },
    causa([id], e, enviar) {
      const causa = CAUSAS.find((c) => c.id === id)
      if (!causa) return [`Usa: causa ${CAUSAS.map((c) => c.id).join('|')}`]
      enviar({ tipo: 'causa', id: causa.id })
      return [mensaje({ ...e, respuesta: causa.id })]
    },
    estado: (_, e) => [`traza ${e.caso + 1}   resueltas ${e.resueltas.length} de ${CASOS.length}`],
  },
  opciones(orden, previos, e) {
    if (previos.length) return []
    const hasta = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1))
    return orden === 'traza' ? hasta(CASOS.length) : orden === 'tramo' ? hasta(CASOS[e.caso]!.tramos.length) : orden === 'causa' ? CAUSAS.map((c) => c.id) : []
  },
}
