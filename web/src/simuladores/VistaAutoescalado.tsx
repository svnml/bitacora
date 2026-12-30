import { Nota } from './comun'
import { LIMIT, MAX, MAX_CARGA, OBJETIVOS, REQUEST, type Accion, type Estado } from './autoescalado'

/** Barras que terminan en el presente. Una columna vacía es un dato desconocido. */
function Barras({ valores, max, marca }: { valores: (number | null)[]; max: number; marca?: number }) {
  const y = (v: number) => 20 - (Math.min(v, max) / max) * 20
  return (
    <svg className="grafico" viewBox={`0 0 ${valores.length * 4} 20`} preserveAspectRatio="none" shapeRendering="crispEdges" aria-hidden="true">
      <path d={valores.map((v, i) => (v === null ? '' : `M${i * 4} 20V${y(Math.max(v, max * 0.03))}h3V20z`)).join('')} />
      {marca !== undefined && <path className="marca" d={`M0 ${y(marca)}h${valores.length * 4}`} />}
    </svg>
  )
}

export function VistaAutoescalado({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Sube la carga y cuenta los pods</h1>
      <p className="sim-intro">El HPA revisa el uso cada 15 segundos. Aquí, cada segundo es una revisión.</p>

      <div className="sim-filas">
        <span>Clientes</span>
        <div className="opciones" role="group" aria-label="Clientes a la vez">
          {Array.from({ length: MAX_CARGA + 1 }, (_, n) => <button key={n} aria-pressed={e.carga === n} onClick={() => enviar({ tipo: 'carga', n })}>{n}</button>)}
        </div>
        <span>Objetivo</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Uso de CPU objetivo">
            {OBJETIVOS.map((n) => <button key={n} aria-pressed={e.objetivo === n} onClick={() => enviar({ tipo: 'objetivo', n })}>{n} %</button>)}
          </div>
          <div className="opciones"><button aria-pressed={e.conRequests} onClick={() => enviar({ tipo: 'requests', valor: !e.conRequests })}>Con requests</button></div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
      </div>

      <dl className="medidas">
        <dt>CPU por pod</dt>
        <dd><Barras valores={e.historia.map((m) => m.uso)} max={(LIMIT / REQUEST) * 100} marca={e.objetivo} /></dd>
        <dd><strong>{e.uso === null ? 'Desconocido' : `${e.uso} %`}</strong></dd>
        <dt>Pods listos</dt>
        <dd><Barras valores={e.historia.map((m) => m.pods)} max={MAX} /></dd>
        <dd><strong>{e.listos}</strong>{e.iniciando > 0 && `, ${e.iniciando} más en camino`}</dd>
      </dl>
      <p className="respuesta" aria-live="polite">{e.nota}</p>
      <Nota />
    </section>
  )
}
