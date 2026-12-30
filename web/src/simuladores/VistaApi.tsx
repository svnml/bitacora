import { Nota } from './comun'
import { CUPO, deMas, PERSONAS, REGLAS, siguiente, vendidos, type Accion, type Estado, type Fase } from './api'

const codigos = { 200: '200 OK, la misma reserva', 201: '201 Created', 409: '409 Conflict' }
const situacion: Record<Fase, string> = { inicio: 'por empezar', leyo: 'ya leyó', espera: 'esperando la fila', desconto: 'tiene la fila', listo: 'terminó' }

export function VistaApi({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const sobra = deMas(e)
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Avanza a dos clientes y trata de vender de más</h1>

      <div className="sim-filas">
        <span>La API usa</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Protecciones de la API">
            {REGLAS.map((r) => {
              const activa = e.reglas.includes(r.id)
              return <button key={r.id} aria-pressed={activa} onClick={() => enviar({ tipo: 'regla', id: r.id, activa: !activa })}>{r.texto}</button>
            })}
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
        {PERSONAS.map((q) => (
          <div key={q} className="sim-persona">
            <span>{q}</span>
            <div className="opciones acciones" role="group" aria-label={`Peticiones de ${q}`}>
              <button disabled={['espera', 'listo'].includes(e.clientes[q].fase)} onClick={() => enviar({ tipo: 'avanzar', quien: q })}>Avanzar</button>
              <button disabled={!e.clientes[q].codigo} onClick={() => enviar({ tipo: 'reintentar', quien: q })}>Reintentar</button>
            </div>
          </div>
        ))}
      </div>

      <div className="sim-tf"><table className="comparar">
        <thead><tr><th scope="col">Cliente</th><th scope="col">Va en</th><th scope="col">Su próxima instrucción</th><th scope="col">Respuesta</th></tr></thead>
        <tbody>
          {PERSONAS.map((q) => {
            const c = e.clientes[q]
            return <tr key={q}><th scope="row">{q}</th><td>{situacion[c.fase]}</td><td>{siguiente(e, q) || '-'}</td><td>{c.codigo ? codigos[c.codigo] : '-'}</td></tr>
          })}
        </tbody>
      </table>
      <table className="comparar">
        <thead><tr><th scope="col">Cupo</th><th scope="col">Libres, según la base</th><th scope="col">Vendidos</th><th scope="col">Resultado</th></tr></thead>
        <tbody><tr data-distinta={sobra > 0}><td>{CUPO}</td><td>{e.libres}</td><td>{vendidos(e)}</td><td>{sobra ? `${sobra} vendido de más` : 'correcto'}</td></tr></tbody>
      </table></div>
      <p className="respuesta" aria-live="polite">{e.mensaje}</p>
      <Nota />
    </section>
  )
}
