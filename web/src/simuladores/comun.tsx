import { useEffect } from 'react'

export type Fase = 'iniciando' | 'lista' | 'fallando' | 'terminando'
export type Evento = { n: number; texto: string }

/* Banderas del Código Internacional de Señales. Su significado marítimo calza con cada estado. */
const AZUL = '#0a4da2', ROJO = '#c8202f', AMARILLO = '#f7c600', BLANCO = '#fff'

const senales: Record<Fase, { estado: string; letra: string; significado: string }> = {
  lista: { estado: 'Listo', letra: 'C', significado: 'Afirmativo' },
  iniciando: { estado: 'Iniciando', letra: 'D', significado: 'Maniobro con dificultad' },
  fallando: { estado: 'No está listo', letra: 'V', significado: 'Necesito ayuda' },
  terminando: { estado: 'Terminando', letra: 'P', significado: 'Estoy por zarpar' },
}

const dibujos: Record<Fase, React.ReactNode> = {
  lista: <><path fill={AZUL} d="M0 0h40v30H0z" /><path fill={BLANCO} d="M0 6h40v18H0z" /><path fill={ROJO} d="M0 12h40v6H0z" /></>,
  iniciando: <><path fill={AMARILLO} d="M0 0h40v30H0z" /><path fill={AZUL} d="M0 7.5h40v15H0z" /></>,
  fallando: <><path fill={BLANCO} d="M0 0h40v30H0z" /><path stroke={ROJO} strokeWidth="6" d="M0 0l40 30M40 0L0 30" /></>,
  terminando: <><path fill={AZUL} d="M0 0h40v30H0z" /><path fill={BLANCO} d="M13 10h14v10H13z" /></>,
}

function Bandera({ fase }: { fase: Fase }) {
  return (
    <svg className="bandera" viewBox="0 0 40 30" aria-hidden="true">
      {dibujos[fase]}
      <path className="bandera-borde" d="M0 0h40v30H0z" />
    </svg>
  )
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
  const { estado } = senales[fase]
  return (
    <button className="pod" data-fase={fase} disabled={fase === 'terminando'} onClick={borrar}
      aria-label={`Borrar el pod ${nombre}, estado: ${estado}`}>
      <Bandera fase={fase} />
      <span className="pod-id">{nombre}</span>
      <span>{estado}</span>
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
        {(Object.keys(senales) as Fase[]).map((f) => (
          <li key={f}><Bandera fase={f} /><span><strong>{senales[f].estado}</strong><br />Bandera {senales[f].letra}: «{senales[f].significado}»</span></li>
        ))}
      </ul>
      <p className="nota">Es una simulación simplificada en tu navegador; no toca el clúster. Las banderas son las del código marítimo: Kubernetes significa «timonel» en griego.</p>
    </>
  )
}
