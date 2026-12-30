import { expect, it } from 'vitest'
import { contar, estadoDe, HISTORIA, inicial, reducir, type Estado, type NombreAlerta, type Situacion } from './observabilidad'

const pasos = (e: Estado, n: number) => { for (let i = 0; i < n; i++) e = reducir(e, { tipo: 'paso' }); return e }
const poner = (e: Estado, nombre: string, situacion: Situacion) => reducir(e, { tipo: 'cambiar', nombre, situacion })
const estado = (e: Estado, n: NombreAlerta) => estadoDe(e, e.alertas.find((a) => a.nombre === n)!)

it('sin fallas no hay alertas', () => {
  const e = pasos(inicial(), 30)
  expect(e.alertas.map((a) => estadoDe(e, a))).toEqual(['inactiva', 'inactiva', 'inactiva'])
})

it('una alerta pasa por pendiente antes de activarse y se apaga al arreglarse', () => {
  let e = pasos(poner(inicial(), 'agent-0', 'falla'), 1)
  expect(estado(e, 'NodoSinMetricas')).toBe('pendiente')
  e = pasos(e, 4)
  expect(estado(e, 'NodoSinMetricas')).toBe('activa')
  expect(estado(e, 'FaltaUnNodo')).toBe('inactiva')
  expect(estado(pasos(poner(e, 'agent-0', 'responde'), 1), 'NodoSinMetricas')).toBe('inactiva')
})

it('un corte más breve que "for" no avisa', () => {
  let e = pasos(poner(inicial(), 'web', 'falla'), 3)
  e = pasos(poner(e, 'web', 'responde'), 5)
  expect(estado(e, 'WebCaida')).toBe('inactiva')
})

it('un nodo que desaparece no cumple up == 0, pero sí falta en la cuenta', () => {
  const e = pasos(poner(inicial(), 'agent-1', 'ausente'), 6)
  expect(contar(e)).toBe(2)
  expect(estado(e, 'NodoSinMetricas')).toBe('inactiva')
  expect(estado(e, 'FaltaUnNodo')).toBe('activa')
})

it('la comparación con el máximo se olvida cuando la falla sale de la ventana', () => {
  const e = pasos(poner(inicial(), 'agent-1', 'ausente'), HISTORIA + 1)
  expect(estado(e, 'FaltaUnNodo')).toBe('inactiva')
})
