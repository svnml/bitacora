import { describe, expect, it } from 'vitest'
import type { Seleccion } from './Codigo'
import { bloquesDe, labs } from './labs'
import { secciones } from './secciones'
import { bloqueAlLado, seccionAlLado } from './teclado'

it('derecha e izquierda pasan una vez por cada sección', () => {
  const ids = secciones.map((s) => s.id)
  expect(secciones.map((s) => seccionAlLado(s, 1))).toEqual([...ids.slice(1), undefined])
  expect(secciones.map((s) => seccionAlLado(s, -1))).toEqual([undefined, ...ids.slice(0, -1)])
})

describe.each(labs)('las flechas en $id', (lab) => {
  it('pasan por cada bloque explicado de cada archivo', () => {
    let s: Seleccion | null = { archivo: lab.archivos[0]!.nombre, bloque: 0 }
    expect(bloqueAlLado(lab, s, -1)).toBeNull()
    let n = 0
    for (; s; s = bloqueAlLado(lab, s, 1)) n++
    expect(n).toBe(lab.archivos.reduce((t, a) => t + bloquesDe(lab, a.nombre).length, 0))
  })
})
