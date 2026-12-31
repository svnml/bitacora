import { describe, expect, it } from 'vitest'
import { parseAllDocuments } from 'yaml'
import { colorearGo, ubicarGo } from './go'
import { colorearHcl, ubicarHcl } from './hcl'
import { labs, ubicarEn } from './labs'
import { capitulo, secciones } from './secciones'
import { colorearGuion, ubicarGuion } from './guion'
import { colorearSql, ubicarSql } from './sql'
import { colorear, ubicar, ubicarPlantilla } from './yaml'

describe.each(labs)('lab $id', (lab) => {
  it.each(lab.anotaciones)('$archivo tiene $ruta', (a) => {
    const archivo = lab.archivos.find((f) => f.nombre === a.archivo)
    expect(archivo).toBeDefined()
    expect(ubicarEn(a.archivo, archivo!.fuente, a.ruta)).not.toBeNull()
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

it('ubicarGo encuentra funciones, métodos, tipos y lo que mencionan', () => {
  const go = '// A no es esto\nfunc A() {\n\tif x {\n\t\tB()\n\t}\n}\n\nfunc (p P) B() int { return 1 }\ntype C interface {\n\tD()\n}\n'
  expect(ubicarGo(go, 'A')).toEqual({ desde: 2, hasta: 6 })
  expect(ubicarGo(go, 'A/x')).toEqual({ desde: 3, hasta: 5 })
  expect(ubicarGo(go, 'A/B')).toEqual({ desde: 4, hasta: 4 })
  expect(ubicarGo(go, 'B')).toEqual({ desde: 8, hasta: 8 })
  expect(ubicarGo(go, 'C')).toEqual({ desde: 9, hasta: 11 })
  expect(ubicarGo(go, 'A/D')).toBeNull()
  expect(ubicarGo(go, 'Z')).toBeNull()
})

it('ubicarPlantilla encuentra campos y bloques sin perder las líneas', () => {
  const t = '{{- if .Values.a }}\nx: {{ .Values.b }}\nlabels:\n  {{- include "e" . | nindent 2 }}\n  y: 1\n{{- with .Values.r }}\nr:\n  {{- toYaml . | nindent 2 }}\n{{- end }}\nz: "http://{{ .Release.Name }}"\n{{- end }}\n{{- define "e" -}}\na: 1\n{{- end }}\n'
  expect(ubicarPlantilla(t, 'x')).toEqual({ desde: 2, hasta: 2 })
  expect(ubicarPlantilla(t, 'labels')).toEqual({ desde: 3, hasta: 5 })
  expect(ubicarPlantilla(t, 'r')).toEqual({ desde: 7, hasta: 8 })
  expect(ubicarPlantilla(t, 'z')).toEqual({ desde: 10, hasta: 10 })
  expect(ubicarPlantilla(t, 'if .Values.a')).toEqual({ desde: 1, hasta: 11 })
  expect(ubicarPlantilla(t, 'with .Values.r')).toEqual({ desde: 6, hasta: 9 })
  expect(ubicarPlantilla(t, 'define e')).toEqual({ desde: 12, hasta: 14 })
  expect(ubicarPlantilla(t, 'if .Values.z')).toBeNull()
  expect(ubicarPlantilla(t, 'nada')).toBeNull()
})

it('ubicarHcl encuentra bloques y campos, sin confundir los que están más adentro', () => {
  const tf = 'resource "a" "b" {\n  spec {\n    name = "x"\n  }\n  name = "y"\n  lista = [\n    1,\n  ]\n}\n\nvariable "name" {}\n'
  expect(ubicarHcl(tf, 'resource a b')).toEqual({ desde: 1, hasta: 9 })
  expect(ubicarHcl(tf, 'resource a b.name')).toEqual({ desde: 5, hasta: 5 })
  expect(ubicarHcl(tf, 'resource a b.spec.name')).toEqual({ desde: 3, hasta: 3 })
  expect(ubicarHcl(tf, 'resource a b.lista')).toEqual({ desde: 6, hasta: 8 })
  expect(ubicarHcl(tf, 'resource a b.nada')).toBeNull()
  expect(ubicarHcl(tf, 'spec')).toBeNull()
})

it('ubicarSql encuentra tablas y columnas', () => {
  const sql = '-- CREATE TABLE a\nCREATE TABLE a (\n  id int,\n  b text\n);\n\nCREATE INDEX x ON a (b);\n'
  expect(ubicarSql(sql, 'CREATE TABLE a')).toEqual({ desde: 2, hasta: 5 })
  expect(ubicarSql(sql, 'CREATE TABLE a.b')).toEqual({ desde: 4, hasta: 4 })
  expect(ubicarSql(sql, 'CREATE INDEX x')).toEqual({ desde: 7, hasta: 7 })
  expect(ubicarSql(sql, 'CREATE TABLE a.c')).toBeNull()
  expect(ubicarSql(sql, 'CREATE TABLE z')).toBeNull()
})

it('ubicarGuion encuentra líneas, bloques y textos', () => {
  const sh = 'set -eu\nif [ a ]; then\n  if b; then\n    c\n  fi\nfi\ncat <<FIN\nx\nFIN\nd \\\n  e\nif f; then g; fi\nh\n'
  expect(ubicarGuion(sh, 'if [ a')).toEqual({ desde: 2, hasta: 6 })
  expect(ubicarGuion(sh, 'if b')).toEqual({ desde: 3, hasta: 5 })
  expect(ubicarGuion(sh, 'cat')).toEqual({ desde: 7, hasta: 9 })
  expect(ubicarGuion(sh, 'd ')).toEqual({ desde: 10, hasta: 11 })
  expect(ubicarGuion(sh, 'if f')).toEqual({ desde: 12, hasta: 12 })
  expect(ubicarGuion(sh, 'nada')).toBeNull()
})

it('colorear no pierde texto', () => {
  for (const f of labs.flatMap((l) => l.archivos))
    for (const linea of f.fuente.split('\n'))
      for (const pintar of [colorear, colorearGo, colorearHcl, colorearSql, colorearGuion]) expect(pintar(linea).map((t) => t.valor).join('')).toBe(linea)
})

// CI/CD no despliega Services propios. Los de Helm son plantillas: los revisa "make revisar-chart", ya rellenados. Terraform no crea ninguno.
it.each(labs.filter((l) => !['cicd', 'helm', 'terraform'].includes(l.id)))('en $id, cada Service calza con los pods de su carga', (lab) => {
  const objetos = lab.archivos.filter((f) => /ya?ml$/.test(f.nombre)).flatMap((f) => parseAllDocuments(f.fuente).map((d) => d.toJS()))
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
