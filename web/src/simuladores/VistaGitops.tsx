import { Nota, Registro } from './comun'
import { actual, diferencias, estadoSync, OPCIONES, type Accion, type Contenido, type Estado } from './gitops'

const filas: { id: 'version' | 'replicas' | 'servicio'; nombre: string; ver: (c: Contenido) => string }[] = [
  { id: 'version', nombre: 'Versión', ver: (c) => `v${c.version}` },
  { id: 'replicas', nombre: 'Réplicas', ver: (c) => String(c.replicas) },
  { id: 'servicio', nombre: 'Service', ver: (c) => (c.servicio ? 'existe' : 'no está') },
]
const textos = { Synced: 'coinciden', OutOfSync: 'hay diferencias', Unknown: 'no entiende lo que hay en Git' }

export function VistaGitops({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const git = actual(e), estado = estadoSync(e), distintas = diferencias(e)
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Cambia Git, o sáltatelo, y mira quién gana</h1>

      <div className="sim-filas">
        <span>En Git</span>
        <div className="opciones acciones" role="group" aria-label="Cambios en Git">
          <button onClick={() => enviar({ tipo: 'commit', cambio: 'version' })}>Versión nueva</button>
          <button disabled={!git.valido} onClick={() => enviar({ tipo: 'commit', cambio: 'roto' })}>YAML roto</button>
          <button disabled={!git.servicio} onClick={() => enviar({ tipo: 'commit', cambio: 'sin-service' })}>Borrar service.yaml</button>
          <button disabled={e.git.length === 1} onClick={() => enviar({ tipo: 'revertir' })}>Revertir</button>
        </div>
        <span>A mano</span>
        <div className="grupos">
          <div className="opciones acciones"><button onClick={() => enviar({ tipo: 'escalar', replicas: 5 })}>Escalar a 5</button></div>
          <div className="opciones acciones"><button onClick={() => enviar({ tipo: 'sincronizar' })}>Sincronizar ahora</button></div>
        </div>
        <span>Argo CD</span>
        <div className="grupos">
          <div className="opciones" role="group" aria-label="Opciones de sincronización">
            {OPCIONES.map((o) => {
              const activa = e.opciones.includes(o)
              return <button key={o} aria-pressed={activa} onClick={() => enviar({ tipo: 'opcion', id: o, activa: !activa })}>{o}</button>
            })}
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
      </div>

      <div className="sim-tablero">
        <div>
          <table className="comparar">
            <thead><tr><td /><th scope="col">Git</th><th scope="col">Lo que vio Argo CD</th><th scope="col">Clúster</th></tr></thead>
            <tbody>
              {filas.map((f) => (
                <tr key={f.id} data-distinta={e.visto.valido && distintas.includes(f.id)}>
                  <th scope="row">{f.nombre}</th>
                  <td>{git.valido ? f.ver(git) : 'YAML roto'}</td><td>{e.visto.valido ? f.ver(e.visto) : 'YAML roto'}</td><td>{f.ver(e.cluster)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="respuesta" aria-live="polite"><strong>{estado}</strong>: {textos[estado]}</p>
        </div>
        <Registro eventos={e.eventos} />
      </div>
      <Nota />
    </section>
  )
}
