import { Nota } from './comun'
import { DESTINOS, ORIGENES, recorrer, REGLAS, type Accion, type Estado, type Resultado } from './seguridad'

const textos: Record<Resultado, string> = { pasa: 'Pasa', corta: 'SE DETIENE', 'sin-llegar': '-' }

export function VistaSeguridad({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const r = recorrer(e)
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Decide quién puede hacer qué</h1>
      <p className="sim-intro">Elige un pod y lo que intenta. Luego borra una regla y mira qué deja de funcionar.</p>

      <div className="sim-filas">
        <span>Pod</span>
        <div className="opciones" role="group" aria-label="Pod">
          {ORIGENES.map((o) => <button key={o} aria-pressed={e.origen === o} onClick={() => enviar({ tipo: 'probar', origen: o, destino: e.destino })}>{o}</button>)}
        </div>
        <span>Intenta</span>
        <div className="opciones" role="group" aria-label="Intenta">
          {DESTINOS.map((d) => <button key={d.id} aria-pressed={e.destino === d.id} onClick={() => enviar({ tipo: 'probar', origen: e.origen, destino: d.id })}>{d.nombre}</button>)}
        </div>
        <span>Reglas</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Reglas aplicadas">
            {REGLAS.map((x) => {
              const activa = e.reglas.includes(x.id)
              return <button key={x.id} aria-pressed={activa} onClick={() => enviar({ tipo: 'regla', id: x.id, activa: !activa })}>{x.nombre}</button>
            })}
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
      </div>

      <ol className="recorrido">
        {r.pasos.map((p) => <li key={p.nombre} data-resultado={p.resultado}><strong>{p.nombre}</strong><span>{p.texto}</span><span>{textos[p.resultado]}</span></li>)}
      </ol>
      <p className="respuesta" aria-live="polite">Respuesta: <strong>{r.respuesta}</strong></p>
      <Nota />
    </section>
  )
}
