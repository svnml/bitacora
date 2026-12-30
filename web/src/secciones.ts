import { marked, type Token } from 'marked'
import type { Lab } from './labs'

/** Las vistas de cada lab, en orden de estudio. Las que tienen "guia" salen de ese capítulo del README. */
export const secciones = [
  { id: 'que-es', nombre: 'Qué es', guia: 'Qué es' },
  { id: 'simulador', nombre: 'Simulador', guia: null },
  { id: 'codigo', nombre: 'Código', guia: null },
  { id: 'ejecutar', nombre: 'Ejecutarlo', guia: 'Cómo ejecutarlo' },
  { id: 'romper', nombre: 'Romperlo', guia: 'Cómo romperlo' },
  { id: 'preguntas', nombre: 'Preguntas', guia: 'Preguntas' },
  { id: 'ejercicio', nombre: 'Ejercicio', guia: 'Ejercicio' },
] as const

export type Seccion = (typeof secciones)[number]
export type IdSeccion = Seccion['id']
export type Capitulo = { titulo: string; partes: { titulo: string; html: string }[] }

const esTitulo = (t: Token, nivel: number) => t.type === 'heading' && t.depth === nivel

/** Corta una lista de tokens en cada título del nivel dado. Lo previo al primero queda sin título. */
function cortar(tokens: Token[], nivel: number): { titulo: string; tokens: Token[] }[] {
  const partes: { titulo: string; tokens: Token[] }[] = [{ titulo: '', tokens: [] }]
  for (const t of tokens) {
    if (esTitulo(t, nivel)) partes.push({ titulo: (t as { text: string }).text, tokens: [] })
    else partes.at(-1)!.tokens.push(t)
  }
  return partes
}

/** Un capítulo del README. Si tiene subtítulos, cada uno es una parte que se muestra por separado. */
export function capitulo(lab: Lab, empieza: string): Capitulo | null {
  const c = cortar(marked.lexer(lab.guia), 2).find((x) => x.titulo.startsWith(empieza))
  if (!c) return null
  const partes = cortar(c.tokens, 3)
    .filter((p) => p.tokens.some((t) => t.type !== 'space'))
    .map((p) => ({ titulo: p.titulo || 'Antes de empezar', html: marked.parser(p.tokens) }))
  return { titulo: c.titulo, partes }
}
