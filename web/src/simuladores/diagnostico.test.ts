import { expect, it } from 'vitest'
import casos from '../../../labs/diagnostico/casos.json'
import salidas from '../../../labs/diagnostico/salidas.json'
import { casoDe, CONSULTAS, inicial, reducir, TOTAL, type Estado } from './diagnostico'

it('cada caso está completo y tiene todas sus salidas grabadas', () => {
  const ids = casos.map((c) => c.id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(Object.keys(salidas).sort()).toEqual([...ids].sort())
  for (const c of casos) {
    expect(c.pistas).toHaveLength(3)
    expect(c.arreglo.length && c.romper.length).toBeGreaterThan(0)
    expect(new Set([c.id, ...c.confunde]).size).toBe(4)
    for (const otro of c.confunde) expect(ids).toContain(otro)
    for (const q of CONSULTAS) expect((salidas as Record<string, Record<string, string>>)[c.id]![q], `${c.id}/${q}`).toBeTruthy()
  }
})

it('una respuesta mala se descarta y la buena resuelve', () => {
  let e = inicial(0.5)
  const mala = casoDe(e.id).confunde[0]!
  e = reducir(e, { tipo: 'responder', id: mala })
  expect([e.resuelto, e.fallidas]).toEqual([false, [mala]])
  e = reducir(e, { tipo: 'responder', id: e.id })
  expect([e.resuelto, e.resueltos]).toEqual([true, [e.id]])
})

it('las pistas llegan de a una y se acaban', () => {
  let e = inicial(0)
  for (let i = 0; i < 5; i++) e = reducir(e, { tipo: 'pista' })
  expect(e.pistas).toBe(3)
})

it('recorre todos los casos antes de repetir', () => {
  let e: Estado = inicial(0.3)
  const vistos = new Set<string>()
  for (let i = 0; i < TOTAL; i++) {
    expect(vistos.has(e.id)).toBe(false)
    expect(e.opciones).toContain(e.id)
    vistos.add(e.id)
    e = reducir(reducir(e, { tipo: 'responder', id: e.id }), { tipo: 'nuevo', azar: (i * 0.37) % 1 })
  }
  expect([vistos.size, e.resueltos]).toEqual([TOTAL, []])
})
