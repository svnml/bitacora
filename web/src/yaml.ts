import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node } from 'yaml'

export type Rango = { desde: number; hasta: number }

/** Devuelve las líneas (desde 1) que ocupa un campo, por ejemplo "spec.containers.0.image". */
export function ubicar(fuente: string, ruta: string): Rango | null {
  const lineas = new LineCounter()
  let nodo = parseDocument(fuente, { lineCounter: lineas }).contents as Node | null
  let inicio = 0

  for (const paso of ruta.split('.')) {
    if (isMap(nodo)) {
      const par = nodo.items.find((p) => isScalar(p.key) && String(p.key.value) === paso)
      if (!par) return null
      inicio = (par.key as Node).range![0]
      nodo = par.value as Node | null
    } else if (isSeq(nodo)) {
      const item = nodo.items[Number(paso)] as Node | undefined
      if (!item) return null
      inicio = item.range![0]
      nodo = item
    } else return null
  }

  const fin = nodo?.range ? nodo.range[1] : inicio + 1
  return { desde: lineas.linePos(inicio).line, hasta: lineas.linePos(Math.max(inicio, fin - 1)).line }
}

export type Trozo = { tipo: 'clave' | 'texto' | 'numero' | 'comentario' | 'signo'; valor: string }

/** Colorea una línea de YAML. Cubre lo que usan los labs, no todo el lenguaje. */
export function colorear(linea: string): Trozo[] {
  if (/^\s*#/.test(linea)) return [{ tipo: 'comentario', valor: linea }]
  const m = /^(\s*(?:- )?)(?:([\w./-]+)(:)(?=\s|$))?(.*)$/.exec(linea)!
  const [, sangria = '', clave, dosPuntos, resto = ''] = m
  const trozos: Trozo[] = []
  if (sangria) trozos.push({ tipo: 'signo', valor: sangria })
  if (clave) trozos.push({ tipo: 'clave', valor: clave }, { tipo: 'signo', valor: dosPuntos! })
  if (resto) trozos.push({ tipo: /^\s*(\d+|true|false)$/.test(resto) ? 'numero' : 'texto', valor: resto })
  return trozos
}
