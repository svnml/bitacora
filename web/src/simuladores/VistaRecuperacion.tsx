import { Nota } from './comun'
import { AVISO, COPIA, DESASTRE, DESASTRES, duracion, ESTRATEGIAS, fin, hora, resultado, sePuedeElegirHora, type Accion, type Estado } from './recuperacion'

/** El día en 96 bloques de 15 minutos: llenos los que se recuperan, a media altura los que se pierden. */
function Dia({ e }: { e: Estado }) {
  const { vuelve, bien } = resultado(e)
  const hasta = bien && vuelve !== null ? vuelve : 0, bloques = Array.from({ length: Math.ceil(fin(e) / 15) }, (_, i) => i)
  const d = bloques.map((i) => (i * 15 < hasta ? `M${i} 0h.8v10h-.8z` : `M${i} 7h.8v3h-.8z`)).join('')
  return <svg className="grafico" viewBox="0 0 96 10" preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true"><path d={d} /></svg>
}

export function VistaRecuperacion({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const r = resultado(e), elige = sePuedeElegirHora(e)
  const mover = (n: number) => enviar({ tipo: 'hasta', minuto: e.hasta + n })
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Son las {hora(fin(e))} y hay que recuperar la base</h1>
      <div className="sim-filas">
        <span>Tenías</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Estrategia">
            {ESTRATEGIAS.map((x) => <button key={x.id} aria-pressed={e.estrategia === x.id} onClick={() => enviar({ tipo: 'estrategia', id: x.id })}>{x.texto}</button>)}
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
        <span>A las {hora(DESASTRE)}</span>
        <div className="opciones" role="group" aria-label="Desastre">
          {DESASTRES.map((x) => <button key={x.id} aria-pressed={e.desastre === x.id} onClick={() => enviar({ tipo: 'desastre', id: x.id })}>{x.texto}</button>)}
        </div>
        <span>Copias al día</span>
        <div className="opciones" role="group" aria-label="Copias al día">
          {([1, 4] as const).map((n) => <button key={n} disabled={e.estrategia === 'replica'} aria-pressed={e.copias === n} onClick={() => enviar({ tipo: 'copias', n })}>{n}</button>)}
        </div>
        <span>Volver a las</span>
        <div className="opciones acciones" role="group" aria-label="Hora a la que volver">
          <button disabled={!elige || e.hasta <= COPIA} onClick={() => mover(-60)}>-1 h</button>
          <button disabled={!elige || e.hasta <= COPIA} onClick={() => mover(-1)}>-1 min</button>
          <output className="sim-hora">{r.vuelve === null ? '--:--' : hora(r.vuelve)}</output>
          <button disabled={!elige || e.hasta >= AVISO} onClick={() => mover(1)}>+1 min</button>
          <button disabled={!elige || e.hasta >= AVISO} onClick={() => mover(60)}>+1 h</button>
        </div>
      </div>
      <Dia e={e} />
      <div className="sim-escala" aria-hidden="true"><span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span></div>
      <div className="sim-tf"><table className="comparar">
        <thead><tr><th scope="col">Trabajo perdido (RPO)</th><th scope="col">Tiempo en volver (RTO)</th><th scope="col">Resultado</th></tr></thead>
        <tbody><tr data-distinta={!r.bien}><td>{duracion(r.perdido)}</td><td>{r.vuelve === null ? '-' : `${r.demora} min, estimado`}</td><td>{r.bien ? 'recuperada' : 'no se recuperó'}</td></tr></tbody>
      </table></div>
      <p className="respuesta" aria-live="polite">{r.texto}</p>
      <Nota />
    </section>
  )
}
