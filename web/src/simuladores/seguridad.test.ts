import { expect, it } from 'vitest'
import { DESTINOS, inicial, recorrer, reducir, REGLAS, type Destino, type Origen, type Regla } from './seguridad'

const ir = (origen: Origen, destino: Destino, ...sin: Regla[]) => recorrer({ origen, destino, reglas: REGLAS.map((r) => r.id).filter((r) => !sin.includes(r)) })

// Los mismos resultados que dio el clúster.
it('con todas las reglas, solo pasa lo permitido', () => {
  expect(DESTINOS.map((d) => ir('panel', d.id).bien)).toEqual([true, true, false, false])
  expect(DESTINOS.map((d) => ir('intruso', d.id).bien)).toEqual([false, false, false, false])
  expect(ir('panel', 'borrar').respuesta).toContain('403')
})

it('cada regla que falta corta en su lugar', () => {
  const corte = (r: ReturnType<typeof ir>) => r.pasos.find((p) => p.resultado === 'corta')?.nombre
  expect(corte(ir('panel', 'api', 'dns'))).toBe('DNS')
  expect(corte(ir('panel', 'api', 'salida'))).toBe('Salida')
  expect(corte(ir('panel', 'api', 'entrada'))).toBe('Entrada')
  expect(corte(ir('panel', 'ver', 'binding'))).toBe('Permiso')
})

it('sin ninguna política la red queda abierta, pero no los permisos', () => {
  const red: Regla[] = ['negar', 'dns', 'entrada', 'salida']
  expect(ir('intruso', 'api', ...red).bien).toBe(true)
  expect(ir('intruso', 'ver', ...red).respuesta).toContain('401')
  expect(ir('panel', 'secretos', ...red).respuesta).toContain('403')
})

it('quitar y volver a poner una regla deja todo igual', () => {
  const e = reducir(inicial(), { tipo: 'regla', id: 'dns', activa: false })
  expect(e.reglas).not.toContain('dns')
  expect(reducir(e, { tipo: 'regla', id: 'dns', activa: true })).toEqual(inicial())
})
