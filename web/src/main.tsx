import '@fontsource/vt323'
import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type RefObject } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, NavLink, useLocation, useNavigate } from 'react-router'
import { BRILLO_MAX, Controles } from './Controles'
import { Codigo, type Seleccion } from './Codigo'
import { Manual } from './Manual'
import { grupos, labs, pendientes, type Lab } from './labs'
import { capitulo, secciones, type IdSeccion, type Seccion } from './secciones'
import { bloqueAlLado, seccionAlLado, useFlechas } from './teclado'
import { useReloj } from './simuladores/comun'
import * as DS from './simuladores/daemonset'
import * as D from './simuladores/deployment'
import * as O from './simuladores/observabilidad'
import * as I from './simuladores/ingress'
import * as C from './simuladores/cicd'
import * as Q from './simuladores/colas'
import * as SS from './simuladores/statefulset'
import * as SG from './simuladores/seguridad'
import * as A from './simuladores/autoescalado'
import * as G from './simuladores/gitops'
import * as DG from './simuladores/diagnostico'
import * as H from './simuladores/helm'
import { VistaHelm } from './simuladores/VistaHelm'
import * as TF from './simuladores/terraform'
import { VistaTerraform } from './simuladores/VistaTerraform'
import * as AP from './simuladores/api'
import { VistaApi } from './simuladores/VistaApi'
import * as TZ from './simuladores/trazas'
import { VistaTrazas } from './simuladores/VistaTrazas'
import * as RE from './simuladores/recuperacion'
import { VistaRecuperacion } from './simuladores/VistaRecuperacion'
import { VistaDiagnostico } from './simuladores/VistaDiagnostico'
import { VistaGitops } from './simuladores/VistaGitops'
import { VistaStatefulSet } from './simuladores/VistaStatefulSet'
import { VistaSeguridad } from './simuladores/VistaSeguridad'
import { VistaAutoescalado } from './simuladores/VistaAutoescalado'
import { VistaColas } from './simuladores/VistaColas'
import { VistaCicd } from './simuladores/VistaCicd'
import { VistaDaemonSet } from './simuladores/VistaDaemonSet'
import { VistaDeployment } from './simuladores/VistaDeployment'
import { VistaIngress } from './simuladores/VistaIngress'
import { VistaObservabilidad } from './simuladores/VistaObservabilidad'
import { Terminal } from './terminal/Terminal'
import './estilos.css'

const LETRAS = [0.9, 1, 1.15, 1.3, 1.5]

const rutaDe = (lab: string, seccion: IdSeccion = 'que-es', parte = 0) =>
  `/labs/${lab}/${seccion}${parte ? `/${parte}` : ''}`

/** /labs/<lab>/<sección>/<parte>. Sin parte se abre la introducción, así /romper/4 es la falla 4. */
function leerRuta(pathname: string) {
  const [, raiz, idLab, idSeccion, parte, ...sobra] = pathname.replace(/\/$/, '').split('/')
  if (!raiz) return { lab: null, seccion: null, parte: 0, existe: true }
  const lab = raiz === 'labs' ? labs.find((l) => l.id === idLab) : undefined
  const seccion = idSeccion ? secciones.find((s) => s.id === idSeccion) : secciones[0]
  if (!lab || !seccion || sobra.length) return { lab: null, seccion: null, parte: 0, existe: false }
  return { lab, seccion, parte: Math.max(0, Math.trunc(Number(parte)) || 0), existe: true }
}

