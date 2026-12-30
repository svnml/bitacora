import '@fontsource-variable/atkinson-hyperlegible-next'
import '@fontsource/atkinson-hyperlegible-mono/400.css'
import '@fontsource/atkinson-hyperlegible-mono/700.css'
import { marked } from 'marked'
import { StrictMode, useEffect, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, Route, Routes, useParams } from 'react-router'
import { Codigo } from './Codigo'
import { labs, pendientes } from './labs'
import { VistaDaemonSet } from './simuladores/VistaDaemonSet'
import { VistaDeployment } from './simuladores/VistaDeployment'
import './estilos.css'

const simuladores: Record<string, React.ComponentType> = { deployment: VistaDeployment, daemonset: VistaDaemonSet }

function Inicio() {
  useEffect(() => { document.title = 'Bitácora' }, [])
  return (
    <main className="ancho inicio">
      <h1>Kubernetes y DevOps, explicados sobre código que funciona</h1>
      <p className="bajada">Cada lab muestra archivos reales que puedes levantar en tu máquina, romper y volver a arreglar.</p>
      <ul className="indice">
        {labs.map((l) => (
          <li key={l.id}><Link to={`/labs/${l.id}`}>{l.titulo}</Link><p>{l.resumen}</p></li>
        ))}
        {pendientes.map((l) => (
          <li key={l.titulo} className="pendiente"><span>{l.titulo}</span><p>{l.resumen} Aún no está escrito.</p></li>
        ))}
      </ul>
    </main>
  )
}

function PaginaLab() {
  const { id } = useParams()
  const lab = labs.find((l) => l.id === id)
  // La guía es un archivo del propio repo, no contenido de usuarios. El título ya lo pone la página.
  const guia = useMemo(() => lab && (marked.parse(lab.guia.replace(/^# .*\n/, '')) as string), [lab])
  useEffect(() => { document.title = lab ? `${lab.titulo} | Bitácora` : 'Bitácora' }, [lab])
  if (!lab || guia === undefined) return <NoExiste />
  const Simulador = simuladores[lab.id]
  return (
    <main>
      <header className="ancho portada">
        <h1>{lab.titulo}</h1>
        <p className="bajada">{lab.resumen}</p>
      </header>
      {Simulador && <Simulador />}
      <Codigo key={lab.id} lab={lab} />
      <article className="ancho guia" dangerouslySetInnerHTML={{ __html: guia }} />
    </main>
  )
}

const NoExiste = () => (
  <main className="ancho inicio"><h1>Esta página no existe</h1><p><Link to="/">Ver todos los labs</Link></p></main>
)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <nav className="barra"><div className="ancho"><Link className="marca" to="/"><img src="/bandera.svg" alt="" width="24" height="24" />Bitácora</Link>{labs.map((l) => <NavLink key={l.id} to={`/labs/${l.id}`}>{l.titulo}</NavLink>)}</div></nav>
      <Routes>
        <Route path="/" element={<Inicio />} />
        <Route path="/labs/:id" element={<PaginaLab />} />
        <Route path="*" element={<NoExiste />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
