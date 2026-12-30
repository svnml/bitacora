import { Nota } from './comun'
import { deMas, en, MAX_INTENTOS, oculto, type Accion, type Estado, type Lugar } from './colas'

const columnas: { id: Lugar; nombre: string; vacia: string }[] = [
  { id: 'cola', nombre: 'Cola', vacia: 'Nada esperando' },
  { id: 'proceso', nombre: 'En proceso', vacia: 'Consumidores libres' },
  { id: 'hecho', nombre: 'Terminados', vacia: 'Ninguno aún' },
  { id: 'dlq', nombre: 'DLQ', vacia: 'Vacía, como debe ser' },
]

export function VistaColas({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Envía un mensaje defectuoso y sigue su camino</h1>
      <p className="sim-intro">Hay 2 consumidores. Cada mensaje tiene {MAX_INTENTOS} intentos antes de quedar apartado.</p>

      <div className="sim-filas">
        <span>Enviar</span>
        <div className="grupos">
          <div className="opciones acciones" role="group" aria-label="Enviar">
            <button onClick={() => enviar({ tipo: 'enviar', clase: 'normal' })}>Pedido</button>
            <button onClick={() => enviar({ tipo: 'enviar', clase: 'repetido' })}>Repetido</button>
            <button onClick={() => enviar({ tipo: 'enviar', clase: 'defectuoso' })}>Defectuoso</button>
          </div>
          <div className="opciones acciones">
            <button onClick={() => enviar({ tipo: 'caer' })}>Botar consumidores</button>
            <button disabled={!en(e, 'dlq').length} onClick={() => enviar({ tipo: 'devolver' })}>Corregir y devolver</button>
          </div>
        </div>
        <span>Protección</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Protección">
            <button aria-pressed={e.conDlq} onClick={() => enviar({ tipo: 'dlq', valor: !e.conDlq })}>Con DLQ</button>
            <button aria-pressed={e.idempotente} onClick={() => enviar({ tipo: 'idempotencia', valor: !e.idempotente })}>Registro de pedidos</button>
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
      </div>

      <div className="tablero-cola">
        {columnas.map((c) => {
          const lista = en(e, c.id)
          return (
            <div key={c.id} data-lugar={c.id}>
              <h2>{c.nombre} {lista.length > 0 && lista.length}</h2>
              {lista.length === 0 ? <p className="nota">{c.vacia}</p> : (
                <ul>
                  {lista.slice(-6).map((m) => (
                    <li key={m.n} data-tipo={m.tipo} data-oculto={oculto(m)}>
                      Pedido {m.pedido}{m.tipo === 'defectuoso' && ' !'}
                      {m.intentos > 0 && c.id !== 'hecho' && <span> {oculto(m) ? `en ${m.faltan}s` : `x${m.intentos}`}</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>

      <p className="respuesta" aria-live="polite">{e.nota}{deMas(e) > 0 && <strong> Pedidos cobrados de más: {deMas(e)}</strong>}</p>
      <Nota />
    </section>
  )
}