function Inicio() {
  return (
    <div className="inicio">
      <h1>Bitácora</h1>
      <p className="bajada">Kubernetes y DevOps sobre archivos reales que puedes levantar en tu máquina, romper y volver a arreglar.</p>
      {grupos.map((g) => (
        <section key={g.titulo}>
          <h2>{g.titulo}</h2>
          <ul className="indice">
            {g.labs.map((l) => (
              <li key={l.id}><Link to={rutaDe(l.id)}><strong>{l.titulo}</strong><span>{l.resumen}</span></Link></li>
            ))}
          </ul>
        </section>
      ))}
      {pendientes.length > 0 && (
        <ul className="indice">
          {pendientes.map((l) => (
            <li key={l.titulo} className="pendiente"><strong>{l.titulo}</strong><span>{l.resumen} Aún no está escrito.</span></li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Guia({ lab, seccion, parte }: { lab: Lab; seccion: Seccion; parte: number }) {
  // La guía es un archivo del propio repo, no contenido de usuarios.
  const c = useMemo(() => capitulo(lab, seccion.guia!)!, [lab, seccion])
  const actual = Math.min(parte, c.partes.length - 1)
  return (
    <article className="guia">
      <h1>{c.titulo}</h1>
      {c.partes.length > 1 && (
        <nav className="partes" aria-label={c.titulo}>
          {c.partes.map((p, i) => (
            <Link key={p.titulo} to={rutaDe(lab.id, seccion.id, i)} aria-current={i === actual ? 'step' : undefined}>{p.titulo}</Link>
          ))}
        </nav>
      )}
      <div key={`${lab.id}${seccion.id}${actual}`} dangerouslySetInnerHTML={{ __html: c.partes[actual]!.html }} />
    </article>
  )
}

function Menu({ ref, entrar, lab, letra, ponerLetra }: { ref: RefObject<HTMLElement | null>; entrar: () => void; lab: Lab | null; letra: number; ponerLetra: (n: number) => void }) {
  return (
    <nav className="menu" aria-label="Contenido" ref={ref}
      onClick={(ev) => { if ((ev.target as Element).closest('a[href*="/labs/"]')) entrar() }}>
      <ul>
        <li><NavLink to="/" end>Inicio</NavLink></li>
        {grupos.map((g) => (
          <li key={g.titulo}>
            {/* Con un lab abierto queda desplegado solo su grupo: así el menú cabe en pantallas bajas. */}
            <details className="grupo" open={!lab || g.labs.includes(lab)}>
              <summary>{g.titulo}</summary>
              <ul>
                {g.labs.map((l) => (
                  <li key={l.id}>
                    <Link to={rutaDe(l.id)} className="menu-lab" data-abierto={l === lab}>{l.titulo}</Link>
                    {l === lab && (
                      <ul className="menu-secciones">{secciones.map((s) => <li key={s.id}><NavLink to={rutaDe(l.id, s.id)}>{s.nombre}</NavLink></li>)}</ul>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
      <div className="letra" role="group" aria-label="Tamaño de letra">
        Letra
        <button aria-label="Achicar la letra" disabled={letra === 0} onClick={() => ponerLetra(letra - 1)}>A-</button>
        <button aria-label="Agrandar la letra" disabled={letra === LETRAS.length - 1} onClick={() => ponerLetra(letra + 1)}>A+</button>
      </div>
    </nav>
  )
}

const primera = (lab: Lab): Seleccion => ({ archivo: lab.archivos[0]!.nombre, bloque: 0 })

function guardado(clave: string, defecto: number, max: number) {
  const n = Number(localStorage.getItem(clave) ?? NaN)
  return Number.isInteger(n) && n >= 0 && n <= max ? n : defecto
}

function App() {
  const { pathname } = useLocation()
  const navegar = useNavigate()
  const { lab, seccion, parte, existe } = leerRuta(pathname)
  const pagina = useRef<HTMLElement>(null)
  const menu = useRef<HTMLElement>(null)

  const [efecto, setEfecto] = useState(() => localStorage.getItem('crt') !== 'off')
  const [brillo, setBrillo] = useState(() => guardado('brillo', 6, BRILLO_MAX) || 6)
  const [letra, setLetra] = useState(() => guardado('letra', 1, LETRAS.length - 1))
  const [encendido, setEncendido] = useState(true)
  const [manual, setManual] = useState(false)
  const antes = useRef<Element | null>(null)
  const alternarManual = () => {
    // Con la pantalla apagada no se vería: el botón también la enciende.
    if (!encendido) setEncendido(true)
    if (!manual) antes.current = document.activeElement
    setManual(!manual || !encendido)
  }
  const teclaManual = useRef(alternarManual)
  useEffect(() => { teclaManual.current = alternarManual })
  useEffect(() => {
    if (!manual) return void (antes.current as HTMLElement | null)?.focus({ preventScroll: true })
  }, [manual])
  useEffect(() => {
    const alTeclear = (ev: KeyboardEvent) => {
      if (ev.key !== 'F1' && !(ev.key === 'Escape' && manual && encendido)) return
      ev.preventDefault()
      teclaManual.current()
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [manual, encendido])
  const [selecciones, setSelecciones] = useState<Record<string, Seleccion>>({})
  const seleccion = lab && (selecciones[lab.id] ?? primera(lab))

  const [d, enviarD] = useReducer(D.reducir, null, D.inicial)
  const [ds, enviarDS] = useReducer(DS.reducir, null, DS.inicial)
  const [o, enviarO] = useReducer(O.reducir, null, O.inicial)
  const [ing, enviarI] = useReducer(I.reducir, null, I.inicial)
  const [cicd, enviarC] = useReducer(C.reducir, null, C.inicial)
  useReloj(C.terminado(cicd) || lab?.id !== 'cicd' || seccion?.id !== 'simulador', useCallback(() => enviarC({ tipo: 'paso' }), []))
  const [colas, enviarQ] = useReducer(Q.reducir, null, Q.inicial)
  useReloj(Q.quieto(colas) || lab?.id !== 'colas' || seccion?.id !== 'simulador', useCallback(() => enviarQ({ tipo: 'paso' }), []))
  const [ss, enviarSS] = useReducer(SS.reducir, null, SS.inicial)
  useReloj(SS.estable(ss) || lab?.id !== 'statefulset' || seccion?.id !== 'simulador', useCallback(() => enviarSS({ tipo: 'paso' }), []))
  const [sg, enviarSG] = useReducer(SG.reducir, null, SG.inicial)
  const [auto, enviarA] = useReducer(A.reducir, null, A.inicial)
  useReloj(lab?.id !== 'autoescalado' || seccion?.id !== 'simulador', useCallback(() => enviarA({ tipo: 'paso' }), []))
  const [gitops, enviarG] = useReducer(G.reducir, null, G.inicial)
  useReloj(G.quieto(gitops) || lab?.id !== 'gitops' || seccion?.id !== 'simulador', useCallback(() => enviarG({ tipo: 'paso' }), []))
  const [diagnostico, enviarDG] = useReducer(DG.reducir, undefined, () => DG.inicial())
  const [helm, enviarH] = useReducer(H.reducir, null, H.inicial)
  const [terraform, enviarTF] = useReducer(TF.reducir, null, TF.inicial)
  const [api, enviarAP] = useReducer(AP.reducir, null, AP.inicial)
  const [trazas, enviarTZ] = useReducer(TZ.reducir, null, TZ.inicial)
  const [recuperacion, enviarRE] = useReducer(RE.reducir, null, RE.inicial)
  // Prometheus consulta sin parar, así que este reloj solo corre mientras se mira.
  useReloj(o.pausa || lab?.id !== 'observabilidad' || seccion?.id !== 'simulador', useCallback(() => enviarO({ tipo: 'paso' }), []))
  useReloj(D.estable(d), useCallback(() => enviarD({ tipo: 'paso' }), []))
  useReloj(DS.estable(ds), useCallback(() => enviarDS({ tipo: 'paso' }), []))

  useEffect(() => { localStorage.setItem('crt', efecto ? 'on' : 'off') }, [efecto])
  useEffect(() => { localStorage.setItem('brillo', String(brillo)) }, [brillo])
  useLayoutEffect(() => {
    localStorage.setItem('letra', String(letra))
    document.documentElement.style.setProperty('--letra', String(LETRAS[letra]))
  }, [letra])
  useEffect(() => {
    document.title = lab && seccion ? `${seccion.nombre}, ${lab.titulo} | Bitácora` : 'Bitácora'
  }, [lab, seccion])
  useLayoutEffect(() => { pagina.current?.scrollTo(0, 0) }, [pathname])

  const elegir = (s: Seleccion) => { if (lab) setSelecciones((x) => ({ ...x, [lab.id]: s })) }
  const irA = (id: IdSeccion, n = 0) => { if (lab && rutaDe(lab.id, id, n) !== pathname) navegar(rutaDe(lab.id, id, n)) }
  useFlechas({
    menu, pagina, activo: encendido && !manual, seccion: seccion?.id ?? null,
    alLado: (paso) => {
      const s = seccion && seccionAlLado(seccion, paso)
      if (s) irA(s)
      return !!s
    },
    moverBloque: (paso) => {
      const s = lab && seleccion && bloqueAlLado(lab, seleccion, paso)
      if (s) elegir(s)
    },
  })
  const sigue = seccion && secciones[secciones.indexOf(seccion) + 1]
  const enlace = lab && sigue && <p className="sigue">Sigue con: <Link to={rutaDe(lab.id, sigue.id)}>{sigue.nombre}</Link></p>

  return (
    <div className="monitor" data-efecto={efecto}>
      {/* Recorte con los bordes abombados del tubo. */}
      <svg className="recorte" aria-hidden="true"><clipPath id="tubo" clipPathUnits="objectBoundingBox">
        <path d="M.03 .012Q.5 -.004 .97 .012Q.989 .013 .991 .035Q1.003 .5 .991 .965Q.989 .987 .97 .988Q.5 1.004 .03 .988Q.011 .987 .009 .965Q-.003 .5 .009 .035Q.011 .013 .03 .012Z" />
      </clipPath></svg>
      <div className="hueco" data-encendido={encendido}><div className="sombra" aria-hidden="true"><i /></div><div className="goma">
      <div className="tubo" data-encendido={encendido} inert={!encendido} style={{ filter: `brightness(${0.52 + brillo * 0.08})` }}>
        <div className="contenido" inert={manual}>
        <Menu ref={menu} entrar={() => pagina.current?.focus({ preventScroll: true })} lab={lab} letra={letra} ponerLetra={setLetra} />

        <main className="pagina" ref={pagina} tabIndex={-1} data-fija={seccion?.id === 'codigo'}>
          {lab && seccion && seleccion ? (
            <>
              {seccion.id === 'simulador' && (
                lab.id === 'daemonset' ? <VistaDaemonSet e={ds} enviar={enviarDS} />
                : lab.id === 'observabilidad' ? <VistaObservabilidad e={o} enviar={enviarO} />
                : lab.id === 'ingress' ? <VistaIngress e={ing} enviar={enviarI} />
                : lab.id === 'cicd' ? <VistaCicd e={cicd} enviar={enviarC} />
                : lab.id === 'colas' ? <VistaColas e={colas} enviar={enviarQ} />
                : lab.id === 'statefulset' ? <VistaStatefulSet e={ss} enviar={enviarSS} />
                : lab.id === 'seguridad' ? <VistaSeguridad e={sg} enviar={enviarSG} />
                : lab.id === 'autoescalado' ? <VistaAutoescalado e={auto} enviar={enviarA} />
                : lab.id === 'gitops' ? <VistaGitops e={gitops} enviar={enviarG} />
                : lab.id === 'diagnostico' ? <VistaDiagnostico e={diagnostico} enviar={enviarDG} />
                : lab.id === 'helm' ? <VistaHelm e={helm} enviar={enviarH} />
                : lab.id === 'terraform' ? <VistaTerraform e={terraform} enviar={enviarTF} />
                : lab.id === 'api' ? <VistaApi e={api} enviar={enviarAP} />
                : lab.id === 'trazas' ? <VistaTrazas e={trazas} enviar={enviarTZ} />
                : lab.id === 'recuperacion' ? <VistaRecuperacion e={recuperacion} enviar={enviarRE} />
                : <VistaDeployment e={d} enviar={enviarD} />)}
              {seccion.id === 'codigo' && <Codigo key={lab.id} lab={lab} seleccion={seleccion} elegir={elegir} pie={enlace} />}
              {seccion.guia && <Guia lab={lab} seccion={seccion} parte={parte} />}
              {seccion.id !== 'codigo' && enlace}
            </>
          ) : existe ? <Inicio /> : (
            <div><h1>Esta página no existe</h1><p><Link to="/">Ver todos los labs</Link></p></div>
          )}
        </main>

        <Terminal contexto={{
          lab, seccion: seccion?.id ?? null, seleccion, efecto, brillo,
          deployment: { e: d, enviar: enviarD },
          daemonset: { e: ds, enviar: enviarDS },
          observabilidad: { e: o, enviar: enviarO },
          ingress: { e: ing, enviar: enviarI },
          cicd: { e: cicd, enviar: enviarC },
          colas: { e: colas, enviar: enviarQ },
          statefulset: { e: ss, enviar: enviarSS },
          seguridad: { e: sg, enviar: enviarSG },
          autoescalado: { e: auto, enviar: enviarA },
          gitops: { e: gitops, enviar: enviarG },
          diagnostico: { e: diagnostico, enviar: enviarDG },
          helm: { e: helm, enviar: enviarH },
          terraform: { e: terraform, enviar: enviarTF },
          api: { e: api, enviar: enviarAP },
          trazas: { e: trazas, enviar: enviarTZ },
          recuperacion: { e: recuperacion, enviar: enviarRE },
          abrir: (id, s) => navegar(id ? rutaDe(id, s) : '/'),
          irA,
          elegir: (s) => { elegir(s); irA('codigo') },
          ponerEfecto: setEfecto,
          ponerBrillo: setBrillo,
          letra: letra + 1, letraMax: LETRAS.length, ponerLetra: (n) => setLetra(n - 1),
        }} />
        </div>
        {manual && <Manual cerrar={alternarManual} />}
      </div>
      </div></div>
      <Controles {...{ encendido, efecto, brillo }} ponerEncendido={setEncendido} ponerEfecto={setEfecto} ponerBrillo={setBrillo} manual={manual && encendido} alternarManual={alternarManual} />
    </div>
  )
}

// Sin transiciones: si la página nueva se dibuja después, una flecha rápida cae en la anterior.
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter basename={import.meta.env.BASE_URL} useTransitions={false}><App /></BrowserRouter></StrictMode>)
