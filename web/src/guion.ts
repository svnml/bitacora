import type { Rango, Trozo } from './yaml'

/** Ubica una línea de un guion de shell por cómo empieza, sin contar la sangría. Si abre un bloque o sigue en la línea siguiente, lo incluye. */
export function ubicarGuion(fuente: string, ruta: string): Rango | null {
  const lineas = fuente.split('\n')
  const i = lineas.findIndex((l) => l.trim().startsWith(ruta))
  if (i === -1) return null
  const sangria = /^\s*/.exec(lineas[i]!)![0]
  const cierre = /^(if|while|until|for)\b/.test(ruta) ? /^(fi|done)\b/ : null
  const texto = /<<-?'?(\w+)'?/.exec(lineas[i]!)?.[1]
  let j = i
  if (texto) while (j < lineas.length - 1 && lineas[j] !== texto) j++
  else if (cierre && !/\b(fi|done)$/.test(lineas[i]!)) while (j < lineas.length - 1 && !(lineas[j]!.startsWith(sangria) && cierre.test(lineas[j]!.slice(sangria.length)))) j++
  else while (lineas[j]!.endsWith('\\')) j++
  return { desde: i + 1, hasta: j + 1 }
}

const CLAVES = new Set(['if', 'then', 'else', 'fi', 'while', 'until', 'for', 'do', 'done', 'exit', 'set'])
export function colorearGuion(linea: string): Trozo[] {
  if (/^\s*#/.test(linea)) return [{ valor: linea, tipo: 'comentario' }]
  return [...linea.matchAll(/"[^"]*"?|'[^']*'?|\w+|[^\w"']+/g)].map(([valor]) => ({
    valor, tipo: /^["']/.test(valor) ? 'texto' : /^\d+$/.test(valor) ? 'numero' : CLAVES.has(valor) ? 'clave' : 'signo',
  }))
}
