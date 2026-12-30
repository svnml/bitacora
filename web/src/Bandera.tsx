import type { Fase } from './simulador'

/* Banderas del Código Internacional de Señales. Su significado marítimo calza con cada estado. */
const AZUL = '#0a4da2', ROJO = '#c8202f', AMARILLO = '#f7c600', BLANCO = '#fff'

export const senales: Record<Fase, { estado: string; letra: string; significado: string }> = {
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

export function Bandera({ fase }: { fase: Fase }) {
  return (
    <svg className="bandera" viewBox="0 0 40 30" aria-hidden="true">
      {dibujos[fase]}
      <path className="bandera-borde" d="M0 0h40v30H0z" />
    </svg>
  )
}
