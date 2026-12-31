import { useEffect, useRef, type RefObject } from 'react'
import type { Seleccion } from './Codigo'
import { bloquesDe, type Lab } from './labs'
import { capitulo, secciones, type IdSeccion, type Seccion } from './secciones'

type Paso = 1 | -1

const partesDe = (lab: Lab, s: Seccion) => (s.guia ? capitulo(lab, s.guia)!.partes.length : 1)

/** La página siguiente o anterior de un lab. Una sección con partes, como las fallas, se recorre parte por parte. */
export function paginaAlLado(lab: Lab, seccion: Seccion, parte: number, paso: Paso): { seccion: IdSeccion; parte: number } | null {
  const ultima = partesDe(lab, seccion) - 1
  const destino = Math.min(parte, ultima) + paso
  if (destino >= 0 && destino <= ultima) return { seccion: seccion.id, parte: destino }
  const otra = secciones[secciones.indexOf(seccion) + paso]
  return otra ? { seccion: otra.id, parte: paso === 1 ? 0 : partesDe(lab, otra) - 1 } : null
}

/** El bloque explicado siguiente o anterior. Al terminar un archivo sigue con el próximo. */
export function bloqueAlLado(lab: Lab, { archivo, bloque }: Seleccion, paso: Paso): Seleccion | null {
  const destino = bloque + paso
  if (destino >= 0 && destino < bloquesDe(lab, archivo).length) return { archivo, bloque: destino }
  const otro = lab.archivos[lab.archivos.findIndex((a) => a.nombre === archivo) + paso]
  return otro ? { archivo: otro.nombre, bloque: paso === 1 ? 0 : bloquesDe(lab, otro.nombre).length - 1 } : null
}

