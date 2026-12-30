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

it.each(labs)('en $id, el Service y las etiquetas calzan con los pods', (lab) => {
  const objetos = lab.archivos.map((f) => parse(f.fuente))
  const carga = objetos.find((o) => o.spec?.template), servicio = objetos.find((o) => o.kind === 'Service')
  const etiquetas = carga.spec.template.metadata.labels
  expect(etiquetas).toMatchObject(servicio.spec.selector)
  expect(etiquetas).toMatchObject(carga.spec.selector.matchLabels)
  expect(carga.spec.template.spec.containers[0].ports.map((p: { name: string }) => p.name)).toContain(servicio.spec.ports[0].targetPort)
})
