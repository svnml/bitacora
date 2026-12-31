import { useEffect, useRef, type RefObject } from 'react'
import type { Seleccion } from './Codigo'
import { bloquesDe, type Lab } from './labs'
import { secciones, type IdSeccion, type Seccion } from './secciones'

type Paso = 1 | -1

/** La sección siguiente o anterior. Las partes de una sección, como las fallas, no cuentan: se eligen bajando a ellas. */
export const seccionAlLado = (seccion: Seccion, paso: Paso): IdSeccion | undefined => secciones[secciones.indexOf(seccion) + paso]?.id

/** El bloque explicado siguiente o anterior. Al terminar un archivo sigue con el próximo. */
export function bloqueAlLado(lab: Lab, { archivo, bloque }: Seleccion, paso: Paso): Seleccion | null {
  const destino = bloque + paso
  if (destino >= 0 && destino < bloquesDe(lab, archivo).length) return { archivo, bloque: destino }
  const otro = lab.archivos[lab.archivos.findIndex((a) => a.nombre === archivo) + paso]
  return otro ? { archivo: otro.nombre, bloque: paso === 1 ? 0 : bloquesDe(lab, otro.nombre).length - 1 } : null
}

const ENFOCABLES = 'a[href], button:not(:disabled), summary'
const PLEGADO = 'details:not([open]) > :not(summary)'
// De las partes solo es parada la abierta, y desde ella se elige otra. La letra se alcanza con Tab.
const visibles = (raiz: Element) => [...raiz.querySelectorAll<HTMLElement>(ENFOCABLES)].filter((e) => !e.closest(PLEGADO) && !e.matches('.partes a:not([aria-current]), .letra *'))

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
 * AltGr vale como Alt: en muchos teclados es el Alt de la derecha.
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
    /** Desde la portada no hay lab abierto: se abre el que esté marcado en el menú. */
    const alLab = () => {
      const foco = document.activeElement as HTMLElement | null
      if (!vigente.current.seccion && foco?.matches('.menu-lab')) foco.click()
      else irAZona('pagina')
    }
    const alSoltar = (ev: KeyboardEvent) => {
      const { menu, pagina, activo } = vigente.current
      if (!sola.current || ev.key !== sola.current) return
      sola.current = null
      if (!activo || !menu.current || !pagina.current) return
      ev.preventDefault()
      if (ev.key === 'Control') irAZona('menu')
      else alLab()
    }
    // Un clic con la tecla presionada, o cambiar de ventana con Alt+Tab, no es elegir una zona.
    const olvidar = () => { sola.current = null }
    const alTeclear = (ev: KeyboardEvent) => {
      const { menu: m, pagina: p, activo, seccion, alLado, moverBloque } = vigente.current
      const menu = m.current, pagina = p.current
      const esZona = ['Control', 'Alt', 'AltGraph'].includes(ev.key)
      if (!esZona) sola.current = null
      else if (!ev.repeat) sola.current = sola.current ? null : ev.key
      if (!activo || !menu || !pagina || ev.defaultPrevented || ev.metaKey || (ev.ctrlKey && ev.altKey)) return
      if (esZona) {
        if (ev.key === 'Alt') {
          ev.preventDefault() // Algunos navegadores abren su propio menú con Alt.
          // Se actúa al presionar, porque el navegador puede quedarse con el aviso de que se soltó.
          // En la terminal se espera: Alt+Tab para copiar algo no debe sacarte de ella.
          if (!ev.repeat && !document.activeElement?.matches('#orden')) { sola.current = null; alLab() }
        }
        return
      }
      const zona = ev.ctrlKey ? 'menu' : ev.altKey || ev.getModifierState('AltGraph') ? 'pagina' : null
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
        // De lado se recorre en orden, sin salir nunca del menú: al lab se entra con Enter o con Alt.
        const items = visibles(menu)
        items[Math.min(items.length - 1, Math.max(0, items.indexOf(desde!) + lateral))]?.focus()
        return
      }

      if (lateral) {
        const partes = control?.closest('.partes')
        if (partes) {
          const todas = [...partes.querySelectorAll<HTMLElement>('a')]
          const otra = todas[todas.indexOf(control!) + lateral]
          otra?.focus()
          otra?.click()
          return
        }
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
