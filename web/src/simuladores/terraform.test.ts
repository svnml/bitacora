import { expect, it, vi } from 'vitest'
import { importables, inicial, mando, plan, reducir, resumen, type Accion, type Cambio, type Estado } from './terraform'

const hacer = (e: Estado, ...a: Accion[]) => a.reduce(reducir, e)
const editar = (id: Cambio): Accion => ({ tipo: 'cambio', id, activo: true })
const signos = (e: Estado) => plan(e).map((p) => p.signo + p.equipo)

it('parte sin cambios, y editar no toca el clúster hasta el apply', () => {
  expect(plan(inicial())).toEqual([])
  const e = hacer(inicial(), editar('memoria'))
  expect([signos(e), e.cluster.pagos!.memoria]).toEqual([['~pagos'], '512Mi'])
  expect(hacer(e, { tipo: 'apply' }).cluster.pagos).toEqual({ memoria: '1Gi', ocupado: true })
})

it('deshace los cambios a mano de lo que conoce, e ignora lo demás', () => {
  const e = hacer(inicial(), { tipo: 'mano', id: 'cambiar' }, { tipo: 'mano', id: 'borrar' }, { tipo: 'mano', id: 'crear' })
  expect(signos(e)).toEqual(['~pagos', '+catalogo'])
  const listo = hacer(e, { tipo: 'apply' })
  expect(plan(listo)).toEqual([])
  expect(listo.cluster.pagos!.memoria).toBe('512Mi')
  expect(listo.cluster.datos).toBeDefined()
})

it('lo que ya existe hay que importarlo', () => {
  let e = hacer(inicial(), { tipo: 'mano', id: 'crear' }, editar('agregar'), { tipo: 'apply' })
  expect(e.mensaje).toContain('already exists')
  expect(signos(e)).toEqual(['+datos'])
  e = hacer(e, { tipo: 'import' })
  expect(signos(e)).toEqual(['~datos'])
  expect(hacer(e, { tipo: 'apply' }).cluster.datos).toEqual({ memoria: '128Mi', ocupado: true })
})

it('renombrar sin moved borra y crea; con moved no cambia nada', () => {
  const e = hacer(inicial(), editar('renombrar'))
  expect(signos(e)).toEqual(['-pagos', '-catalogo', '+pagos', '+catalogo'])
  expect(importables(e)).toEqual([])
  expect(hacer(e, { tipo: 'apply' }).cluster.pagos!.ocupado).toBe(false)
  const con = hacer(e, editar('moved'))
  expect(plan(con)).toEqual([])
  expect(Object.keys(hacer(con, { tipo: 'apply' }).estado)).toEqual(['equipos.pagos', 'equipos.catalogo'])
})

it('el candado detiene todo, y sin estado quiere crear lo que ya existe', () => {
  const cortado = hacer(inicial(), editar('memoria'), { tipo: 'cortar' }, { tipo: 'apply' })
  expect([cortado.mensaje.includes('lock'), cortado.cluster.pagos!.memoria]).toEqual([true, '512Mi'])
  expect(hacer(cortado, { tipo: 'desbloquear' }, { tipo: 'apply' }).cluster.pagos!.memoria).toBe('1Gi')
  const perdido = hacer(inicial(), { tipo: 'perder' })
  expect(resumen(perdido)).toBe('Plan: 2 to add, 0 to change, 0 to destroy.')
  expect(hacer(perdido, { tipo: 'apply' }).cluster).toEqual(inicial().cluster)
  expect(plan(hacer(perdido, { tipo: 'import' }))).toEqual([])
})

it('la terminal muestra el plan y maneja el candado', () => {
  const enviar = vi.fn(), tf = (t: string, e = inicial()) => mando.ordenes.terraform!(t.split(' '), e, enviar)
  expect(tf('plan')).toEqual(['No changes. Your infrastructure matches the configuration.'])
  expect(tf('plan', hacer(inicial(), editar('agregar')))![0]).toBe('+ module.equipo["datos"] will be created')
  expect(tf('plan', hacer(inicial(), { tipo: 'cortar' }))![0]).toContain('state lock')
  expect(tf('state list')).toHaveLength(2)
  expect(tf('state rm')).toBeNull()
  expect(enviar).not.toHaveBeenCalled()
  tf('force-unlock'); expect(enviar).toHaveBeenLastCalledWith({ tipo: 'desbloquear' })
  expect(mando.ordenes.mano!(['toString'], inicial(), enviar)![0]).toContain('Usa: mano')
})
