import { expect, it, vi } from 'vitest'
import { completos, inicial, mando, mezclar, OPCIONES, origen, reducir, ultima, type Accion, type Estado, type Opcion } from './helm'

const hacer = (e: Estado, ...a: Accion[]) => a.reduce(reducir, e)
const subir = (...opciones: Opcion[]): Accion => ({ tipo: 'actualizar', opciones })

// Cada caso se comprobó con Helm 4.3.3 en el clúster del lab.
it('un solo --set pierde los valores anteriores, y sin ninguno se conservan', () => {
  expect(hacer(inicial(), subir('replicas')).cluster).toEqual(completos({ replicas: 5 }))
  expect(hacer(inicial(), subir()).cluster).toEqual(inicial().cluster)
  expect(hacer(inicial(), subir('replicas', 'reuse')).cluster).toEqual({ ...inicial().cluster, replicas: 5 })
  expect(hacer(inicial(), subir('archivo', 'replicas')).cluster).toEqual({ ...inicial().cluster, replicas: 5 })
})

it('sin esperar, una imagen que no existe queda como deployed; con rollback vuelve sola', () => {
  const sin = hacer(inicial(), subir('archivo', 'etiqueta'))
  expect([ultima(sin).estado, sin.cluster.etiqueta]).toEqual(['deployed', '1.99.0'])
  const con = hacer(inicial(), subir('archivo', 'etiqueta', 'rollback'))
  expect(con.revisiones.map((r) => r.estado)).toEqual(['superseded', 'failed', 'deployed'])
  expect(con.cluster).toEqual(inicial().cluster)
})

it('una actualización cortada bloquea las siguientes hasta el rollback', () => {
  let e = hacer(inicial(), { tipo: 'actualizar', cortar: true }, subir('archivo'))
  expect(e.revisiones.map((r) => r.estado)).toEqual(['deployed', 'pending-upgrade'])
  e = hacer(e, { tipo: 'volver' }, subir('archivo'))
  expect(ultima(e)).toMatchObject({ n: 4, estado: 'deployed' })
})

it('rollback sin número vuelve a la anterior aunque haya fallado', () => {
  let e = hacer(inicial(), subir('archivo', 'etiqueta', 'rollback'))
  e = hacer(e, { tipo: 'volver' })
  expect([ultima(e).nota, e.cluster.etiqueta]).toEqual(['Rollback to 2', '1.99.0'])
  expect(hacer(e, { tipo: 'volver', a: 1 }).cluster).toEqual(inicial().cluster)
  expect(hacer(e, { tipo: 'volver', a: 99 }).revisiones).toEqual(e.revisiones)
  expect(hacer(inicial(), { tipo: 'volver' }).revisiones).toHaveLength(1)
})

it('dice de dónde sale cada valor', () => {
  const con = (...opciones: Opcion[]) => ({ ...inicial(), opciones })
  expect(origen(con('archivo', 'replicas'), 'replicas')).toBe('--set')
  expect(origen(con('archivo'), 'titulo')).toBe('-f')
  expect(origen(con('replicas'), 'titulo')).toBe('chart')
  expect(origen(con('replicas', 'reuse'), 'titulo')).toBe('anterior')
  expect(mezclar(con('replicas'))).toEqual({ replicas: 5 })
})

it('la terminal entiende las mismas opciones que los botones', () => {
  const enviar = vi.fn()
  const helm = (t: string, e = inicial()) => mando.ordenes.helm!(t.split(' '), e, enviar)
  for (const o of OPCIONES) { helm(`upgrade libreria chart ${o.texto}`); expect(enviar).toHaveBeenLastCalledWith(subir(o.id)) }
  helm('upgrade libreria labs/helm/chart -n libreria-produccion -f labs/helm/ambientes/produccion.yaml'); expect(enviar).toHaveBeenLastCalledWith(subir('archivo'))
  helm('rollback libreria 1'); expect(enviar).toHaveBeenLastCalledWith({ tipo: 'volver', a: 1 })
  enviar.mockClear()
  expect(helm('upgrade libreria chart --atomic')![0]).toContain('--rollback-on-failure')
  expect(helm('rollback libreria')![0]).toContain('not found')
  expect(helm('rollback libreria 7')![0]).toContain('not found')
  expect(enviar).not.toHaveBeenCalled()
})
