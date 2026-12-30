import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { bloquesDe, type Lab } from './labs'
import { colorearGo } from './go'
import { colorear } from './yaml'

export type Seleccion = { archivo: string; bloque: number }

type Props = { lab: Lab; seleccion: Seleccion; elegir: (s: Seleccion) => void; pie?: ReactNode }

export function Codigo({ lab, seleccion, elegir, pie }: Props) {
  const { archivo, bloque: elegida } = seleccion
  const setElegida = (bloque: number) => elegir({ archivo, bloque })
  const { fuente } = lab.archivos.find((a) => a.nombre === archivo)!

  const bloques = useMemo(() => bloquesDe(lab, archivo), [lab, archivo])
  const actual = bloques[elegida]!

  // Al elegir desde la terminal o los botones, la línea puede estar fuera de la vista.
  const lineas = useRef<HTMLDivElement>(null)
  const explicacion = useRef<HTMLElement>(null)
  useEffect(() => {
    lineas.current?.querySelector('.linea[data-activa="true"]')?.scrollIntoView({ block: 'nearest', inline: 'start' })
    if (explicacion.current) explicacion.current.scrollTop = 0
  }, [archivo, elegida])

  /** El bloque más específico que contiene la línea. */
  const bloqueDe = (n: number) =>
    bloques.reduce((mejor, b, i) => {
      if (n < b.rango.desde || n > b.rango.hasta) return mejor
      const largo = (x: typeof b) => x.rango.hasta - x.rango.desde
      return mejor === -1 || largo(b) < largo(bloques[mejor]!) ? i : mejor
    }, -1)

  return (
    <section className="codigo" aria-labelledby="t-codigo">
      <h1 id="t-codigo">Código</h1>
      <div className="archivos" role="group" aria-label={`Archivos de ${lab.carpeta}`}>
        {lab.archivos.map((a) => (
          <button key={a.nombre} aria-pressed={a.nombre === archivo}
            onClick={() => elegir({ archivo: a.nombre, bloque: 0 })}>{a.nombre}</button>
        ))}
      </div>

      <div className="codigo-partes">
        <div className="lineas" ref={lineas} tabIndex={0} role="region" aria-label={`Contenido de ${archivo}`}>
          {fuente.trimEnd().replaceAll('\t', '  ').split('\n').map((linea, i) => {
            const n = i + 1
            const bloque = bloqueDe(n)
            const inicia = bloques.findIndex((b) => b.rango.desde === n)
            const texto = (archivo.endsWith('.go') ? colorearGo : colorear)(linea).map((t, j) => <span key={j} className={`y-${t.tipo}`}>{t.valor}</span>)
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

        <aside className="explicacion" ref={explicacion}>
          <div aria-live="polite">
            <p className="ruta">{actual.ruta.replace(/\.(\d+)/g, '[$1]')}</p>
            <h2>{actual.titulo}</h2>
            <p>{actual.texto}</p>
            <h3>Si no lo pones</h3>
            <p>{actual.siFalta}</p>
          </div>
        </aside>
      </div>

      {/* Fuera de la explicación, para que las flechas no se muevan con el largo del texto. */}
      <div className="codigo-pie">
        <div>{pie}</div>
        <div className="pasos" role="group" aria-label="Recorrer la explicación">
          <button aria-label="Anterior" disabled={elegida === 0} onClick={() => setElegida(elegida - 1)}>&lt;</button>
          <span>{elegida + 1} de {bloques.length}</span>
          <button aria-label="Siguiente" disabled={elegida === bloques.length - 1} onClick={() => setElegida(elegida + 1)}>&gt;</button>
        </div>
      </div>
    </section>
  )
}
