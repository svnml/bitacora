import { BotonPod, Nota, Registro } from './comun'
import { MAX_REPLICAS, type Accion, type Estado } from './statefulset'

export function VistaStatefulSet({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Borra un pod y busca sus datos</h1>
      <p className="sim-intro">Cada pod tiene número, nombre y volumen propios. Haz clic en uno para borrarlo.</p>

      <div className="sim-controles">
        <div className="contador" role="group" aria-label="Réplicas">
          <button onClick={() => enviar({ tipo: 'escalar', replicas: e.replicas - 1 })} disabled={e.replicas === 0} aria-label="Quitar una réplica">−</button>
          <span>replicas: <strong>{e.replicas}</strong></span>
          <button onClick={() => enviar({ tipo: 'escalar', replicas: e.replicas + 1 })} disabled={e.replicas === MAX_REPLICAS} aria-label="Agregar una réplica">+</button>
        </div>
        <button onClick={() => enviar({ tipo: 'escribir', por: 'pod' })}>Escribir en postgres-0</button>
        <button onClick={() => enviar({ tipo: 'escribir', por: 'servicio' })}>Escribir por el Service</button>
        <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
      </div>

      <div className="sim-tablero">
        <ul className="nodos">
          {e.ordinales.map((o, i) => (
            <li key={i} className="nodo">
              {o.fase
                ? <BotonPod nombre={`postgres-${i}`} fase={o.fase} borrar={() => enviar({ tipo: 'borrar', i })} />
                : <p className="vacio">{i < e.replicas ? `postgres-${i} espera su turno` : `Sin postgres-${i}`}</p>}
              {o.volumen
                ? <p className="volumen">Volumen {i}: <strong>{o.filas} {o.filas === 1 ? 'fila' : 'filas'}</strong> <button className="discreto" onClick={() => enviar({ tipo: 'borrarVolumen', i })} aria-label={`Borrar el volumen ${i}`}>Borrar</button></p>
                : <p className="taint">Sin volumen</p>}
            </li>
          ))}
        </ul>
        <Registro eventos={e.eventos} />
      </div>
      <Nota />
    </section>
  )
}
