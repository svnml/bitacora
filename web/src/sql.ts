import { bloque } from './go'
import type { Rango, Trozo } from './yaml'

/** Ubica una instrucción por cómo empieza, "CREATE TABLE reservas", o una columna suya, "CREATE TABLE reservas.clave". */
export function ubicarSql(fuente: string, ruta: string): Rango | null {
  const lineas = fuente.split('\n')
  const [inicio, columna] = ruta.split('.')
  const i = lineas.findIndex((l) => l.startsWith(inicio!))
  if (i === -1) return null
  const todo = bloque(lineas, i)
  if (!columna) return todo
  const j = lineas.findIndex((l, n) => n > i && n < todo.hasta && l.trim().split(/\s/)[0] === columna)
  return j === -1 ? null : { desde: j + 1, hasta: j + 1 }
}

export function colorearSql(linea: string): Trozo[] {
  return [...linea.matchAll(/--.*$|'[^']*'?|\b\d+\b|\w+|[^\w'-]+|-/g)].map(([valor]) => ({
    valor,
    tipo: valor.startsWith('--') ? 'comentario' : valor.startsWith("'") ? 'texto' : /^\d+$/.test(valor) ? 'numero' : /^[A-Z]{2,}$/.test(valor) ? 'clave' : 'signo',
  }))
}
