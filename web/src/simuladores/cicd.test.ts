import { expect, it } from 'vitest'
import { parse } from 'yaml'
import { labs } from '../labs'
import { FALLAS, inicial, reducir, resultado, terminado, TOTAL, trabajos, TRABAJOS, type Estado, type Evento } from './cicd'

const correr = (evento: Evento, ...fallas: string[]) => {
  let e: Estado = { ...inicial(), evento, fallas }
  for (let i = 0; i < TOTAL; i++) e = reducir(e, { tipo: 'paso' })
  return e
}
const estados = (e: Estado) => trabajos(e).map((t) => t.estado)

it('los trabajos y sus dependencias son los del workflow real', () => {
  const ci = parse(labs.find((l) => l.id === 'cicd')!.archivos.find((a) => a.nombre === 'ci.yml')!.fuente)
  expect(Object.keys(ci.jobs)).toEqual(TRABAJOS.map((t) => t.id))
  for (const t of TRABAJOS) expect([ci.jobs[t.id].needs ?? []].flat()).toEqual(t.necesita)
})

it('un pull request prueba todo, pero no publica', () => {
  expect(estados(correr('pr'))).toEqual(['pasa', 'pasa', 'pasa', 'pasa', 'pasa', 'pasa', 'omitido'])
  expect(estados(correr('main'))).toEqual(['pasa', 'pasa', 'pasa', 'pasa', 'pasa', 'pasa', 'pasa'])
})

it('una falla omite lo que depende de ella y deja terminar lo demás', () => {
  expect(estados(correr('main', 'pruebas'))).toEqual(['falla', 'pasa', 'pasa', 'pasa', 'omitido', 'omitido', 'omitido'])
  for (const f of FALLAS) {
    const e = correr('main', f.id)
    expect(terminado(e)).toBe(true)
    expect(resultado(e)).toContain(`Falló ${f.trabajo}`)
  }
})

it('los trabajos sin dependencias corren a la vez', () => {
  expect(estados(inicial())).toEqual(['corre', 'corre', 'corre', 'corre', 'espera', 'espera', 'espera'])
  expect(Math.max(...trabajos(correr('main')).map((t) => t.hasta))).toBe(TOTAL)
})

it('cambiar algo empieza una ejecución nueva', () => {
  expect(reducir(correr('main'), { tipo: 'falla', id: 'yaml', activa: true }).t).toBe(0)
})
