import { expect, it } from 'vitest'
import { deMas, en, inicial, MAX_INTENTOS, quieto, reducir, type Accion, type Estado } from './colas'

const hacer = (e: Estado, ...a: Accion[]) => a.reduce(reducir, e)
const pasos = (e: Estado, n: number) => { for (let i = 0; i < n; i++) e = reducir(e, { tipo: 'paso' }); return e }
const enviar = (clase: 'normal' | 'defectuoso' | 'repetido'): Accion => ({ tipo: 'enviar', clase })

it('procesa los pedidos y se detiene', () => {
  const e = pasos(hacer(inicial(), enviar('normal'), enviar('normal'), enviar('normal')), 12)
  expect(en(e, 'hecho')).toHaveLength(3)
  expect(quieto(e)).toBe(true)
})

it('un defectuoso termina en la DLQ después de los intentos, y no frena a los demás', () => {
  const e = pasos(hacer(inicial(), enviar('defectuoso'), enviar('normal')), 40)
  expect(en(e, 'dlq').map((m) => m.intentos)).toEqual([MAX_INTENTOS])
  expect(en(e, 'hecho')).toHaveLength(1)
})

it('sin DLQ se reintenta para siempre', () => {
  const e = pasos(hacer(inicial(), { tipo: 'dlq', valor: false }, enviar('defectuoso')), 80)
  expect(quieto(e)).toBe(false)
  expect(e.mensajes[0]!.intentos).toBeGreaterThan(MAX_INTENTOS)
})

it('un repetido se cobra una vez con registro, y dos sin él', () => {
  expect(deMas(pasos(hacer(inicial(), enviar('repetido')), 20))).toBe(0)
  expect(deMas(pasos(hacer(inicial(), { tipo: 'idempotencia', valor: false }, enviar('repetido')), 20))).toBe(1)
})

it('si el consumidor cae, el mensaje vuelve y se procesa', () => {
  const e = hacer(pasos(hacer(inicial(), enviar('normal')), 1), { tipo: 'caer' })
  expect(en(e, 'cola')).toHaveLength(1)
  expect(en(pasos(e, 12), 'hecho')).toHaveLength(1)
  expect(deMas(pasos(e, 12))).toBe(0)
})

it('lo devuelto desde la DLQ se procesa', () => {
  const e = hacer(pasos(hacer(inicial(), enviar('defectuoso')), 40), { tipo: 'devolver' })
  expect(en(pasos(e, 6), 'hecho')).toHaveLength(1)
})
