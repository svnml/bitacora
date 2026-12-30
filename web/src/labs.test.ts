import { describe, expect, it } from 'vitest'
import { parseAllDocuments } from 'yaml'
import { labs } from './labs'
import { capitulo, secciones } from './secciones'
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
    const varios = 'kind: Role\nx: 1\n---\nkind: Service\nx: 2\n'
    expect(ubicar(varios, 'Service/x')).toEqual({ desde: 5, hasta: 5 })
    expect(ubicar(varios, 'Pod/x')).toBeNull()
  })
})

it('colorear no pierde texto', () => {
  for (const f of labs.flatMap((l) => l.archivos))
    for (const linea of f.fuente.split('\n')) expect(colorear(linea).map((t) => t.valor).join('')).toBe(linea)
})

// CI/CD no despliega Services propios.
it.each(labs.filter((l) => l.id !== 'cicd'))('en $id, cada Service calza con los pods de su carga', (lab) => {
  const objetos = lab.archivos.flatMap((f) => parseAllDocuments(f.fuente).map((d) => d.toJS()))
  const cargas = objetos.filter((o) => o.spec?.template), servicios = objetos.filter((o) => o.kind === 'Service')
  expect(servicios.length).toBeGreaterThan(0)
  for (const s of servicios) {
    const carga = cargas.find((c) => c.metadata.name === s.metadata.name)
    const etiquetas = carga.spec.template.metadata.labels
    expect(etiquetas).toMatchObject(s.spec.selector)
    expect(etiquetas).toMatchObject(carga.spec.selector.matchLabels)
    expect(carga.spec.template.spec.containers[0].ports.map((p: { name: string }) => p.name)).toContain(s.spec.ports[0].targetPort)
  }
})

it.each(labs)('la guía de $id tiene todos los capítulos y no pierde ninguno', (lab) => {
  const deGuia = secciones.filter((s) => s.guia)
  for (const s of deGuia) expect(capitulo(lab, s.guia!)?.partes.length, s.nombre).toBeGreaterThan(0)
  expect(lab.guia.match(/^## /gm)).toHaveLength(deGuia.length)
  const fallas = capitulo(lab, 'Cómo romperlo')!.partes
  // El número de la dirección y de "ir romper N" es la posición: tiene que calzar con el título.
  fallas.slice(1).forEach((f, i) => expect(f.titulo).toMatch(new RegExp(`^${i + 1}\\. `)))
  expect(fallas).toHaveLength(1 + lab.guia.match(/^### /gm)!.length)
})
