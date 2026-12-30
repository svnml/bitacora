import { Nota } from './comun'
import { BASE, CLAVES, completos, mezclar, OPCIONES, orden, origen, sana, ultima, type Accion, type Estado } from './helm'

const nombres = { replicas: 'replicas', titulo: 'titulo', etiqueta: 'imagen.etiqueta' }

export function VistaHelm({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const proximos = completos(mezclar(e)), pendiente = ultima(e).estado === 'pending-upgrade'
  const grupo = (nombre: string, ids: string[]) => (
    <div className="opciones" role="group" aria-label={nombre}>
      {OPCIONES.filter((o) => ids.includes(o.id)).map((o) => {
        const activa = e.opciones.includes(o.id)
        return <button key={o.id} aria-pressed={activa} onClick={() => enviar({ tipo: 'opcion', id: o.id, activa: !activa })}>{o.texto}</button>
      })}
    </div>
  )
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Mezcla valores y rompe una release</h1>

      <div className="sim-filas">
        <span>Valores</span>
        <div className="grupos">{grupo('Valores', ['archivo', 'replicas', 'etiqueta'])}{grupo('Otras opciones', ['reuse', 'rollback'])}</div>
        <span>Acción</span>
        <div className="grupos">
          <div className="opciones acciones">
            <button onClick={() => enviar({ tipo: 'actualizar' })}>Actualizar</button>
            <button disabled={pendiente} onClick={() => enviar({ tipo: 'actualizar', cortar: true })}>Actualizar y cortar</button>
            <button disabled={e.revisiones.length < 2} onClick={() => enviar({ tipo: 'volver' })}>Rollback sin número</button>
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
      </div>
      <p className="orden"><code>{orden(e)}</code></p>

      <div className="sim-tablero sim-helm">
        <div>
          <table className="comparar">
            <thead><tr><td /><th scope="col">Chart</th><th scope="col">Clúster</th><th scope="col">Próxima</th><th scope="col">Origen</th></tr></thead>
            <tbody>
              {CLAVES.map((c) => (
                <tr key={c} data-distinta={e.cluster[c] !== proximos[c]}>
                  <th scope="row">{nombres[c]}</th><td>{BASE[c]}</td><td>{e.cluster[c]}</td><td>{proximos[c]}</td><td>{origen(e, c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>{sana(e.cluster)
            ? <><strong>{e.cluster.replicas} de {e.cluster.replicas}</strong> pods listos</>
            : <><strong>ImagePullBackOff</strong>: siguen respondiendo los pods anteriores</>}</p>
        </div>
        <div>
          <table className="comparar">
            <thead><tr><th scope="col">Rev.</th><th scope="col">Estado</th><th scope="col">Descripción</th><td /></tr></thead>
            <tbody>
              {e.revisiones.slice(-5).reverse().map((r) => (
                <tr key={r.n}>
                  <th scope="row">{r.n}</th><td>{r.estado}</td><td>{r.nota}</td>
                  <td>{r !== ultima(e) && <button className="enlace" onClick={() => enviar({ tipo: 'volver', a: r.n })} aria-label={`Volver a la revisión ${r.n}`}>volver</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <p className="respuesta" aria-live="polite">{e.mensaje}</p>
      <Nota />
    </section>
  )
}
