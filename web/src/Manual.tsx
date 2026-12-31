import { useEffect, useRef, type ReactNode } from 'react'
import { IconoBrillo, IconoEncendido, IconoPixeles } from './Controles'
import { secciones, type IdSeccion } from './secciones'

const SECCIONES: Record<IdSeccion, string> = {
  'que-es': 'La idea, y cuándo se usa.',
  simulador: 'Prueba el concepto aquí, sin tocar el clúster.',
  codigo: 'Los archivos reales, explicados bloque por bloque.',
  ejecutar: 'Los comandos para levantarlo en tu máquina.',
  romper: 'Fallas para provocar, y cómo diagnosticarlas.',
  preguntas: 'De entrevista, con la respuesta oculta.',
  ejercicio: 'Un desafío para hacerlo por tu cuenta.',
}

const GIROS = { arriba: 0, derecha: 90, abajo: 180, izquierda: 270 }
function Flecha({ a }: { a: keyof typeof GIROS }) {
  return (
    <kbd><svg viewBox="0 0 7 7" role="img" aria-label={`Flecha ${a}`} style={{ transform: `rotate(${GIROS[a]}deg)` }}>
      <path d="M3 0h1v1h1v1h1v1H4v4H3V3H1V2h1V1h1z" />
    </svg></kbd>
  )
}

function Lista({ titulo, filas }: { titulo: string; filas: [string, ReactNode, ReactNode][] }) {
  return (
    <section>
      <h2>{titulo}</h2>
      <dl>{filas.map(([id, que, para]) => <div key={id}><dt>{que}</dt><dd>{para}</dd></div>)}</dl>
    </section>
  )
}

/** Cómo funciona la app. Se muestra sobre la pantalla para no perder el lugar donde estabas. */
export function Manual({ cerrar }: { cerrar: () => void }) {
  const caja = useRef<HTMLDivElement>(null)
  // Con el foco adentro, las flechas y Av Pág desplazan el texto sin más código.
  useEffect(() => { caja.current?.focus() }, [])
  return (
    <div className="manual" ref={caja} role="dialog" aria-modal="true" aria-labelledby="t-manual" tabIndex={-1}>
      <header>
        <h1 id="t-manual">Cómo funciona</h1>
        <button onClick={cerrar}>Cerrar</button>
      </header>
      <p>Cada lab enseña una herramienta con archivos reales. Elige uno en el menú y recorre sus secciones en orden.</p>
      <div className="manual-columnas">
        <Lista titulo="Las secciones de un lab" filas={secciones.map((s) => [s.id, s.nombre, SECCIONES[s.id]])} />
        <Lista titulo="Con el teclado" filas={[
          ['v', <><Flecha a="arriba" /><Flecha a="abajo" /></>, 'Recorren el menú, el texto, el código y los botones.'],
          ['h', <><Flecha a="izquierda" /><Flecha a="derecha" /></>, 'Cambian de sección o botón. En el menú, suben y bajan.'],
          ['zona', <><kbd>Ctrl</kbd><kbd>Alt</kbd></>, 'Ctrl lleva las flechas al menú, y Alt al lab.'],
          ['enter', <kbd>Enter</kbd>, 'Abre o aprieta lo marcado.'],
          ['esc', <kbd>Esc</kbd>, 'Sale de los botones o de la terminal, y vuelve al menú.'],
          ['f1', <kbd>F1</kbd>, 'Abre y cierra esta ayuda.'],
        ]} />
        <Lista titulo="Con la terminal" filas={[
          ['escribir', 'Escribe', 'El texto va solo a la terminal, abajo.'],
          ['ls', <code>ls</code>, 'Muestra los labs.'],
          ['cd', <code>cd helm</code>, 'Abre un lab.'],
          ['tab', <kbd>Tab</kbd>, 'Completa lo que escribes.'],
          ['ayuda', <code>ayuda</code>, 'Muestra todos los comandos.'],
        ]} />
        <Lista titulo="El monitor" filas={[
          ['brillo', <IconoBrillo />, 'Gira la perilla para cambiar el brillo.'],
          ['pixeles', <IconoPixeles />, 'Muestra u oculta los píxeles.'],
          ['encendido', <IconoEncendido />, 'Apaga y enciende la pantalla.'],
          ['letra', 'A- A+', 'Cambian el tamaño de la letra, en el menú.'],
        ]} />
      </div>
    </div>
  )
}
