/**
 * Versión reducida de Prometheus: en cada paso consulta a todos los objetivos y evalúa las alertas.
 * Un paso equivale a un scrape_interval.
 */
export type Situacion = 'responde' | 'falla' | 'ausente'
/** 1 respondió, 0 no respondió, null no hay serie. */
export type Muestra = 1 | 0 | null
export type Objetivo = { nombre: string; job: 'nodos' | 'web'; situacion: Situacion; muestras: Muestra[] }
export type NombreAlerta = 'NodoSinMetricas' | 'FaltaUnNodo' | 'WebCaida'
export type EstadoAlerta = 'inactiva' | 'pendiente' | 'activa'
export type Alerta = { nombre: NombreAlerta; expr: string; pasos: number }
export type Estado = { objetivos: Objetivo[]; alertas: Alerta[]; espera: number; pausa: boolean; n: number }
export type Accion =
  | { tipo: 'paso' }
  | { tipo: 'cambiar'; nombre: string; situacion: Situacion }
  | { tipo: 'espera'; pasos: number }
  | { tipo: 'pausa'; valor: boolean }
  | { tipo: 'reiniciar' }

export const HISTORIA = 24
export const MAX_ESPERA = 8

export function inicial(): Estado {
  const objetivo = (nombre: string, job: Objetivo['job']): Objetivo =>
    ({ nombre, job, situacion: 'responde', muestras: Array<Muestra>(HISTORIA).fill(1) })
  return {
    objetivos: [objetivo('server-0', 'nodos'), objetivo('agent-0', 'nodos'), objetivo('agent-1', 'nodos'), objetivo('web', 'web')],
    alertas: [
      { nombre: 'NodoSinMetricas', expr: 'up == 0', pasos: 0 },
      { nombre: 'FaltaUnNodo', expr: 'count(up) < máximo reciente', pasos: 0 },
      { nombre: 'WebCaida', expr: 'probe_success == 0', pasos: 0 },
    ],
    espera: 4, pausa: false, n: 0,
  }
}

const ultima = (o: Objetivo) => o.muestras.at(-1)!
const nodos = (e: Estado) => e.objetivos.filter((o) => o.job === 'nodos')
export const contar = (e: Estado) => nodos(e).filter((o) => ultima(o) !== null).length

function maximoReciente(e: Estado): number {
  return Math.max(...Array.from({ length: HISTORIA }, (_, i) => nodos(e).filter((o) => o.muestras[i] !== null).length))
}

export function cumple(e: Estado, nombre: NombreAlerta): boolean {
  if (nombre === 'NodoSinMetricas') return nodos(e).some((o) => ultima(o) === 0)
  if (nombre === 'WebCaida') return e.objetivos.some((o) => o.job === 'web' && ultima(o) === 0)
  return contar(e) === 0 || contar(e) < maximoReciente(e)
}

/** Con "for", la condición tiene que mantenerse durante toda la espera. */
export const estadoDe = (e: Estado, a: Alerta): EstadoAlerta =>
  a.pasos === 0 ? 'inactiva' : a.pasos > e.espera ? 'activa' : 'pendiente'

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'paso': {
      const objetivos = e.objetivos.map((o): Objetivo => {
        // La sonda siempre deja una muestra: aunque la web no exista, el resultado es 0.
        const m: Muestra = o.situacion === 'responde' ? 1 : o.situacion === 'ausente' && o.job === 'nodos' ? null : 0
        return { ...o, muestras: [...o.muestras.slice(1), m] }
      })
      const sig = { ...e, objetivos, n: e.n + 1 }
      return { ...sig, alertas: e.alertas.map((x) => ({ ...x, pasos: cumple(sig, x.nombre) ? x.pasos + 1 : 0 })) }
    }
    case 'cambiar':
      return { ...e, objetivos: e.objetivos.map((o) => (o.nombre === a.nombre ? { ...o, situacion: a.situacion } : o)) }
    case 'espera':
      return { ...e, espera: Math.min(MAX_ESPERA, Math.max(0, a.pasos)) }
    case 'pausa':
      return { ...e, pausa: a.valor }
    case 'reiniciar':
      return inicial()
  }
}
