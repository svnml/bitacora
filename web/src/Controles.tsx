export const BRILLO_MAX = 10

type Props = {
  encendido: boolean
  efecto: boolean
  brillo: number
  ponerEncendido: (si: boolean) => void
  ponerEfecto: (si: boolean) => void
  ponerBrillo: (n: number) => void
  manual: boolean
  alternarManual: () => void
}

const rayos = Array.from({ length: 8 }, (_, i) => {
  const a = (i * Math.PI) / 4
  const punto = (r: number) => `${(12 + r * Math.cos(a)).toFixed(2)} ${(12 + r * Math.sin(a)).toFixed(2)}`
  return `M${punto(6.4)}L${punto(9.4)}`
}).join('')

export const IconoBrillo = () => <svg className="i-brillo" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.6" /><path d={rayos} /></svg>
export const IconoPixeles = () => <svg className="i-pixeles" viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1h2.4v2.4H1zM4.8 1h2.4v2.4H4.8zM8.6 1H11v2.4H8.6zM1 4.8h2.4v2.4H1zM4.8 4.8h2.4v2.4H4.8zM8.6 4.8H11v2.4H8.6zM1 8.6h2.4V11H1zM4.8 8.6h2.4V11H4.8zM8.6 8.6H11V11H8.6z" /></svg>
/** El símbolo de encendido, para la ayuda: en la tecla sus dos partes van separadas. */
export const IconoEncendido = () => <svg className="i-encendido" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.6 3a4 4 0 1 0 4.8 0M6 1v4.6" /></svg>

/** El panel frontal del monitor. Los controles no llevan texto: su dibujo dice qué hacen. */
export function Controles(p: Props) {
  // La perilla gira 270 grados entre el mínimo y el máximo.
  const giro = -135 + ((p.brillo - 1) / (BRILLO_MAX - 1)) * 270
  return (
    <div className="panel" role="group" aria-label="Controles del monitor">
      <span className="placa" aria-hidden="true">Bitácora</span>
      <span className="ranuras" aria-hidden="true" />

      <button className="tecla-ayuda" title="Cómo funciona (F1)" aria-label="Cómo funciona" aria-expanded={p.manual} onClick={p.alternarManual}>
        <span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.4 4.1C3.4 .7 8.7 .8 8.6 4C8.5 5.9 6 5.8 6 7.7M6 10.4v.1" /></svg></span>
      </button>

      <label className="perilla" title="Brillo">
        <span className="perilla-tapa" style={{ transform: `rotate(${giro}deg)` }} />
        <IconoBrillo />
        <input type="range" aria-label="Brillo" min={1} max={BRILLO_MAX} value={p.brillo} onChange={(ev) => p.ponerBrillo(Number(ev.target.value))} />
      </label>

      <label className="tecla tecla-pixeles" title="Píxeles">
        <input type="checkbox" role="switch" aria-label="Píxeles" checked={p.efecto} onChange={(ev) => p.ponerEfecto(ev.target.checked)} />
        <span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 1h10v10H1z" /></svg></span>
        <span><IconoPixeles /></span>
      </label>

      <span className="luz" data-encendida={p.encendido} aria-hidden="true" />
      <label className="tecla tecla-encendido" title="Encendido">
        <input type="checkbox" role="switch" aria-label="Pantalla encendida" checked={p.encendido} onChange={(ev) => p.ponerEncendido(ev.target.checked)} />
        <span><svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4" /></svg></span>
        <span><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.6v8.8" /></svg></span>
      </label>
    </div>
  )
}
