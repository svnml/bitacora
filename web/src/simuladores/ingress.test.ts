import { expect, it } from 'vitest'
import { inicial, recorrer, reducir, type Falla } from './ingress'

const con = (...f: Falla[]) => f.reduce((e, id) => reducir(e, { tipo: 'falla', id, activa: true }), inicial())
const resumen = (e = inicial()) => { const r = recorrer(e); return [r.codigo, r.confiable, r.pasos.find((p) => p.resultado === 'corta')?.nombre] }

it('sin fallas llega al pod', () => expect(resumen()).toEqual([200, true, undefined]))

it('cada falla da la respuesta observada en el clúster', () => {
  expect(resumen(con('clase'))).toEqual([404, false, 'Ingress'])
  expect(resumen(con('puerto'))).toEqual([404, true, 'Ingress'])
  expect(resumen(con('pods'))).toEqual([503, true, 'Service'])
  expect(resumen(con('certificado'))).toEqual([200, false, undefined])
})

it('http redirige antes de mirar el nombre o las reglas', () => {
  const e = reducir(con('clase', 'pods'), { tipo: 'pedir', esquema: 'http', host: 'otra.localhost' })
  expect(resumen(e)).toEqual([301, true, 'Traefik'])
})

it('un nombre desconocido da 404 con el certificado de Traefik', () => {
  expect(resumen(reducir(inicial(), { tipo: 'pedir', esquema: 'https', host: 'otra.localhost' }))).toEqual([404, false, 'Ingress'])
})

it('con varias fallas gana la primera del camino, y siempre hay cinco pasos', () => {
  const e = con('pods', 'puerto')
  expect(resumen(e)[0]).toBe(404)
  expect(resumen(reducir(e, { tipo: 'falla', id: 'puerto', activa: false }))[0]).toBe(503)
  expect(recorrer(e).pasos).toHaveLength(5)
})
