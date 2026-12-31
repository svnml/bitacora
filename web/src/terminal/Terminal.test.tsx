import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { labs } from '../labs'
import * as DS from '../simuladores/daemonset'
import * as D from '../simuladores/deployment'
import * as O from '../simuladores/observabilidad'
import * as I from '../simuladores/ingress'
import * as C from '../simuladores/cicd'
import * as Q from '../simuladores/colas'
import * as SS from '../simuladores/statefulset'
import * as SG from '../simuladores/seguridad'
import * as DG from '../simuladores/diagnostico'
import * as G from '../simuladores/gitops'
import * as H from '../simuladores/helm'
import * as TF from '../simuladores/terraform'
import * as AP from '../simuladores/api'
import * as TZ from '../simuladores/trazas'
import * as RE from '../simuladores/recuperacion'
import * as A from '../simuladores/autoescalado'
import { Terminal } from './Terminal'

const abrir = vi.fn()
beforeEach(() => {
  Element.prototype.scrollTo = vi.fn() as typeof Element.prototype.scrollTo
  const lab = labs[0]!
  // StrictMode repite las actualizaciones de estado, igual que en la app.
  render(<StrictMode><Terminal contexto={{
    lab, seccion: 'codigo', letra: 2, letraMax: 5, ponerLetra: vi.fn(), seleccion: { archivo: lab.archivos[0]!.nombre, bloque: 0 }, efecto: true, brillo: 6, abrir,
    deployment: { e: D.inicial(), enviar: vi.fn() }, daemonset: { e: DS.inicial(), enviar: vi.fn() }, observabilidad: { e: O.inicial(), enviar: vi.fn() }, ingress: { e: I.inicial(), enviar: vi.fn() }, cicd: { e: C.inicial(), enviar: vi.fn() }, colas: { e: Q.inicial(), enviar: vi.fn() }, statefulset: { e: SS.inicial(), enviar: vi.fn() }, seguridad: { e: SG.inicial(), enviar: vi.fn() }, autoescalado: { e: A.inicial(), enviar: vi.fn() }, gitops: { e: G.inicial(), enviar: vi.fn() }, diagnostico: { e: DG.inicial(0), enviar: vi.fn() }, helm: { e: H.inicial(), enviar: vi.fn() }, terraform: { e: TF.inicial(), enviar: vi.fn() }, api: { e: AP.inicial(), enviar: vi.fn() }, trazas: { e: TZ.inicial(), enviar: vi.fn() }, recuperacion: { e: RE.inicial(), enviar: vi.fn() },
    irA: vi.fn(), elegir: vi.fn(), ponerEfecto: vi.fn(), ponerBrillo: vi.fn(),
  }} /></StrictMode>)
})
afterEach(cleanup)

const campo = () => screen.getByLabelText<HTMLInputElement>('Comando')
const escribir = (t: string) => {
  fireEvent.change(campo(), { target: { value: t } })
  fireEvent.submit(campo().form!)
}
const registro = () => screen.getByRole('log').textContent

it('muestra la respuesta de cada comando', () => {
  escribir('kubectl get pods')
  expect(registro()).toContain('Running')
  escribir('ayuda')
  expect(registro()).toContain('lista los labs')
})

it('limpiar deja la terminal vacía y la flecha recupera el comando anterior', () => {
  escribir('ayuda')
  escribir('limpiar')
  expect(registro()).toBe('')
  fireEvent.keyDown(campo(), { key: 'ArrowUp' })
  fireEvent.keyDown(campo(), { key: 'ArrowUp' })
  expect(campo().value).toBe('ayuda')
})
