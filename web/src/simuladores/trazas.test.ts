import { expect, it, vi } from 'vitest'
import { CASOS, CAUSAS, inicial, mando, mensaje, propio, reducir, type Accion, type Estado } from './trazas'

const hacer = (e: Estado, ...a: Accion[]) => a.reduce(reducir, e)

it('hay una traza por causa, y cada tramo cabe en la completa', () => {
  expect(CASOS.map((c) => c.causa).toSorted()).toEqual(CAUSAS.map((c) => c.id).toSorted())
  for (const { tramos, clave } of CASOS) {
    expect(tramos.filter((x) => x.nivel === 0)).toHaveLength(1)
    expect(tramos.some((x) => x.nombre === clave)).toBe(true)
    for (const x of tramos) expect(x.desde + x.dura).toBeLessThanOrEqual(tramos[0]!.dura + 1.5)
  }
})

it('en los casos lentos, el tramo clave es el de más tiempo propio', () => {
  for (const c of CASOS.filter((x) => ['consulta', 'conexiones'].includes(x.causa))) {
    const propios = c.tramos.map((_, i) => propio(c, i))
    expect(c.tramos[propios.indexOf(Math.max(...propios))]!.nombre).toBe(c.clave)
  }
})

it('acertar cuenta una vez, y fallar no revela la causa', () => {
  const mal = hacer(inicial(), { tipo: 'causa', id: 'consulta' })
  expect(mensaje(mal)).toContain('No es eso')
  expect(mensaje(mal)).not.toContain(CASOS[0]!.explica)
  const bien = hacer(mal, { tipo: 'causa', id: 'conexiones' }, { tipo: 'causa', id: 'conexiones' })
  expect(bien.resueltas).toEqual([0])
  expect(mensaje(bien)).toContain('Correcto')
  expect(hacer(bien, { tipo: 'caso', n: 1 })).toMatchObject({ caso: 1, respuesta: null, resueltas: [0] })
  expect(hacer(bien, { tipo: 'caso', n: 9 }, { tipo: 'tramo', n: 99 })).toEqual(bien)
})

it('la terminal valida los números', () => {
  const enviar = vi.fn()
  expect(mando.ordenes.traza!(['0'], inicial(), enviar)![0]).toContain('Usa:')
  expect(mando.ordenes.tramo!(['x'], inicial(), enviar)![0]).toContain('Usa:')
  expect(enviar).not.toHaveBeenCalled()
  expect(mando.ordenes.tramo!(['4'], inicial(), enviar)![0]).toContain('pool.acquire: dura 871 ms')
  expect(enviar).toHaveBeenCalledWith({ tipo: 'tramo', n: 3 })
})
