import { useEffect, useRef, useState } from 'react'
import { completar, ejecutar, type Contexto } from './comandos'

type Entrada = { n: number; orden: string | null; salida: string[] }

const BIENVENIDA: Entrada = { n: 0, orden: null, salida: ['Muévete con las flechas y Enter, o con clics. Escribe "ayuda" para ver los comandos.'] }

export function Terminal({ contexto }: { contexto: Omit<Contexto, 'limpiar'> }) {
  const [entradas, setEntradas] = useState([BIENVENIDA])
  const [linea, setLinea] = useState('')
  const [cursor, setCursor] = useState(0)
  const [historial, setHistorial] = useState<string[]>([])
  const [puesto, setPuesto] = useState(0)
  const campo = useRef<HTMLInputElement>(null)
  const registro = useRef<HTMLDivElement>(null)
  const n = useRef(1)

  const c: Contexto = { ...contexto, limpiar: () => setEntradas([]) }
  const ruta = contexto.lab ? `~/${contexto.lab.id}/${contexto.seccion}` : '~'

  useEffect(() => { registro.current?.scrollTo(0, registro.current.scrollHeight) }, [entradas])

  // Escribir en cualquier parte lleva a la terminal, sin quitarles Enter ni espacio a los botones.
  useEffect(() => {
    const alTeclear = (ev: KeyboardEvent) => {
      if (ev.key.length !== 1 || ev.key === ' ' || ev.ctrlKey || ev.metaKey || ev.altKey) return
      if (campo.current?.closest('[inert]')) return
      campo.current?.focus({ preventScroll: true })
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [])

  const escribir = (texto: string) => {
    setLinea(texto)
    setCursor(texto.length)
  }
  const anotar = (orden: string, salida: string[]) => {
    const id = n.current++
    setEntradas((x) => [...x, { n: id, orden: `${ruta}$ ${orden}`, salida }].slice(-60))
    return id
  }

  const enviar = (ev: React.FormEvent) => {
    ev.preventDefault()
    const texto = linea.trim()
    escribir('')
    if (!texto) return
    const nuevo = historial.at(-1) === texto ? historial : [...historial, texto]
    setHistorial(nuevo)
    setPuesto(nuevo.length)
    // Se anota antes de ejecutar para que "limpiar" también borre su propia línea.
    const id = anotar(texto, [])
    const salida = ejecutar(texto, c)
    if (salida.length) setEntradas((x) => x.map((e) => (e.n === id ? { ...e, salida } : e)))
  }

  const alPulsar = (ev: React.KeyboardEvent) => {
    if (ev.ctrlKey || ev.altKey) return // Con Ctrl o Alt las flechas son del menú o del lab.
    if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
      ev.preventDefault()
      const sig = Math.min(historial.length, Math.max(0, puesto + (ev.key === 'ArrowUp' ? -1 : 1)))
      setPuesto(sig)
      escribir(historial[sig] ?? '')
    } else if (ev.key === 'Tab' && !ev.shiftKey && linea.trim()) {
      ev.preventDefault()
      const r = completar(linea, c)
      if (r.opciones.length && r.linea === linea) anotar(linea, [r.opciones.join('  ')])
      escribir(r.linea)
    } else if (ev.key === 'Escape') {
      // Solo sale de la terminal: si el aviso siguiera, el mismo Escape saltaría al menú.
      ev.stopPropagation()
      campo.current?.blur()
    }
  }

  return (
    <section className="terminal" aria-label="Terminal" onClick={() => !getSelection()?.toString() && campo.current?.focus()}>
      <div className="term-registro" ref={registro} role="log">
        {entradas.map((e) => (
          <div key={e.n}>
            {e.orden && <p className="term-orden">{e.orden}</p>}
            {e.salida.map((s, i) => <p key={i}>{s}</p>)}
          </div>
        ))}
      </div>
      <form className="term-linea" onSubmit={enviar}>
        <label htmlFor="orden">{ruta}$</label>
        <div className="term-campo">
          <span className="term-eco" aria-hidden="true">
            {linea.slice(0, cursor)}<b className="cursor">{linea[cursor] ?? ' '}</b>{linea.slice(cursor + 1)}
          </span>
          <input id="orden" ref={campo} value={linea}
            autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="go"
            aria-label="Comando"
            onChange={(ev) => { setLinea(ev.target.value); setCursor(ev.target.selectionStart ?? ev.target.value.length) }}
            onSelect={(ev) => setCursor(ev.currentTarget.selectionStart ?? 0)}
            onKeyDown={alPulsar} />
        </div>
      </form>
    </section>
  )
}
