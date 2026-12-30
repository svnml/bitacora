export const BRILLO_MAX = 10

type Props = {
  encendido: boolean
  efecto: boolean
  brillo: number
  ponerEncendido: (si: boolean) => void
  ponerEfecto: (si: boolean) => void
  ponerBrillo: (n: number) => void
}

/** El panel frontal del monitor. */
export function Controles(p: Props) {
  // La perilla gira 270 grados entre el mínimo y el máximo.
  const giro = -135 + ((p.brillo - 1) / (BRILLO_MAX - 1)) * 270
  return (
    <div className="panel" role="group" aria-label="Controles del monitor">
      <span className="placa" aria-hidden="true">Bitácora</span>
      <span className="ranuras" aria-hidden="true" />
      <label className="control">
        <span className="perilla">
          <span className="perilla-tapa" style={{ transform: `rotate(${giro}deg)` }} />
          <input type="range" min={1} max={BRILLO_MAX} value={p.brillo} onChange={(ev) => p.ponerBrillo(Number(ev.target.value))} />
        </span>
        Brillo
      </label>
      <label className="control">
        <span className="interruptor">
          <input type="checkbox" role="switch" checked={p.efecto} onChange={(ev) => p.ponerEfecto(ev.target.checked)} />
          <span className="interruptor-tecla" />
        </span>
        Píxeles
      </label>
      <span className="luz" data-encendida={p.encendido} aria-hidden="true" />
      <button className="encendido" aria-pressed={p.encendido} aria-label="Pantalla encendida" onClick={() => p.ponerEncendido(!p.encendido)}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v6M4.6 4.2a5 5 0 1 0 6.8 0" /></svg>
      </button>
    </div>
  )
}
