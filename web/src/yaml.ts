import { isMap, isScalar, isSeq, LineCounter, parseAllDocuments, type Node } from 'yaml'

export type Rango = { desde: number; hasta: number }

/**
 * Devuelve las líneas (desde 1) que ocupa un campo, por ejemplo "spec.containers.0.image".
 * Si el archivo tiene varios objetos, se antepone su tipo: "Service/spec.ports".
 */
export function ubicar(fuente: string, ruta: string): Rango | null {
  const lineas = new LineCounter()
  const [, kind, campo] = /^(?:([A-Z]\w+)\/)?(.+)$/.exec(ruta)!
  const documentos = [...parseAllDocuments(fuente, { lineCounter: lineas })]
  let nodo = (documentos.find((d) => !kind || d.get('kind') === kind)?.contents ?? null) as Node | null
  let inicio = 0

  for (const paso of campo!.split('.')) {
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

/** Las plantillas de Helm no son YAML hasta que se rellenan. Se distinguen de otros usos de {{ }}, que van dentro de un texto. */
export const esPlantilla = (fuente: string) => /^\s*\{\{|: "?\{\{/m.test(fuente)

const CONTROL = /^\s*\{\{-?\s*(if|with|range|define|else|end|\/\*)/

/** Cambia cada {{ }} por un relleno del mismo largo: queda un YAML con las mismas líneas y columnas. */
const rellenar = (fuente: string) => fuente.split('\n').map((linea) => {
  if (CONTROL.test(linea)) return ' '.repeat(linea.length)
  const [, sangria, sola] = /^(\s*)(\{\{.*\}\})$/.exec(linea) ?? []
  // Sola en su línea escribe varios campos, así que ocupa el lugar de uno.
  if (sola) return `${sangria}${'x'.repeat(sola.length - 1)}:`
  return linea.replace(/\{\{.*?\}\}/g, (m) => 'x'.repeat(m.length))
}).join('\n')

/** Igual que ubicar, en una plantilla. También encuentra bloques: "if .Values.x" o "define libreria.selector". */
export function ubicarPlantilla(fuente: string, ruta: string): Rango | null {
  if (!/^(if|with|range|define) /.test(ruta)) return ubicar(rellenar(fuente), ruta)
  const lineas = fuente.split('\n')
  const inicio = lineas.findIndex((l) => CONTROL.test(l) && l.replace(/^\s*\{\{-?\s*|\s*-?\}\}$|"/g, '') === ruta)
  if (inicio === -1) return null
  let abiertos = 0
  for (let i = inicio; i < lineas.length; i++) {
    const [, palabra] = CONTROL.exec(lineas[i]!) ?? []
    if (palabra === 'end') abiertos--
    else if (/^(if|with|range|define)$/.test(palabra ?? '')) abiertos++
    if (!abiertos) return { desde: inicio + 1, hasta: i + 1 }
  }
  return null
}

export type Trozo = { tipo: 'clave' | 'texto' | 'numero' | 'comentario' | 'signo' | 'plantilla'; valor: string }

/** Colorea una línea de YAML, JSON o plantilla. Cubre lo que usan los labs, no todo el lenguaje. */
export function colorear(linea: string): Trozo[] {
  if (/^\s*(#|\{\{-?\s*\/\*)/.test(linea)) return [{ tipo: 'comentario', valor: linea }]
  const m = /^(\s*(?:- )?)(?:("?[\w./$-]+"?)(:)(?=\s|$))?(.*)$/.exec(linea)!
  const [, sangria = '', clave, dosPuntos, resto = ''] = m
  const trozos: Trozo[] = []
  if (sangria) trozos.push({ tipo: 'signo', valor: sangria })
  if (clave) trozos.push({ tipo: 'clave', valor: clave }, { tipo: 'signo', valor: dosPuntos! })
  for (const valor of resto.split(/(\{\{.*?\}\})/)) {
    if (valor) trozos.push({ tipo: valor.startsWith('{{') ? 'plantilla' : /^\s*(\d+|true|false),?$/.test(valor) ? 'numero' : 'texto', valor })
  }
  return trozos
}
