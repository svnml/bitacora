import '@fontsource/vt323'
import { marked } from 'marked'
import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, useLocation, useNavigate } from 'react-router'
import { BRILLO_MAX, Controles } from './Controles'
import { Codigo, type Seleccion } from './Codigo'
import { labs, pendientes, type Lab } from './labs'
import { useReloj } from './simuladores/comun'
import * as DS from './simuladores/daemonset'
import * as D from './simuladores/deployment'
import { VistaDaemonSet } from './simuladores/VistaDaemonSet'
import { VistaDeployment } from './simuladores/VistaDeployment'
import { normal } from './terminal/comandos'
import { Terminal } from './terminal/Terminal'
import './estilos.css'

function Inicio() {
  return (
    <div className="inicio">
      <h1>Bitácora</h1>
      <p className="bajada">Kubernetes y DevOps sobre archivos reales que puedes levantar en tu máquina, romper y volver a arreglar.</p>
      <ul className="indice">
        {labs.map((l) => (
          <li key={l.id}><Link to={`/labs/${l.id}`}><strong>{l.titulo}</strong><span>{l.resumen}</span></Link></li>
        ))}
        {pendientes.map((l) => (
          <li key={l.titulo} className="pendiente"><strong>{l.titulo}</strong><span>{l.resumen} Aún no está escrito.</span></li>
        ))}
      </ul>
    </div>
  )
}

function Guia({ lab }: { lab: Lab }) {
  // La guía es un archivo del propio repo, no contenido de usuarios. El título ya lo pone la página.
  const html = useMemo(() => marked.parse(lab.guia.replace(/^# .*\n/, '')) as string, [lab])
  return <article className="guia" dangerouslySetInnerHTML={{ __html: html }} />
}

const primera = (lab: Lab): Seleccion => ({ archivo: lab.archivos[0]!.nombre, bloque: 0 })

function App() {
  const { pathname } = useLocation()
  const navegar = useNavigate()
  const lab = labs.find((l) => pathname === `/labs/${l.id}`) ?? null
  const pagina = useRef<HTMLElement>(null)

  const [efecto, setEfecto] = useState(() => localStorage.getItem('crt') !== 'off')
  const [brillo, setBrillo] = useState(() => Math.min(BRILLO_MAX, Math.max(1, Number(localStorage.getItem('brillo')) || 6)))
  const [encendido, setEncendido] = useState(true)
  const [selecciones, setSelecciones] = useState<Record<string, Seleccion>>({})
  const seleccion = lab && (selecciones[lab.id] ?? primera(lab))

  const [d, enviarD] = useReducer(D.reducir, null, D.inicial)
  const [ds, enviarDS] = useReducer(DS.reducir, null, DS.inicial)
  useReloj(D.estable(d), useCallback(() => enviarD({ tipo: 'paso' }), []))
  useReloj(DS.estable(ds), useCallback(() => enviarDS({ tipo: 'paso' }), []))

  useEffect(() => { localStorage.setItem('crt', efecto ? 'on' : 'off') }, [efecto])
  useEffect(() => { localStorage.setItem('brillo', String(brillo)) }, [brillo])
  useEffect(() => { document.title = lab ? `${lab.titulo} | Bitácora` : 'Bitácora' }, [lab])
  useLayoutEffect(() => { pagina.current?.scrollTo(0, 0) }, [pathname])

  const elegir = (s: Seleccion) => { if (lab) setSelecciones((x) => ({ ...x, [lab.id]: s })) }
  const titulos = () => [...(pagina.current?.querySelectorAll('h2') ?? [])]

  return (
    <div className="monitor" data-efecto={efecto}>
      {/* Recorte con los bordes abombados del tubo. */}
      <svg className="recorte" aria-hidden="true"><clipPath id="tubo" clipPathUnits="objectBoundingBox">
        <path d="M.03 .012Q.5 -.004 .97 .012Q.989 .013 .991 .035Q1.003 .5 .991 .965Q.989 .987 .97 .988Q.5 1.004 .03 .988Q.011 .987 .009 .965Q-.003 .5 .009 .035Q.011 .013 .03 .012Z" />
      </clipPath></svg>
      <div className="hueco" data-encendido={encendido}><div className="sombra" aria-hidden="true"><i /></div><div className="goma">
      <div className="tubo" data-encendido={encendido} inert={!encendido} style={{ filter: `brightness(${0.52 + brillo * 0.08})` }}>
        <nav className="barra" aria-label="Labs">
          <NavLink to="/" end>Inicio</NavLink>
          {labs.map((l) => <NavLink key={l.id} to={`/labs/${l.id}`}>{l.titulo}</NavLink>)}
        </nav>

        <main className="pagina" ref={pagina} tabIndex={-1}>
          {lab && seleccion ? (
            <>
              <header className="portada"><h1>{lab.titulo}</h1><p className="bajada">{lab.resumen}</p></header>
              {lab.id === 'deployment' && <VistaDeployment e={d} enviar={enviarD} />}
              {lab.id === 'daemonset' && <VistaDaemonSet e={ds} enviar={enviarDS} />}
              <Codigo lab={lab} seleccion={seleccion} elegir={elegir} />
              <Guia lab={lab} />
            </>
          ) : pathname === '/' ? <Inicio /> : (
            <div className="inicio"><h1>Esta página no existe</h1><p><Link to="/">Ver todos los labs</Link></p></div>
          )}
        </main>

        <Terminal contexto={{
          lab, seleccion, efecto,
          deployment: { e: d, enviar: enviarD },
          daemonset: { e: ds, enviar: enviarDS },
          abrir: (id) => navegar(id ? `/labs/${id}` : '/'),
          secciones: () => titulos().map((h) => h.textContent),
          irA: (t) => titulos().find((h) => normal(h.textContent).includes(normal(t)))?.scrollIntoView(),
          elegir: (s) => {
            elegir(s)
            // Espera a que React pinte la nueva selección antes de llevarla a la vista.
            requestAnimationFrame(() => requestAnimationFrame(() =>
              pagina.current?.querySelector('.linea[data-activa="true"]')?.scrollIntoView({ block: 'center' })))
          },
          ponerEfecto: setEfecto,
          brillo, ponerBrillo: setBrillo,
        }} />
      </div>
      </div></div>
      <Controles {...{ encendido, efecto, brillo }} ponerEncendido={setEncendido} ponerEfecto={setEfecto} ponerBrillo={setBrillo} />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>)
