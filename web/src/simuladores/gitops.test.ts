import { expect, it } from 'vitest'
import { diferencias, estadoSync, inicial, quieto, reducir, type Accion, type Estado } from './gitops'

const hacer = (e: Estado, ...a: Accion[]) => a.reduce(reducir, e)
const asentar = (e: Estado) => { for (let i = 0; i < 30 && !quieto(e); i++) e = reducir(e, { tipo: 'paso' }); expect(quieto(e)).toBe(true); return e }

it('un commit llega solo al clúster, y revertir vuelve atrás', () => {
  let e = asentar(hacer(inicial(), { tipo: 'commit', cambio: 'version' }))
  expect(e.cluster.version).toBe(2)
  e = asentar(hacer(e, { tipo: 'revertir' }))
  expect([e.cluster.version, e.git.length]).toEqual([1, 3])
})

it('selfHeal deshace los cambios a mano; sin él, quedan hasta el próximo commit', () => {
  expect(asentar(hacer(inicial(), { tipo: 'escalar', replicas: 5 })).cluster.replicas).toBe(2)
  let e = asentar(hacer(inicial(), { tipo: 'opcion', id: 'selfHeal', activa: false }, { tipo: 'escalar', replicas: 5 }))
  expect([e.cluster.replicas, estadoSync(e)]).toEqual([5, 'OutOfSync'])
  e = asentar(hacer(e, { tipo: 'commit', cambio: 'version' }))
  expect(e.cluster.replicas).toBe(2)
})

it('un YAML roto no toca el clúster', () => {
  const e = asentar(hacer(inicial(), { tipo: 'commit', cambio: 'roto' }))
  expect(estadoSync(e)).toBe('Unknown')
  expect(e.cluster).toEqual(inicial().cluster)
  expect(estadoSync(asentar(hacer(e, { tipo: 'revertir' })))).toBe('Synced')
})

it('lo borrado de Git se borra solo con prune', () => {
  expect(asentar(hacer(inicial(), { tipo: 'commit', cambio: 'sin-service' })).cluster.servicio).toBe(false)
  const e = asentar(hacer(inicial(), { tipo: 'opcion', id: 'prune', activa: false }, { tipo: 'commit', cambio: 'sin-service' }))
  expect(e.cluster.servicio).toBe(true)
  expect(diferencias(e)).toEqual(['servicio'])
})

it('sin auto espera a que lo pidan', () => {
  const e = asentar(hacer(inicial(), { tipo: 'opcion', id: 'auto', activa: false }, { tipo: 'commit', cambio: 'version' }))
  expect(e.cluster.version).toBe(1)
  expect(hacer(e, { tipo: 'sincronizar' }).cluster.version).toBe(2)
})
