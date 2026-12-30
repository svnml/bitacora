import { useCallback, useReducer } from 'react'
import { BotonPod, Leyenda, Registro, useReloj } from './comun'
import { admite, deseados, estable, inicial, listos, MAX_NODOS, reducir } from './daemonset'

export function VistaDaemonSet() {
  const [e, enviar] = useReducer(reducir, null, inicial)
  useReloj(estable(e), useCallback(() => enviar({ tipo: 'paso' }), []))

  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <div className="ancho">
        <h2 id="t-simulador">Pruébalo: agrega un nodo o quita la toleration</h2>
        <p className="sim-intro">Aquí no hay réplicas que ajustar: cada nodo recibe un pod. Haz clic en una bandera para borrarla.</p>

        <div className="sim-controles">
          <div className="contador" role="group" aria-label="Nodos">
            <button onClick={() => enviar({ tipo: 'quitarNodo' })} disabled={e.nodos.length <= 2} aria-label="Quitar un nodo">−</button>
            <span>nodos: <strong>{e.nodos.length}</strong></span>
            <button onClick={() => enviar({ tipo: 'agregarNodo' })} disabled={e.nodos.length === MAX_NODOS} aria-label="Agregar un nodo">+</button>
          </div>
          <button onClick={() => enviar({ tipo: 'tolerar', valor: !e.tolera })}>{e.tolera ? 'Quitar la toleration' : 'Agregar la toleration'}</button>
          <button onClick={() => enviar({ tipo: 'publicar', rota: false })}>Publicar versión nueva</button>
          <button onClick={() => enviar({ tipo: 'publicar', rota: true })}>Publicar versión rota</button>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>

        <div className="sim-tablero">
          <div>
            <p className="objeto"><strong>DaemonSet</strong> node-exporter, quiere {deseados(e)} {deseados(e) === 1 ? 'pod' : 'pods'} de la v{e.version} y hay {listos(e)} {listos(e) === 1 ? 'listo' : 'listos'}</p>
            <ul className="nodos">
              {e.nodos.map((n) => (
                <li key={n.nombre} className="nodo">
                  <p className="objeto"><strong>{n.nombre}</strong></p>
                  <p className="taint">{n.control ? 'taint: NoSchedule' : 'sin taints'}</p>
                  {n.pod
                    ? <><BotonPod key={n.pod.id} nombre={`ne-${n.pod.id}`} fase={n.pod.fase} borrar={() => enviar({ tipo: 'borrar', id: n.pod!.id })} /><p className="taint">v{n.pod.version}</p></>
                    : <p className="vacio">{admite(e, n) ? 'Sin pod todavía' : 'Sin pod: no tolera el taint'}</p>}
                </li>
              ))}
            </ul>
          </div>
          <Registro eventos={e.eventos} />
        </div>
        <Leyenda />
      </div>
    </section>
  )
}
