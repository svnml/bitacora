import { casoDe, CONSULTAS, GRUPOS, salidaDe, TOTAL, type Accion, type Estado } from './diagnostico'

export function VistaDiagnostico({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const caso = casoDe(e.id), salida = salidaDe(e)
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Encuentra la causa</h1>
      <p className="sim-intro">web llama a menu, y menu a almacen. Te avisan: <strong>{caso.sintoma}</strong></p>

      <div className="grupos consultas">
        {GRUPOS.map((g) => (
          <div key={g.nombre} className="consulta">
            <span>{g.nombre}</span>
            <div className="opciones" role="group" aria-label={g.nombre}>
              {g.consultas.map((c) => <button key={c.id} aria-pressed={e.actual === c.id} onClick={() => enviar({ tipo: 'ver', consulta: c.id })}>{c.nombre}</button>)}
            </div>
          </div>
        ))}
      </div>

      <div className="caso">
        <pre className="salida" key={`${e.id}${e.actual}`} tabIndex={0} aria-label="Salida" aria-live="polite">{salida ?? 'Elige qué mirar, o escribe el comando abajo, por ejemplo:\nkubectl get pods\n\nSon salidas reales, grabadas en el clúster y recortadas.'}</pre>
        <div className="veredicto">
          <div className="veredicto-titulo">
            <h2>{e.resuelto ? 'Correcto' : '¿Cuál es la causa?'}</h2>
            <div className="opciones acciones">
              <button disabled={e.resuelto || e.pistas === caso.pistas.length} onClick={() => enviar({ tipo: 'pista' })}>Pista</button>
              <button onClick={() => enviar({ tipo: 'nuevo', azar: Math.random() })}>Otro caso</button>
            </div>
          </div>
          {e.resuelto ? (
            <div aria-live="polite">
              <p><strong>{caso.causa}.</strong> {caso.explicacion}</p>
              <p>Miraste {e.vistas.length} de {CONSULTAS.length} cosas y usaste {e.pistas} {e.pistas === 1 ? 'pista' : 'pistas'}. Resueltos: {e.resueltos.length} de {TOTAL}.</p>
            </div>
          ) : (
            <>
              <ol className="causas">
                {e.opciones.map((id) => <li key={id}><button disabled={e.fallidas.includes(id)} onClick={() => enviar({ tipo: 'responder', id })}>{casoDe(id).causa}</button></li>)}
              </ol>
              {e.pistas > 0 && <p className="pista" aria-live="polite">Pista {e.pistas}: {caso.pistas[e.pistas - 1]}</p>}
            </>
          )}
        </div>
      </div>
    </section>
  )
}
