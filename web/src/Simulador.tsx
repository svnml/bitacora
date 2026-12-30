import { useEffect, useReducer } from 'react'
import { Bandera, senales } from './Bandera'
import { activos, estable, inicial, listos, MAX_REPLICAS, reducir, type Fase } from './simulador'

export function Simulador() {
  const [e, enviar] = useReducer(reducir, null, inicial)
  const quieto = estable(e)

  useEffect(() => {
    if (quieto) return
    const reloj = setInterval(() => enviar({ tipo: 'paso' }), 1100)
    return () => clearInterval(reloj)
  }, [quieto])

  const conPods = new Set(e.pods.map((p) => p.version))
  const versiones = Array.from({ length: e.ultima }, (_, i) => i + 1)
    .filter((v) => conPods.has(v) || v === e.version || v === e.anterior)
  const enServicio = listos(e).length

  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <div className="ancho">
        <h2 id="t-simulador">Pruébalo: borra un pod o publica una versión rota</h2>
        <p className="sim-intro">Cada bandera es un pod. Haz clic en una para borrarla.</p>

        <div className="sim-controles">
          <div className="contador" role="group" aria-label="Réplicas">
            <button onClick={() => enviar({ tipo: 'escalar', replicas: e.replicas - 1 })} disabled={e.replicas === 1} aria-label="Quitar una réplica">−</button>
            <span>replicas: <strong>{e.replicas}</strong></span>
            <button onClick={() => enviar({ tipo: 'escalar', replicas: e.replicas + 1 })} disabled={e.replicas === MAX_REPLICAS} aria-label="Agregar una réplica">+</button>
          </div>
          <button onClick={() => enviar({ tipo: 'publicar', rota: false })}>Publicar versión nueva</button>
          <button onClick={() => enviar({ tipo: 'publicar', rota: true })}>Publicar versión rota</button>
          <button onClick={() => enviar({ tipo: 'volver' })} disabled={e.anterior === null}>Volver a la anterior</button>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>

        <div className="sim-tablero">
          <div className="mastil">
            <p className="objeto"><strong>Deployment</strong> web, quiere {e.replicas} de la v{e.version}</p>
            {versiones.map((v) => {
              const pods = e.pods.filter((p) => p.version === v)
              const cuantos = activos(e).filter((p) => p.version === v).length
              return (
                <div className="driza" key={v}>
                  <p className="objeto">
                    <strong>ReplicaSet</strong> v{v}, {cuantos} {cuantos === 1 ? 'pod' : 'pods'}
                    {v !== e.version && pods.length === 0 && ', guardado para volver atrás'}
                  </p>
                  <ul className="pods">
                    {pods.map((p) => (
                      <li key={p.id}>
                        <button className="pod" data-fase={p.fase} disabled={p.fase === 'terminando'}
                          onClick={() => enviar({ tipo: 'borrar', id: p.id })}
                          aria-label={`Borrar el pod ${p.id}, estado: ${senales[p.fase].estado}`}>
                          <Bandera fase={p.fase} />
                          <span className="pod-id">web-{p.id}</span>
                          <span>{senales[p.fase].estado}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
            <p className="objeto servicio" data-corto={enServicio < e.replicas}>
              <strong>Service</strong> envía tráfico a {enServicio} {enServicio === 1 ? 'pod listo' : 'pods listos'}
            </p>
          </div>

          <div className="registro">
            <h3>Qué hizo el controlador</h3>
            <ol aria-live="polite">{e.eventos.map((ev) => <li key={ev.n}>{ev.texto}</li>)}</ol>
          </div>
        </div>

        <ul className="leyenda">
          {(Object.keys(senales) as Fase[]).map((f) => (
            <li key={f}><Bandera fase={f} /><span><strong>{senales[f].estado}</strong><br />Bandera {senales[f].letra}: «{senales[f].significado}»</span></li>
          ))}
        </ul>
        <p className="nota">Es una simulación simplificada en tu navegador; no toca el clúster. Las banderas son las del código marítimo: Kubernetes significa «timonel» en griego.</p>
      </div>
    </section>
  )
}
