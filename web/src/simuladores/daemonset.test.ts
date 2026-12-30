import { expect, it } from 'vitest'
import { estable, inicial, listos, reducir, type Accion, type Estado } from './daemonset'

const hacer = (e: Estado, a: Accion) => reducir(e, a)
function correr(e: Estado, minimo = 0, pasos = 60) {
  for (let i = 0; i < pasos; i++) {
    e = hacer(e, { tipo: 'paso' })
    expect(listos(e)).toBeGreaterThanOrEqual(minimo)
  }
  return e
}

it('actualiza un nodo a la vez', () => {
  const e = correr(hacer(inicial(), { tipo: 'publicar', rota: false }), 2)
  expect(estable(e)).toBe(true)
  expect(e.nodos.every((n) => n.pod!.version === 2)).toBe(true)
})

it('un nodo nuevo recibe su pod y uno que sale no lo traspasa', () => {
  let e = correr(hacer(inicial(), { tipo: 'agregarNodo' }), 3)
  expect(listos(e)).toBe(4)
  e = correr(hacer(e, { tipo: 'quitarNodo' }), 3)
  expect(listos(e)).toBe(3)
})

it('sin toleration, el nodo de control queda sin pod; al devolverla, vuelve', () => {
  let e = correr(hacer(inicial(), { tipo: 'tolerar', valor: false }))
  expect(estable(e)).toBe(true)
  expect(e.nodos.map((n) => !!n.pod)).toEqual([false, true, true])
  e = correr(hacer(e, { tipo: 'tolerar', valor: true }))
  expect(estable(e) && listos(e)).toBe(3)
})

it('una versión rota afecta a un solo nodo y se arregla publicando otra', () => {
  let e = correr(hacer(inicial(), { tipo: 'publicar', rota: true }), 2)
  expect(listos(e)).toBe(2)
  e = correr(hacer(e, { tipo: 'publicar', rota: false }), 2)
  expect(estable(e)).toBe(true)
})

it('el reemplazo de un pod borrado queda en el mismo nodo', () => {
  const antes = inicial()
  const id = antes.nodos[1]!.pod!.id
  const e = correr(hacer(antes, { tipo: 'borrar', id }), 2)
  expect(estable(e)).toBe(true)
  expect(e.nodos[1]!.pod!.id).not.toBe(id)
})
