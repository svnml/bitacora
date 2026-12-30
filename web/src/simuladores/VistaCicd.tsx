import { Nota } from './comun'
import { FALLAS, resultado, TOTAL, trabajos, type Accion, type Estado, type EstadoTrabajo, type Evento, type Trabajo } from './cicd'

const textos: Record<EstadoTrabajo, string> = { espera: 'En espera', corre: 'Corriendo', pasa: 'Pasa', falla: 'FALLA', omitido: 'Omitido' }
const eventos: { id: Evento; nombre: string }[] = [{ id: 'pr', nombre: 'Pull request' }, { id: 'main', nombre: 'Push a main' }]

/** Una columna por unidad de tiempo: las barras que se superponen corren a la vez. */
function Barra({ t, reloj }: { t: Trabajo; reloj: number }) {
  const fin = Math.min(t.hasta, reloj)
  const d = Array.from({ length: Math.max(0, fin - t.desde) }, (_, i) => `M${(t.desde + i) * 4} 0h3v10h-3z`).join('')
  return <svg className="grafico" viewBox={`0 0 ${TOTAL * 4} 10`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true"><path d={d} /></svg>
}

export function VistaCicd({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Rompe algo y mira qué trabajo lo detecta</h1>
      <p className="sim-intro">Compara un pull request con un push a main: solo uno publica.</p>

      <div className="sim-filas">
        <span>Evento</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Evento">
            {eventos.map((x) => <button key={x.id} aria-pressed={e.evento === x.id} onClick={() => enviar({ tipo: 'correr', evento: x.id })}>{x.nombre}</button>)}
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'correr', evento: e.evento })}>Ejecutar de nuevo</button>
        </div>
        <span>Fallas</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Fallas">
            {FALLAS.map((f) => {
              const activa = e.fallas.includes(f.id)
              return <button key={f.id} aria-pressed={activa} onClick={() => enviar({ tipo: 'falla', id: f.id, activa: !activa })}>{f.nombre}</button>
            })}
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
      </div>

      <ol className="trabajos">
        {trabajos(e).map((t) => (
          <li key={t.id} data-estado={t.estado}>
            <strong>{t.id}</strong><span>{t.hace}</span><Barra t={t} reloj={e.t} /><span>{textos[t.estado]}</span>
          </li>
        ))}
      </ol>
      <p className="respuesta" aria-live="polite">{resultado(e)}</p>
      <Nota />
    </section>
  )
}
