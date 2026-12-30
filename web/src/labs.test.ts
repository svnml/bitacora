import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { labs } from './labs'
import { colorear, ubicar } from './yaml'

describe.each(labs)('lab $id', (lab) => {
  it.each(lab.anotaciones)('$archivo tiene $ruta', (a) => {
    const archivo = lab.archivos.find((f) => f.nombre === a.archivo)
    expect(archivo).toBeDefined()
    expect(ubicar(archivo!.fuente, a.ruta)).not.toBeNull()
    expect(a.titulo && a.texto && a.siFalta).toBeTruthy()
  })

  it('explica algo de cada archivo', () => {
    for (const f of lab.archivos) expect(lab.anotaciones.some((a) => a.archivo === f.nombre)).toBe(true)
  })
})

describe('ubicar', () => {
  const fuente = 'a:\n  b: 1\n  c:\n    - x: 1\n      y: 2\n    - x: 3\nd: 4\n'
  it('encuentra campos, bloques y elementos de listas', () => {
    expect(ubicar(fuente, 'a.b')).toEqual({ desde: 2, hasta: 2 })
    expect(ubicar(fuente, 'a.c')).toEqual({ desde: 3, hasta: 6 })
    expect(ubicar(fuente, 'a.c.0')).toEqual({ desde: 4, hasta: 5 })
    expect(ubicar(fuente, 'a.zzz')).toBeNull()
  })
})

it('colorear no pierde texto', () => {
  for (const f of labs.flatMap((l) => l.archivos))
    for (const linea of f.fuente.split('\n')) expect(colorear(linea).map((t) => t.valor).join('')).toBe(linea)
})

it('el Service, las probes y las etiquetas del Deployment calzan entre sí', () => {
  const leer = (n: string) => parse(labs[0]!.archivos.find((f) => f.nombre === n)!.fuente)
  const d = leer('deployment.yaml'), s = leer('service.yaml')
  const etiquetas = d.spec.template.metadata.labels
  expect(etiquetas).toMatchObject(s.spec.selector)
  expect(etiquetas).toMatchObject(d.spec.selector.matchLabels)
  expect(d.spec.template.spec.containers[0].ports.map((p: { name: string }) => p.name)).toContain(s.spec.ports[0].targetPort)
})
