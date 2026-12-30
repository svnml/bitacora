import { expect, it } from 'vitest'
import { deseadas, inicial, MAX, MIN, reducir, type Accion, type Estado } from './autoescalado'

const hacer = (e: Estado, ...a: Accion[]) => a.reduce(reducir, e)
const pasos = (e: Estado, n: number) => { for (let i = 0; i < n; i++) e = reducir(e, { tipo: 'paso' }); return e }

// Valores observados en el clúster.
it('calcula como el HPA real', () => {
  expect(deseadas(2, 107, 60)).toBe(4)
  expect(deseadas(4, 81, 60)).toBe(6)
  expect(deseadas(6, 62, 60)).toBe(6)
  expect(deseadas(2, 1, 60)).toBe(MIN)
})

it('sube enseguida y respeta el máximo', () => {
  const e = pasos(hacer(inicial(), { tipo: 'carga', n: 5 }), 8)
  expect(e.listos).toBe(MAX)
  expect(e.nota).toContain('máximo')
})

it('espera antes de bajar', () => {
  let e = hacer(pasos(hacer(inicial(), { tipo: 'carga', n: 3 }), 8), { tipo: 'carga', n: 0 })
  const alto = e.listos
  expect(alto).toBeGreaterThan(MIN)
  e = pasos(e, 2); expect(e.listos).toBe(alto)
  expect(pasos(e, 6).listos).toBe(MIN)
})

it('sin requests no escala', () => {
  const e = pasos(hacer(inicial(), { tipo: 'requests', valor: false }, { tipo: 'carga', n: 5 }), 8)
  expect(e.uso).toBeNull()
  expect(e.listos).toBe(MIN)
})
