import { Nota } from './comun'
import { estadoDe, MAX_ESPERA, type Accion, type Estado, type EstadoAlerta, type Muestra, type Situacion } from './observabilidad'

const situaciones: { id: Situacion; nombre: string }[] = [
  { id: 'responde', nombre: 'Responde' }, { id: 'falla', nombre: 'Falla' }, { id: 'ausente', nombre: 'Desaparece' },
]
const textos: Record<EstadoAlerta, string> = { inactiva: 'Inactiva', pendiente: 'Pendiente', activa: 'ACTIVA' }

/** Cada columna es una consulta: barra alta si respondió, punto si valió 0, vacío si no hay serie. */
function Grafico({ muestras }: { muestras: Muestra[] }) {
  const d = muestras.map((m, i) => (m === 1 ? `M${i * 4} 0h3v10h-3z` : m === 0 ? `M${i * 4} 8h3v2h-3z` : '')).join('')
  return <svg className="grafico" viewBox={`0 0 ${muestras.length * 4} 10`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true"><path d={d} /></svg>
}

export function VistaObservabilidad({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Haz fallar un nodo y mira qué alerta se activa</h1>
      <p className="sim-intro">No es lo mismo un nodo que falla que uno que desaparece. Prueba ambos y compara.</p>

      <div className="sim-controles">
        <div className="contador" role="group" aria-label="Espera antes de avisar">
          <button onClick={() => enviar({ tipo: 'espera', pasos: e.espera - 1 })} disabled={e.espera === 0} aria-label="Reducir la espera">−</button>
          <span>for: <strong>{e.espera * 15}s</strong></span>
          <button onClick={() => enviar({ tipo: 'espera', pasos: e.espera + 1 })} disabled={e.espera === MAX_ESPERA} aria-label="Aumentar la espera">+</button>
        </div>
        <button onClick={() => enviar({ tipo: 'pausa', valor: !e.pausa })}>{e.pausa ? 'Continuar' : 'Pausar'}</button>
        <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
      </div>

      <ul className="objetivos">
        {e.objetivos.map((o) => {
          const m = o.muestras.at(-1)
          return (
            <li key={o.nombre}>
              <strong>{o.nombre}</strong>
              <span>{o.job === 'web' ? 'probe_success' : 'up'}: {m === null ? 'sin datos' : m}</span>
              <Grafico muestras={o.muestras} />
              <span className="opciones" role="group" aria-label={`Situación de ${o.nombre}`}>
                {situaciones.filter((s) => o.job === 'nodos' || s.id !== 'ausente').map((s) => (
                  <button key={s.id} aria-pressed={o.situacion === s.id} onClick={() => enviar({ tipo: 'cambiar', nombre: o.nombre, situacion: s.id })}>{s.nombre}</button>
                ))}
              </span>
            </li>
          )
        })}
      </ul>

      <h2>Alertas</h2>
      <ul className="alertas" aria-live="polite">
        {e.alertas.map((a) => {
          const estado = estadoDe(e, a)
          return <li key={a.nombre} data-estado={estado}><strong>{a.nombre}</strong><span>{a.expr}</span><span className="alerta-estado">{textos[estado]}</span></li>
        })}
      </ul>
      <Nota />
    </section>
  )
}
