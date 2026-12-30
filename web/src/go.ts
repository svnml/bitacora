import type { Rango, Trozo } from './yaml'

const sangria = (l: string) => /^\s*/.exec(l)![0]

/** Desde la línea i hasta la que cierra su bloque; si no abre ninguno, es solo esa línea. */
export function bloque(lineas: string[], i: number): Rango {
  if (!/[{([]$/.test(lineas[i]!)) return { desde: i + 1, hasta: i + 1 }
  const margen = sangria(lineas[i]!)
  const fin = lineas.findIndex((l, j) => j > i && l.startsWith(margen) && /^[})\]]/.test(l.slice(margen.length)))
  return fin === -1 ? { desde: i + 1, hasta: i + 1 } : { desde: i + 1, hasta: fin + 1 }
}

/** Ubica una función o tipo por su nombre, "Atender", o la primera línea que menciona algo dentro, "Atender/Reclamar". */
export function ubicarGo(fuente: string, ruta: string): Rango | null {
  const lineas = fuente.split('\n')
  const [nombre, dentro] = ruta.split('/')
  const i = lineas.findIndex((l) => new RegExp(`^(func (\\([^)]*\\) )?|type |var )${nombre}\\b`).test(l))
  if (i === -1) return null
  const todo = bloque(lineas, i)
  if (!dentro) return todo
  const j = lineas.findIndex((l, n) => n > i && n < todo.hasta && !/^\s*\/\//.test(l) && new RegExp(`\\b${dentro}\\b`).test(l))
  return j === -1 ? null : bloque(lineas, j)
}

const CLAVES = /^(break|case|const|continue|default|defer|for|func|go|if|import|interface|map|package|range|return|select|struct|switch|type|var)$/

/** Colorea una línea de Go. Cubre lo que usan los labs, no todo el lenguaje. */
export function colorearGo(linea: string): Trozo[] {
  return [...linea.matchAll(/\/\/.*$|"(?:\\.|[^"\\])*"?|`[^`]*`?|\d\w*|[A-Za-z_]\w*|[^\w"`/]+|\//g)].map(([valor]) => ({
    valor,
    tipo: valor.startsWith('//') ? 'comentario' : /^["`]/.test(valor) ? 'texto' : /^\d/.test(valor) ? 'numero' : CLAVES.test(valor) ? 'clave' : 'signo',
  }))
}
