import { expect, it } from 'vitest'
import { estable, inicial, listos, reducir, type Accion, type Estado } from './statefulset'

const hacer = (e: Estado, ...a: Accion[]) => a.reduce(reducir, e)
const asentar = (e: Estado) => { for (let i = 0; i < 40 && !estable(e); i++) e = reducir(e, { tipo: 'paso' }); expect(estable(e)).toBe(true); return e }

it('crea en orden y de a uno', () => {
  let e = hacer(inicial(), { tipo: 'escalar', replicas: 3 })
  for (let i = 0; i < 20; i++) {
    e = reducir(e, { tipo: 'paso' })
    expect(e.ordinales.filter((o) => o.fase === 'iniciando').length).toBeLessThanOrEqual(1)
    if (e.ordinales[2]!.fase) expect(listos(e)).toEqual(expect.arrayContaining([0, 1]))
  }
  expect(listos(e)).toEqual([0, 1, 2])
})

it('un pod borrado vuelve con sus datos', () => {
  const e = asentar(hacer(inicial(), { tipo: 'borrar', i: 0 }))
  expect(e.ordinales[0]).toMatchObject({ fase: 'lista', filas: 2 })
})

it('al achicar se va el último, pero su volumen queda y se reutiliza', () => {
  let e = asentar(hacer(inicial(), { tipo: 'escalar', replicas: 2 }))
  e = hacer(e, { tipo: 'escribir', por: 'servicio' }, { tipo: 'escribir', por: 'servicio' })
  expect(e.ordinales.map((o) => o.filas)).toEqual([3, 1, 0])
  e = asentar(hacer(e, { tipo: 'escalar', replicas: 1 }))
  expect(e.ordinales[1]).toMatchObject({ fase: null, volumen: true, filas: 1 })
  expect(asentar(hacer(e, { tipo: 'escalar', replicas: 2 })).ordinales[1]!.filas).toBe(1)
  expect(hacer(e, { tipo: 'borrarVolumen', i: 1 }).ordinales[1]).toMatchObject({ volumen: false, filas: 0 })
})

it('no borra un volumen en uso ni escribe sin pods', () => {
  expect(hacer(inicial(), { tipo: 'borrarVolumen', i: 0 }).ordinales[0]!.volumen).toBe(true)
  const e = hacer(asentar(hacer(inicial(), { tipo: 'escalar', replicas: 0 })), { tipo: 'escribir', por: 'servicio' })
  expect(e.ordinales[0]!.filas).toBe(2)
})