const ENFOCABLES = 'a[href], button:not(:disabled), summary'
const PLEGADO = 'details:not([open]) > :not(summary)'
// Las partes se recorren con izquierda y derecha, y la letra con Tab: no son paradas de las flechas.
const visibles = (raiz: Element) => [...raiz.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((e) => !e.closest(PLEGADO) && !e.closest('.partes, .letra'))

type Caja = { left: number; right: number; top: number; bottom: number }
const centro = (c: Caja) => (c.left + c.right) / 2

/** El control más cercano en la fila de arriba o de abajo. Con "aLaVista", solo entre los que se ven completos. */
function enOtraFila(raiz: Element, origen: Caja | null, paso: Paso, aLaVista: boolean) {
  const marco = raiz.getBoundingClientRect()
  const cajas = visibles(raiz)
    .map((e) => ({ e, c: e.getBoundingClientRect() }))
    .filter(({ c }) => c.height > 0 && (!aLaVista || (c.top >= marco.top - 1 && c.bottom <= marco.bottom + 1)))
    .filter(({ c }) => !origen || (paso === 1 ? c.top >= origen.bottom - 4 : c.bottom <= origen.top + 4))
  const primera = cajas.toSorted((a, b) => paso * (a.c.top - b.c.top))[0]
  if (!primera) return undefined
  const x = origen ? centro(origen) : marco.left
  return cajas
    .filter(({ c }) => c.top < primera.c.bottom - 4 && c.bottom > primera.c.top + 4)
    .sort((a, b) => Math.abs(centro(a.c) - x) - Math.abs(centro(b.c) - x))[0]!.e
}

/** El control vecino de la misma fila. */
function enLaFila(raiz: Element, desde: Element, paso: Paso) {
  const o = desde.getBoundingClientRect()
  return visibles(raiz)
    .map((e) => ({ e, c: e.getBoundingClientRect() }))
    .filter(({ e, c }) => e !== desde && c.top < o.bottom - 4 && c.bottom > o.top + 4 && paso * (centro(c) - centro(o)) > 0)
    .sort((a, b) => paso * (centro(a.c) - centro(b.c)))[0]?.e
}

/** Tras usar el mouse el navegador no marcaría el foco, y no se sabría qué zona se eligió. */
const A_LA_VISTA: FocusOptions & { focusVisible: boolean } = { focusVisible: true }

type Opciones = {
  menu: RefObject<HTMLElement | null>
  pagina: RefObject<HTMLElement | null>
  activo: boolean
  seccion: IdSeccion | null
  /** Cambia de sección. Devuelve false si no hay más en esa dirección. */
  alLado: (paso: Paso) => boolean
  moverBloque: (paso: Paso) => void
}

/**
 * Flechas, Enter y Escape. Lo que hacen depende de dónde está el foco: el menú, la página o la terminal,
 * que conserva las suyas para el historial. Ctrl elige el menú y Alt la página: al tocarlas solas, o junto con una flecha.
 * Enter no se toca: ya abre enlaces y aprieta botones.
 */
export function useFlechas(opciones: Opciones) {
  const vigente = useRef(opciones)
  useEffect(() => { vigente.current = opciones })
  // Un botón que se desactiva al usarlo pierde el foco; se recuerda para seguir desde ahí.
  const ultimo = useRef<HTMLElement | null>(null)
  /** Ctrl o Alt, mientras esté presionada sin haber usado nada más. */
  const sola = useRef<string | null>(null)

  useEffect(() => {
    const irAZona = (zona: 'menu' | 'pagina') => {
      const menu = vigente.current.menu.current!, pagina = vigente.current.pagina.current!
      const foco = document.activeElement as HTMLElement | null
      if (foco && (zona === 'menu' ? menu : pagina).contains(foco)) {
        // Ya estaba ahí por un clic: se vuelve a enfocar para que se vea.
        if (!foco.matches(':focus-visible')) { foco.blur(); foco.focus({ ...A_LA_VISTA, preventScroll: true }) }
      } else if (zona === 'menu') {
        // Al volver con Alt se sigue desde el mismo control.
        ultimo.current = foco !== pagina && pagina.contains(foco) ? foco : null
        ;(visibles(menu).find((e) => e.matches('[aria-current="page"]')) ?? visibles(menu)[0])?.focus(A_LA_VISTA)
      } else (ultimo.current?.isConnected ? ultimo.current : pagina).focus({ ...A_LA_VISTA, preventScroll: true })
    }
    const alSoltar = (ev: KeyboardEvent) => {
      const { menu, pagina, activo } = vigente.current
      if (!sola.current || ev.key !== sola.current) return
      sola.current = null
      if (!activo || !menu.current || !pagina.current) return
      ev.preventDefault()
      irAZona(ev.key === 'Control' ? 'menu' : 'pagina')
    }
    // Un clic con la tecla presionada, o cambiar de ventana con Alt+Tab, no es elegir una zona.
    const olvidar = () => { sola.current = null }
    const alTeclear = (ev: KeyboardEvent) => {
      const { menu: m, pagina: p, activo, seccion, alLado, moverBloque } = vigente.current
      const menu = m.current, pagina = p.current
      const esZona = ev.key === 'Control' || ev.key === 'Alt'
      if (!esZona) sola.current = null
      else if (!ev.repeat) sola.current = sola.current ? null : ev.key
      if (!activo || !menu || !pagina || ev.defaultPrevented || ev.metaKey || (ev.ctrlKey && ev.altKey)) return
      if (esZona) {
        if (ev.key === 'Alt') ev.preventDefault() // Algunos navegadores abren su propio menú con Alt.
        return
      }
      const zona = ev.ctrlKey ? 'menu' : ev.altKey ? 'pagina' : null
      if (zona && (ev.shiftKey || !/^(Arrow(Up|Down|Left|Right)|Enter)$/.test(ev.key))) return
      if (zona && ev.key === 'Enter') {
        // Con Ctrl o Alt el navegador abriría otra pestaña o descargaría el enlace.
        const marcado = document.activeElement as HTMLElement | null
        if (marcado?.matches(ENFOCABLES) && (zona === 'menu' ? menu : pagina).contains(marcado)) { ev.preventDefault(); marcado.click() }
        return
      }
      if (zona) irAZona(zona)
      const foco = document.activeElement as HTMLElement | null
      if (foco?.matches('#orden, [type="range"]')) return

      const alMenu = () => irAZona('menu')
      const aLaPagina = () => { ultimo.current = null; pagina.focus({ preventScroll: true }) }
      const control = foco && foco !== pagina && pagina.contains(foco) ? foco : null
      const enMenu = menu.contains(foco) || (!seccion && foco !== pagina && !control)

      if (ev.key === 'Escape') {
        if (control) aLaPagina()
        else alMenu()
        return
      }
      const vertical: Paso | 0 = ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0
      const lateral: Paso | 0 = ev.key === 'ArrowRight' ? 1 : ev.key === 'ArrowLeft' ? -1 : 0
      if (!vertical && !lateral) return

      if (ev.shiftKey) {
        const codigo = lateral && pagina.querySelector('.lineas')
        if (codigo) { ev.preventDefault(); codigo.scrollBy(lateral * 60, 0) }
        return
      }
      ev.preventDefault()

      if (enMenu) {
        const desde = foco && menu.contains(foco) ? foco : menu.querySelector<HTMLElement>('a[aria-current="page"]')
        if (vertical) { enOtraFila(menu, desde?.getBoundingClientRect() ?? null, vertical, false)?.focus(); return }
        const grupo = desde?.closest('details')
        const vecino = desde && enLaFila(menu, desde, lateral as Paso)
        if (desde?.matches('summary') && grupo) grupo.open = lateral === 1
        else if (vecino) vecino.focus()
        else if (lateral === 1) { if (!zona) aLaPagina() }
        else grupo?.querySelector('summary')?.focus()
        return
      }

      if (lateral) {
        // En el simulador los botones van en filas: se elige con las flechas y se aprieta con Enter.
        if (control && seccion === 'simulador') { enLaFila(pagina, control, lateral)?.focus(); return }
        if (seccion && alLado(lateral)) aLaPagina()
        else if (lateral === -1 && !zona) alMenu()
        return
      }
      if (!vertical) return
      if (seccion === 'codigo') { moverBloque(vertical); return }

      const desde = control ?? (ultimo.current?.isConnected && foco !== pagina ? ultimo.current : null)
      const destino = !desde && vertical === -1 ? undefined : enOtraFila(pagina, desde?.getBoundingClientRect() ?? null, vertical, true)
      if (destino) {
        destino.focus({ preventScroll: true })
        ultimo.current = destino
      } else if (vertical === -1 && pagina.scrollTop === 0) aLaPagina()
      else pagina.scrollBy(0, vertical * 72)
    }
    window.addEventListener('keydown', alTeclear)
    window.addEventListener('keyup', alSoltar)
    window.addEventListener('pointerdown', olvidar)
    window.addEventListener('blur', olvidar)
    return () => {
      window.removeEventListener('keydown', alTeclear)
      window.removeEventListener('keyup', alSoltar)
      window.removeEventListener('pointerdown', olvidar)
      window.removeEventListener('blur', olvidar)
    }
  }, [])
}
