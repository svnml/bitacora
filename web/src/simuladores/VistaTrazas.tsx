import { Nota } from './comun'
import { CASOS, CAUSAS, cifra, mensaje, type Accion, type Estado, type Tramo } from './trazas'

/** Una barra de 60 bloques: empieza cuando empezó el tramo, y mide lo que duró. */
function Barra({ x, total }: { x: Tramo; total: number }) {
  const desde = Math.min(59, Math.floor((x.desde / total) * 60)), largo = Math.min(60 - desde, Math.max(1, Math.round((x.dura / total) * 60)))
  return <svg className="grafico" viewBox="0 0 60 10" preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true"><path d={`M${desde} 1h${largo}v8h-${largo}z`} /></svg>
}

export function VistaTrazas({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const caso = CASOS[e.caso]!, total = caso.tramos[0]!.dura
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Lee la traza y di qué le pasa</h1>
      <div className="sim-filas">
        <span>Traza</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Trazas">
            {CASOS.map((_, i) => <button key={i} aria-pressed={e.caso === i} onClick={() => enviar({ tipo: 'caso', n: i })}>{i + 1}{e.resueltas.includes(i) ? ' lista' : ''}</button>)}
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
        <span>Causa</span>
        <div className="opciones" role="group" aria-label="Causa">
          {CAUSAS.map((c) => <button key={c.id} aria-pressed={e.respuesta === c.id} onClick={() => enviar({ tipo: 'causa', id: c.id })}>{c.texto}</button>)}
        </div>
      </div>
      <ol className="cascada" aria-label="Tramos">
        {caso.tramos.map((x, i) => (
          <li key={i}>
            <button aria-pressed={e.tramo === i} onClick={() => enviar({ tipo: 'tramo', n: i })}>
              <span>{x.servicio}</span><span style={{ paddingLeft: `${x.nivel * 0.9}rem` }}>{x.nombre}</span><span>{cifra(x.dura)}</span><Barra x={x} total={total} />
            </button>
          </li>
        ))}
      </ol>
      <p className="respuesta" aria-live="polite">{mensaje(e)}</p>
      <Nota />
    </section>
  )
}
