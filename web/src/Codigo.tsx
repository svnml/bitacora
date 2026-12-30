import { useMemo, useState } from 'react'
import type { Lab } from './labs'
import { colorear, ubicar } from './yaml'

export function Codigo({ lab }: { lab: Lab }) {
  const [archivo, setArchivo] = useState(lab.archivos[0]!.nombre)
  const [elegida, setElegida] = useState(0)
  const { fuente } = lab.archivos.find((a) => a.nombre === archivo)!

  const bloques = useMemo(
    () => lab.anotaciones
      .filter((a) => a.archivo === archivo)
      .map((a) => ({ ...a, rango: ubicar(fuente, a.ruta)! }))
      .sort((a, b) => a.rango.desde - b.rango.desde),
    [lab, archivo, fuente],
  )
  const actual = bloques[elegida]!

  /** El bloque más específico que contiene la línea. */
  const bloqueDe = (n: number) =>
    bloques.reduce((mejor, b, i) => {
      if (n < b.rango.desde || n > b.rango.hasta) return mejor
      const largo = (x: typeof b) => x.rango.hasta - x.rango.desde
      return mejor === -1 || largo(b) < largo(bloques[mejor]!) ? i : mejor
    }, -1)

  return (
    <section className="ancho codigo" aria-labelledby="t-codigo">
      <h2 id="t-codigo">El código, bloque por bloque</h2>
      <p>Son los archivos reales de <code>{lab.carpeta}</code>. Haz clic en cualquier línea subrayada para ver qué hace.</p>

      <div className="archivos" role="group" aria-label="Archivos">
        {lab.archivos.map((a) => (
          <button key={a.nombre} aria-pressed={a.nombre === archivo}
            onClick={() => { setArchivo(a.nombre); setElegida(0) }}>{a.nombre}</button>
        ))}
      </div>

      <div className="codigo-partes">
        <div className="lineas" tabIndex={0} role="region" aria-label={`Contenido de ${archivo}`}>
          {fuente.trimEnd().split('\n').map((linea, i) => {
            const n = i + 1
            const bloque = bloqueDe(n)
            const inicia = bloques.findIndex((b) => b.rango.desde === n)
            const texto = colorear(linea).map((t, j) => <span key={j} className={`y-${t.tipo}`}>{t.valor}</span>)
            const activa = n >= actual.rango.desde && n <= actual.rango.hasta
            return (
              <div key={n} className="linea" data-activa={activa} data-explicada={bloque !== -1}
                onClick={bloque === -1 ? undefined : () => setElegida(bloque)}>
                <span className="numero" aria-hidden="true">{n}</span>
                {inicia === -1 ? <span className="texto">{texto}</span> : (
                  <button className="texto inicia" aria-pressed={inicia === elegida}
                    onClick={(ev) => { ev.stopPropagation(); setElegida(inicia) }}>{texto}</button>
                )}
              </div>
            )
          })}
        </div>

        <aside className="explicacion">
          <div aria-live="polite">
            <p className="ruta">{actual.ruta.replace(/\.(\d+)/g, '[$1]')}</p>
            <h3>{actual.titulo}</h3>
            <p>{actual.texto}</p>
            <h4>Si no lo pones</h4>
            <p>{actual.siFalta}</p>
          </div>
          <div className="pasos">
            <button disabled={elegida === 0} onClick={() => setElegida(elegida - 1)}>Anterior</button>
            <span>{elegida + 1} de {bloques.length}</span>
            <button disabled={elegida === bloques.length - 1} onClick={() => setElegida(elegida + 1)}>Siguiente</button>
          </div>
        </aside>
      </div>
    </section>
  )
}
