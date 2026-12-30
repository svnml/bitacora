import { expect, it, vi } from 'vitest'
import { deMas, inicial, mando, reducir, vendidos, type Accion, type Estado, type Persona } from './api'

const hacer = (e: Estado, ...a: Accion[]) => a.reduce(reducir, e)
const av = (quien: Persona): Accion => ({ tipo: 'avanzar', quien })
const re = (quien: Persona): Accion => ({ tipo: 'reintentar', quien })
const sin = (id: 'control' | 'clave') => hacer(inicial(), { tipo: 'regla', id, activa: false })
const codigos = (e: Estado) => [e.clientes.ana.codigo, e.clientes.beto.codigo]

it('leer y después escribir vende de más si se cruzan', () => {
  const e = hacer(sin('control'), av('ana'), av('beto'), av('ana'), av('beto'))
  expect(codigos(e)).toEqual([201, 201])
  expect([vendidos(e), e.libres, deMas(e)]).toEqual([4, 1, 1])
})

it('de a uno a la vez, el mismo código no falla', () => {
  const e = hacer(sin('control'), av('ana'), av('ana'), av('beto'))
  expect([codigos(e), deMas(e)]).toEqual([[201, 409], 0])
})

it('en una sola instrucción, en ningún orden se vende de más', () => {
  const probar = (e: Estado, pasos: number): void => {
    expect(deMas(e)).toBe(0)
    if (e.clientes.ana.codigo && e.clientes.beto.codigo) { expect(codigos(e).toSorted()).toEqual([201, 409]); expect(e.libres).toBe(1) }
    if (pasos) for (const q of ['ana', 'beto'] as const) probar(reducir(e, av(q)), pasos - 1)
  }
  probar(inicial(), 6)
})

it('el segundo espera la fila y decide con el dato nuevo', () => {
  let e = hacer(inicial(), av('ana'), av('beto'))
  expect(e.clientes.beto.fase).toBe('espera')
  e = hacer(e, av('ana'))
  expect(codigos(e)).toEqual([201, 409])
})

it('reintentar duplica solo si no hay clave', () => {
  const con = hacer(inicial(), av('ana'), av('ana'), re('ana'))
  expect([con.clientes.ana.codigo, vendidos(con)]).toEqual([200, 2])
  const doble = hacer(sin('clave'), { tipo: 'regla', id: 'control', activa: false }, av('beto'), av('ana'), av('ana'), re('ana'))
  expect(doble.clientes.ana.fase).toBe('inicio')
  expect(hacer(inicial(), re('ana'))).toEqual(inicial())
})

it('la terminal avisa lo que falta', () => {
  const enviar = vi.fn()
  expect(mando.ordenes.avanzar!(['ana'], inicial(), enviar)![0]).toContain('UPDATE')
  expect(enviar).toHaveBeenCalledOnce()
  expect(mando.ordenes.reintentar!(['ana'], inicial(), enviar)![0]).toContain('todavía')
  expect(mando.ordenes.avanzar!(['eva'], inicial(), enviar)![0]).toContain('Usa:')
  expect(enviar).toHaveBeenCalledOnce()
})
