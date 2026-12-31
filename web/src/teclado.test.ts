import { describe, expect, it } from 'vitest'
import type { Seleccion } from './Codigo'
import { bloquesDe, labs } from './labs'
import { secciones, type IdSeccion } from './secciones'
import { bloqueAlLado, paginaAlLado } from './teclado'

const buscar = (id: IdSeccion) => secciones.find((s) => s.id === id)!

describe.each(labs)('las flechas en $id', (lab) => {
  it('pasan por todas las secciones y vuelven por el mismo camino', () => {
    const ida: { seccion: IdSeccion; parte: number }[] = [{ seccion: 'que-es', parte: 0 }]
    for (let p; (p = paginaAlLado(lab, buscar(ida.at(-1)!.seccion), ida.at(-1)!.parte, 1)); ) ida.push(p)
    expect([...new Set(ida.map((p) => p.seccion))]).toEqual(secciones.map((s) => s.id))
    const vuelta = [ida.at(-1)!]
    for (let p; (p = paginaAlLado(lab, buscar(vuelta.at(-1)!.seccion), vuelta.at(-1)!.parte, -1)); ) vuelta.push(p)
    expect(vuelta.reverse()).toEqual(ida)
  })

  it('pasan por cada bloque explicado de cada archivo', () => {
    let s: Seleccion | null = { archivo: lab.archivos[0]!.nombre, bloque: 0 }
    expect(bloqueAlLado(lab, s, -1)).toBeNull()
    let n = 0
    for (; s; s = bloqueAlLado(lab, s, 1)) n++
    expect(n).toBe(lab.archivos.reduce((t, a) => t + bloquesDe(lab, a.nombre).length, 0))
  })
})

it('una parte que no existe cuenta como la última', () => {
  const lab = labs[0]!
  expect(paginaAlLado(lab, buscar('romper'), 99, 1)).toEqual({ seccion: 'preguntas', parte: 0 })
})
