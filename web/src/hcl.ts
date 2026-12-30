import { bloque } from './go'
import type { Rango, Trozo } from './yaml'

/** El nombre de lo que abre una línea: "resource kubernetes_secret_v1 base" o "memoria". */
const nombre = (l: string) => l.trim().replace(/\s*(=.*|\{\}?)$/, '').replaceAll('"', '')

/** Ubica un bloque o campo de Terraform: "variable equipos" o "resource kubernetes_secret_v1 base.metadata.name". */
export function ubicarHcl(fuente: string, ruta: string): Rango | null {
  const lineas = fuente.split('\n')
  let rango: Rango = { desde: 0, hasta: lineas.length }
  for (const paso of ruta.split('.')) {
    // Solo los hijos directos: los que tienen la menor sangría dentro del bloque.
    const dentro = lineas.map((l, i) => ({ l, i })).slice(rango.desde, rango.hasta).filter(({ l }) => l.trim() && !/^\s*[#})\]]/.test(l))
    const menor = Math.min(...dentro.map(({ l }) => l.search(/\S/)))
    const hijo = dentro.find(({ l }) => l.search(/\S/) === menor && nombre(l) === paso)
    if (!hijo) return null
    rango = bloque(lineas, hijo.i)
  }
  return rango
}

/** Colorea una línea de Terraform. Cubre lo que usan los labs, no todo el lenguaje. */
export function colorearHcl(linea: string): Trozo[] {
  if (/^\s*#/.test(linea)) return [{ tipo: 'comentario', valor: linea }]
  const [, sangria = '', clave = '', resto = ''] = /^(\s*)([\w-]+(?=\s*(?:=|\{|"))|"[^"]+"(?=\s*=))?(.*)$/.exec(linea)!
  const trozos: Trozo[] = [{ tipo: 'signo', valor: sangria }, { tipo: 'clave', valor: clave }]
  for (const [valor] of resto.matchAll(/"(?:\\.|[^"\\])*"?|\b\d+\b|\b(?:var|local|each|module|output)\.[\w.]+|\w+|[^\w"]+/g)) {
    trozos.push({ tipo: valor.startsWith('"') ? 'texto' : /^\d+$/.test(valor) ? 'numero' : /^\w+\./.test(valor) ? 'plantilla' : 'signo', valor })
  }
  return trozos.filter((t) => t.valor)
}
