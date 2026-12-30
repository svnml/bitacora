import { expect, it } from 'vitest'
import { activos, estable, inicial, listos, reducir, type Accion, type Estado } from './deployment'

/** Avanza comprobando en cada paso los límites de maxSurge 1 y maxUnavailable 0. */
function correr(e: Estado, pasos = 40, minimo = e.replicas) {
  for (let i = 0; i < pasos; i++) {
    e = reducir(e, { tipo: 'paso' })
    expect(activos(e).length).toBeLessThanOrEqual(e.replicas + 1)
    expect(listos(e).length).toBeGreaterThanOrEqual(minimo)
  }
  return e
}
const hacer = (e: Estado, a: Accion) => reducir(e, a)

it('publica una versión sin bajar de las réplicas pedidas', () => {
  const e = correr(hacer(inicial(), { tipo: 'publicar', rota: false }))
  expect(estable(e)).toBe(true)
  expect(e.pods.every((p) => p.version === 2)).toBe(true)
})

it('una versión rota se detiene con la anterior atendiendo, y se puede volver', () => {
  let e = correr(hacer(inicial(), { tipo: 'publicar', rota: true }))
  expect(listos(e).map((p) => p.version)).toEqual([1, 1, 1])
  expect(e.pods.filter((p) => p.fase === 'fallando')).toHaveLength(1)
  e = correr(hacer(e, { tipo: 'volver' }))
  expect(estable(e)).toBe(true)
})

it('repone un pod borrado', () => {
  const antes = inicial()
  const id = antes.pods[0]!.id
  const e = correr(hacer(antes, { tipo: 'borrar', id }), 10, 2)
  expect(estable(e)).toBe(true)
  expect(e.pods.some((p) => p.id === id)).toBe(false)
})

it('escala hacia arriba y hacia abajo', () => {
  let e = correr(hacer(inicial(), { tipo: 'escalar', replicas: 5 }), 10, 3)
  expect(estable(e) && e.pods.length).toBe(5)
  e = hacer(e, { tipo: 'escalar', replicas: 2 })
  for (let i = 0; i < 10; i++) e = hacer(e, { tipo: 'paso' })
  expect(estable(e) && e.pods.length).toBe(2)
})

it('no repite nombres de pods', () => {
  let e = inicial()
  for (let i = 0; i < 20; i++) e = correr(hacer(e, { tipo: 'publicar', rota: false }), 20)
  expect(new Set(e.pods.map((p) => p.id)).size).toBe(e.pods.length)
})
