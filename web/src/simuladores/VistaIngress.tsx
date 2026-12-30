import { Nota } from './comun'
import { FALLAS, HOSTS, recorrer, type Accion, type Estado, type Resultado } from './ingress'

const textos: Record<Resultado, string> = { pasa: 'Pasa', aviso: 'Advierte', corta: 'SE DETIENE', 'sin-llegar': '-' }

export function VistaIngress({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const r = recorrer(e)
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Sigue una petición hasta el pod</h1>
      <p className="sim-intro">Elige la dirección, provoca fallas y mira dónde se detiene y qué responde.</p>

      <div className="sim-filas">
        <span id="t-direccion">Dirección</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Protocolo">
            {(['http', 'https'] as const).map((x) => (
              <button key={x} aria-pressed={e.esquema === x} onClick={() => enviar({ tipo: 'pedir', esquema: x, host: e.host })}>{x}://</button>
            ))}
          </div>
          <div className="opciones" role="group" aria-label="Nombre">
            {HOSTS.map((x) => (
              <button key={x} aria-pressed={e.host === x} onClick={() => enviar({ tipo: 'pedir', esquema: e.esquema, host: x })}>{x}</button>
            ))}
          </div>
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

      <ol className="recorrido">
        {r.pasos.map((p) => (
          <li key={p.nombre} data-resultado={p.resultado}><strong>{p.nombre}</strong><span>{p.texto}</span><span>{textos[p.resultado]}</span></li>
        ))}
      </ol>

      <p className="respuesta" aria-live="polite">Respuesta: <strong>{r.codigo} {r.respuesta}</strong>{!r.confiable && ', después de aceptar la advertencia del navegador'}</p>
      <Nota />
    </section>
  )
}
