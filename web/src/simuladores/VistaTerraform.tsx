import { Nota } from './comun'
import { CAMBIOS, codigo, EQUIPOS, MANUALES, plan, refrescar, resumen, type Accion, type Equipo, type Estado, type Manual } from './terraform'

function accionDe(e: Estado, equipo: Equipo): string {
  const signos = plan(e).filter((p) => p.equipo === equipo).map((p) => p.signo)
  if (signos.length === 2) return '-/+ borra y crea'
  return signos.length ? { '+': '+ crea', '~': '~ modifica', '-': '- borra' }[signos[0]!] : ''
}

export function VistaTerraform({ e, enviar }: { e: Estado; enviar: (a: Accion) => void }) {
  const escrito = codigo(e), anotado = refrescar(e)
  const enEstado = (q: Equipo) => {
    const dir = Object.keys(e.estado).find((d) => d.endsWith(`.${q}`))
    return dir ? `${dir.replace('.', '["')}"]` : 'no está'
  }
  return (
    <section className="simulador" aria-labelledby="t-simulador">
      <h1 id="t-simulador">Código, estado y clúster: haz que no coincidan</h1>

      <div className="sim-filas">
        <span>Código</span>
        <div className="opciones" role="group" aria-label="Cambios en el código">
          {CAMBIOS.map((c) => {
            const activo = e.cambios.includes(c.id)
            return <button key={c.id} aria-pressed={activo} disabled={c.id === 'moved' && !activo && !e.cambios.includes('renombrar')}
              onClick={() => enviar({ tipo: 'cambio', id: c.id, activo: !activo })}>{c.texto}</button>
          })}
        </div>
        <span>A mano</span>
        <div className="opciones acciones" role="group" aria-label="Cambios con kubectl">
          {(Object.keys(MANUALES) as Manual[]).map((id) => <button key={id} onClick={() => enviar({ tipo: 'mano', id })}>{MANUALES[id]}</button>)}
        </div>
        <span>Terraform</span>
        <div className="grupos">
          <div className="opciones acciones">
            <button onClick={() => enviar({ tipo: 'apply' })}>apply</button>
            <button onClick={() => enviar({ tipo: 'import' })}>import</button>
            <button disabled={!e.bloqueado} onClick={() => enviar({ tipo: 'desbloquear' })}>force-unlock</button>
          </div>
          <div className="opciones acciones">
            <button disabled={e.bloqueado} onClick={() => enviar({ tipo: 'cortar' })}>Cortar un apply</button>
            <button onClick={() => enviar({ tipo: 'perder' })}>Perder el estado</button>
          </div>
          <button className="discreto" onClick={() => enviar({ tipo: 'reiniciar' })}>Reiniciar</button>
        </div>
      </div>

      <div className="sim-tf"><table className="comparar">
        <thead><tr><th scope="col">Equipo</th><th scope="col">Código</th><th scope="col">Estado</th><th scope="col">Clúster</th><th scope="col">Plan</th></tr></thead>
        <tbody>
          {EQUIPOS.map((q) => {
            const real = e.cluster[q], accion = accionDe(e, q)
            return (
              <tr key={q} data-distinta={accion !== ''}>
                <th scope="row">{q}</th><td>{escrito[q] ?? 'no está'}</td><td>{enEstado(q)}</td>
                <td>{real ? `${real.memoria}, ${real.ocupado ? 'con pods' : 'vacío'}` : 'no existe'}</td>
                <td>{accion || (real && !Object.keys(anotado).some((d) => d.endsWith(`.${q}`)) ? 'no lo ve' : '')}</td>
              </tr>
            )
          })}
        </tbody>
      </table></div>
      <p className="orden"><code>{e.bloqueado ? 'Error: Error acquiring the state lock' : resumen(e)}</code></p>
      <p className="respuesta" aria-live="polite">{e.mensaje}</p>
      <Nota />
    </section>
  )
}
