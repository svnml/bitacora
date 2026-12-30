import { useEffect } from 'react'

export type Fase = 'iniciando' | 'lista' | 'fallando' | 'terminando'
export type Evento = { n: number; texto: string }

export const estados: Record<Fase, string> = {
  lista: 'Listo', iniciando: 'Iniciando', fallando: 'No está listo', terminando: 'Terminando',
}

/* En un solo color, cada estado se distingue por su forma. */
const mapas: Record<Fase, string[]> = {
  lista: [
    '############',
    '##########.#',
    '#########..#',
    '#.######..##',
    '#..####..###',
    '##..##..####',
    '###....#####',
    '####..######',
    '############',
  ],
  iniciando: [
    '#.#.#.#.#.#.',
    '.#.#.#.#.#.#',
    '#.#.#.#.#.#.',
    '.#.#.#.#.#.#',
    '#.#.#.#.#.#.',
    '.#.#.#.#.#.#',
    '#.#.#.#.#.#.',
    '.#.#.#.#.#.#',
    '#.#.#.#.#.#.',
  ],
  fallando: [
    '############',
    '#..........#',
    '#.##....##.#',
    '#...#..#...#',
    '#....##....#',
    '#...#..#...#',
    '#.##....##.#',
    '#..........#',
    '############',
  ],
  terminando: [
    '#..#..#..#..',
    '............',
    '...........#',
    '#...........',
    '............',
    '...........#',
    '#...........',
    '............',
    '..#..#..#..#',
  ],
}

const trazos = Object.fromEntries(Object.entries(mapas).map(([fase, filas]) => [
  fase, filas.flatMap((f, y) => [...f].map((c, x) => (c === '#' ? `M${x} ${y}h1v1h-1z` : ''))).join(''),
])) as Record<Fase, string>

function Sprite({ fase }: { fase: Fase }) {
  return <svg className="sprite" viewBox="0 0 12 9" shapeRendering="crispEdges" aria-hidden="true"><path d={trazos[fase]} /></svg>
}

/** Avanza la simulación mientras quede trabajo pendiente. */
export function useReloj(quieto: boolean, paso: () => void) {
  useEffect(() => {
    if (quieto) return
    const reloj = setInterval(paso, 1100)
    return () => clearInterval(reloj)
  }, [quieto, paso])
}

export function BotonPod({ nombre, fase, borrar }: { nombre: string; fase: Fase; borrar: () => void }) {
  return (
    <button className="pod" data-fase={fase} disabled={fase === 'terminando'} onClick={borrar}
      aria-label={`Borrar el pod ${nombre}, estado: ${estados[fase]}`}>
      <Sprite fase={fase} />
      <span className="pod-id">{nombre}</span>
      <span>{estados[fase]}</span>
    </button>
  )
}

export function Registro({ eventos }: { eventos: Evento[] }) {
  return (
    <div className="registro">
      <h3>Qué hizo el controlador</h3>
      <ol aria-live="polite">{eventos.map((ev) => <li key={ev.n}>{ev.texto}</li>)}</ol>
    </div>
  )
}

export function Leyenda() {
  return (
    <>
      <ul className="leyenda">
        {(Object.keys(estados) as Fase[]).map((f) => <li key={f}><Sprite fase={f} />{estados[f]}</li>)}
      </ul>
      <p className="nota">Es una simulación simplificada en tu navegador; no toca el clúster.</p>
    </>
  )
}
