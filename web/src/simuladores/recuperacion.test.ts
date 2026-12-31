import { expect, it, vi } from 'vitest'
import { DESASTRE, inicial, mando, reducir, resultado, type Desastre, type Estado, type Estrategia } from './recuperacion'

const con = (estrategia: Estrategia, desastre: Desastre, extra: Partial<Estado> = {}): Estado => ({ ...inicial(), estrategia, desastre, ...extra })

it('la réplica salva del disco, no del borrado', () => {
  expect(resultado(con('replica', 'disco'))).toMatchObject({ bien: true, perdido: 0 })
  expect(resultado(con('replica', 'borrado'))).toMatchObject({ bien: false, vuelve: null })
})

it('la copia diaria pierde todo desde la última copia', () => {
  expect(resultado(con('diaria', 'disco'))).toMatchObject({ vuelve: 180, perdido: DESASTRE - 180 })
  expect(resultado(con('diaria', 'disco', { copias: 4 })).perdido).toBe(DESASTRE - 15 * 60)
})

it('con el diario se vuelve a cualquier minuto, y pasarse repite el borrado', () => {
  expect(resultado(con('continua', 'borrado', { hasta: DESASTRE - 1 }))).toMatchObject({ bien: true, perdido: 31 })
  expect(resultado(con('continua', 'borrado', { hasta: DESASTRE })).bien).toBe(false)
  expect(resultado(con('continua', 'disco')).perdido).toBe(1)
})

it('más copias acortan la demora, no la pérdida', () => {
  const una = resultado(con('continua', 'disco')), cuatro = resultado(con('continua', 'disco', { copias: 4 }))
  expect(cuatro.demora).toBeLessThan(una.demora)
  expect(cuatro.perdido).toBe(una.perdido)
})

it('la hora queda entre la copia y el aviso', () => {
  expect(reducir(inicial(), { tipo: 'hasta', minuto: 9999 }).hasta).toBe(960)
  const enviar = vi.fn(), e = con('continua', 'borrado')
  expect(mando.ordenes.hasta!(['25:00'], e, enviar)![0]).toContain('Elige entre')
  expect(mando.ordenes.hasta!(['x'], e, enviar)![0]).toContain('Usa:')
  expect(mando.ordenes.hasta!(['15:29'], inicial(), enviar)![0]).toContain('continua')
  expect(enviar).not.toHaveBeenCalled()
  expect(mando.ordenes.hasta!(['15:29'], e, enviar)![0]).toContain('Se pierde: 31 min')
})
