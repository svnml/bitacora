import { secciones, type IdSeccion } from '../secciones'
import { bloquesDe, grupos, labs, type Lab } from '../labs'
import type { Seleccion } from '../Codigo'
import { BRILLO_MAX } from '../Controles'
import type { Accion as AccionDS, Estado as EstadoDS } from '../simuladores/daemonset'
import * as DS from '../simuladores/daemonset'
import type { Accion as AccionD, Estado as EstadoD } from '../simuladores/deployment'
import * as D from '../simuladores/deployment'
import type { Accion as AccionO, Estado as EstadoO } from '../simuladores/observabilidad'
import * as O from '../simuladores/observabilidad'
import type { Accion as AccionI, Estado as EstadoI } from '../simuladores/ingress'
import * as I from '../simuladores/ingress'
import type { Accion as AccionC, Estado as EstadoC } from '../simuladores/cicd'
import * as C from '../simuladores/cicd'
import type { Accion as AccionQ, Estado as EstadoQ } from '../simuladores/colas'
import * as Q from '../simuladores/colas'
import * as SS from '../simuladores/statefulset'
import * as SG from '../simuladores/seguridad'
import * as A from '../simuladores/autoescalado'
import * as G from '../simuladores/gitops'
import * as DG from '../simuladores/diagnostico'
import * as H from '../simuladores/helm'
import * as TF from '../simuladores/terraform'
import * as AP from '../simuladores/api'
import * as TZ from '../simuladores/trazas'
import * as RE from '../simuladores/recuperacion'
import type { Mando } from '../simuladores/mando'
import type { Fase } from '../simuladores/comun'

/** Todo lo que la terminal puede ver o cambiar de la app. */
export type Contexto = {
  lab: Lab | null
  seccion: IdSeccion | null
  seleccion: Seleccion | null
  deployment: { e: EstadoD; enviar: (a: AccionD) => void }
  daemonset: { e: EstadoDS; enviar: (a: AccionDS) => void }
  observabilidad: { e: EstadoO; enviar: (a: AccionO) => void }
  ingress: { e: EstadoI; enviar: (a: AccionI) => void }
  cicd: { e: EstadoC; enviar: (a: AccionC) => void }
  colas: { e: EstadoQ; enviar: (a: AccionQ) => void }
  statefulset: { e: SS.Estado; enviar: (a: SS.Accion) => void }
  seguridad: { e: SG.Estado; enviar: (a: SG.Accion) => void }
  autoescalado: { e: A.Estado; enviar: (a: A.Accion) => void }
  gitops: { e: G.Estado; enviar: (a: G.Accion) => void }
  diagnostico: { e: DG.Estado; enviar: (a: DG.Accion) => void }
  helm: { e: H.Estado; enviar: (a: H.Accion) => void }
  terraform: { e: TF.Estado; enviar: (a: TF.Accion) => void }
  api: { e: AP.Estado; enviar: (a: AP.Accion) => void }
  trazas: { e: TZ.Estado; enviar: (a: TZ.Accion) => void }
  recuperacion: { e: RE.Estado; enviar: (a: RE.Accion) => void }
  efecto: boolean
  brillo: number
  letra: number
  letraMax: number
  abrir: (id: string | null, seccion?: IdSeccion) => void
  irA: (seccion: IdSeccion, parte?: number) => void
  elegir: (s: Seleccion) => void
  ponerEfecto: (si: boolean) => void
  ponerBrillo: (n: number) => void
  ponerLetra: (n: number) => void
  limpiar: () => void
}

const AYUDA = [
  'ls                  lista los labs, o las secciones del lab abierto',
  'cd deployment       abre un lab; "cd .." vuelve al inicio',
  'ir preguntas        cambia de sección; "ir romper 3" abre la falla 3',
  'cat service.yaml    muestra un archivo',
  'explica replicas    explica un campo o una función',
  'sig, ant            bloque siguiente o anterior',
  'kubectl get pods    maneja el simulador (escribe "kubectl")',
  'publicar            publica una versión; "publicar rota", una con fallas',
  'consulta up         consulta a Prometheus (en Observabilidad)',
  'fallar agent-0      provoca una falla; "volver agent-0" la arregla',
  'curl https://...    sigue una petición (en Ingress)',
  'enviar defectuoso   manda un mensaje (en Colas); también: caer, devolver',
  'escribir servicio   agrega una fila (en StatefulSet)',
  'probar panel api    prueba un acceso (en Permisos y red)',
  'carga 3             cambia la carga (en Autoescalado)',
  'commit version      sube un cambio (en GitOps); también: revertir, sincronizar',
  'caso                abre otro caso (en Diagnóstico); también: pista, responder 2',
  'helm upgrade ...    actualiza la release (en Helm); también: helm history, cortar',
  'terraform plan      compara código y clúster (en Terraform); también: editar, mano',
  'hasta 15:29         vuelve la base a esa hora (en Recuperación); también: estrategia, desastre, copias',
  'traza 2             abre otra traza (en Logs y trazas); también: tramo, causa',
  'avanzar ana         ejecuta su próximo paso (en API en Go); también: reintentar',
  'correr main         ejecuta el pipeline (en CI/CD); también: correr pr',
  'crt off             apaga los píxeles; "crt on" los enciende',
  'brillo 8            ajusta el brillo, de 1 a 10',
  'letra +             agranda la letra; "letra -" la achica',
  'limpiar             borra la terminal',
  'Tab completa. Flecha arriba repite comandos anteriores. Escape sale de la terminal.',
  'Fuera de la terminal:',
  'arriba, abajo       recorren el menú, el texto, los bloques de código o los botones',
  'izquierda, derecha  cambian de sección; sobre una falla o un botón, pasan al de al lado; en el menú, suben y bajan',
  'Ctrl, Alt           eligen el menú o el lab; también junto con una flecha',
  'Enter, Escape       abre o aprieta lo marcado; vuelve al menú',
  'F1                  abre la guía de la app, igual que el botón ? del monitor',
]

export const normal = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const campo = (ruta: string) => ruta.replace(/^[A-Z]\w+\//, '').split('.').filter((p) => !/^\d+$/.test(p)).at(-1)!.split(' ').at(-1)!
const SIN_LAB = ['Primero abre un lab, por ejemplo: cd deployment']

function tabla(filas: string[][]): string[] {
  const anchos = filas[0]!.map((_, i) => Math.max(...filas.map((f) => f[i]!.length)))
  return filas.map((f) => f.map((c, i) => c.padEnd(anchos[i]!)).join('   ').trimEnd())
}

const estadoPod: Record<Fase, [string, string]> = {
  lista: ['1/1', 'Running'], iniciando: ['0/1', 'Running'], fallando: ['0/1', 'Running'], terminando: ['1/1', 'Terminating'],
}

const SIN_PODS: Record<string, string[]> = {
  observabilidad: ['Este simulador no usa pods. Prueba: consulta up, alertas, fallar agent-0'],
  ingress: ['Este simulador sigue peticiones. Prueba: curl https://bitacora.localhost, fallar pods'],
  colas: ['Este simulador usa mensajes. Prueba: enviar pedido, enviar defectuoso, estado'],
  cicd: ['Este simulador ejecuta un pipeline. Prueba: correr main, fallar pruebas'],
}

/** Los simuladores que definen sus propias órdenes, ya unidas al estado actual. */
function mandoDe(c: Contexto) {
  const unir = <E, X>(m: Mando<E, X>, { e, enviar }: { e: E; enviar: (a: X) => void }) => ({
    pista: m.pista,
    ordenes: Object.keys(m.ordenes),
    ejecutar: (orden: string, args: string[]) => m.ordenes[orden]?.(args, e, enviar) ?? [m.pista],
    opciones: (orden: string, previos: string[]) => m.opciones(orden, previos, e),
  })
  switch (c.lab?.id) {
    case 'statefulset': return unir(SS.mando, c.statefulset)
    case 'seguridad': return unir(SG.mando, c.seguridad)
    case 'autoescalado': return unir(A.mando, c.autoescalado)
    case 'gitops': return unir(G.mando, c.gitops)
    case 'diagnostico': return unir(DG.mando, c.diagnostico)
    case 'helm': return unir(H.mando, c.helm)
    case 'terraform': return unir(TF.mando, c.terraform)
    case 'api': return unir(AP.mando, c.api)
    case 'trazas': return unir(TZ.mando, c.trazas)
    case 'recuperacion': return unir(RE.mando, c.recuperacion)
    default: return null
  }
}
/** Órdenes que solo existen en un lab, para decir dónde usarlas. */
const PROPIAS: Record<string, string> = { escribir: 'statefulset', probar: 'seguridad', carga: 'autoescalado', commit: 'gitops', revertir: 'gitops', sincronizar: 'gitops', caso: 'diagnostico', pista: 'diagnostico', responder: 'diagnostico', helm: 'helm', cortar: 'helm', terraform: 'terraform', editar: 'terraform', mano: 'terraform', perder: 'terraform', avanzar: 'api', reintentar: 'api', traza: 'trazas', tramo: 'trazas', causa: 'trazas', estrategia: 'recuperacion', desastre: 'recuperacion', hasta: 'recuperacion', copias: 'recuperacion' }

function curl(args: string[], c: Contexto): string[] {
  if (c.lab?.id !== 'ingress') return ['curl es del lab de Ingress: cd ingress/simulador']
  const url = args.find((a) => !a.startsWith('-')) ?? ''
  const [, esquema = 'http', nombre] = /^(?:(https?):\/\/)?([^/:]+)/.exec(url) ?? []
  const host = I.HOSTS.find((h) => h === nombre)
  if (!host) return [`El simulador conoce estos nombres: ${I.HOSTS.join(', ')}. Ejemplo: curl https://${I.HOSTS[0]}`]
  const pedido = { esquema: esquema as I.Esquema, host }
  c.ingress.enviar({ tipo: 'pedir', ...pedido })
  c.irA('simulador')
  const r = I.recorrer({ ...c.ingress.e, ...pedido })
  return [...(r.confiable ? [] : ['Advertencia: el certificado no es de confianza.']), `${r.codigo} ${r.respuesta}`]
}

const ENVIOS = { pedido: 'normal', repetido: 'repetido', defectuoso: 'defectuoso' } as const

function cola(orden: string, texto: string, c: Contexto): string[] {
  if (c.lab?.id !== 'colas') return ['Ese comando es del lab de Colas: cd colas/simulador']
  const { e, enviar } = c.colas
  if (orden === 'estado') return [
    ...tabla([['cola', String(Q.en(e, 'cola').length)], ['en proceso', String(Q.en(e, 'proceso').length)], ['terminados', String(Q.en(e, 'hecho').length)], ['dlq', String(Q.en(e, 'dlq').length)]]),
    `Pedidos cobrados de más: ${Q.deMas(e)}`,
  ]
  if (orden === 'enviar') {
    const clase = ENVIOS[(normal(texto) || 'pedido') as keyof typeof ENVIOS]
    if (!clase) return [`Puedes enviar: ${Object.keys(ENVIOS).join(', ')}`]
    enviar({ tipo: 'enviar', clase })
  } else enviar({ tipo: orden === 'caer' ? 'caer' : 'devolver' })
  c.irA('simulador')
  return [{ enviar: 'Enviado.', caer: 'Los consumidores cayeron.', devolver: 'La DLQ se devuelve a la cola.' }[orden]!]
}

function correr(texto: string, c: Contexto): string[] {
  if (c.lab?.id !== 'cicd') return ['Ese comando es del lab de CI/CD: cd cicd/simulador']
  const evento = normal(texto) || c.cicd.e.evento
  if (evento !== 'pr' && evento !== 'main') return ['Usa: correr pr, correr main']
  c.cicd.enviar({ tipo: 'correr', evento })
  c.irA('simulador')
  return [evento === 'main' ? 'Push a main: prueba y publica.' : 'Pull request: prueba, sin publicar.']
}

function falla(id: string, activa: boolean, c: Contexto): string[] {
  if (c.lab?.id === 'cicd') {
    const f = C.FALLAS.find((x) => x.id === normal(id))
    if (!f) return [`Fallas: ${C.FALLAS.map((x) => x.id).join(', ')}`]
    c.cicd.enviar({ tipo: 'falla', id: f.id, activa })
    c.irA('simulador')
    return [`${f.nombre}: ${activa ? 'provocada' : 'arreglada'}`]
  }
  const f = I.FALLAS.find((x) => x.id === normal(id))
  if (!f) return [`Fallas: ${I.FALLAS.map((x) => x.id).join(', ')}`]
  c.ingress.enviar({ tipo: 'falla', id: f.id, activa })
  c.irA('simulador')
  return [`${f.nombre}: ${activa ? 'provocada' : 'arreglada'}`]
}

const CONSULTAS = ['up', 'up == 0', 'count(up)', 'probe_success', 'ALERTS']

function consultar(texto: string, c: Contexto): string[] {
  if (c.lab?.id !== 'observabilidad') return ['Las consultas son del lab de Observabilidad: cd observabilidad/simulador']
  const { e } = c.observabilidad
  const serie = (job: string, nombre: string, f = (_: O.Muestra) => true) => {
    const filas = e.objetivos.filter((o) => o.job === job && o.muestras.at(-1) !== null && f(o.muestras.at(-1)!))
      .map((o) => `${nombre}{${job === 'web' ? 'instance' : 'nodo'}="${o.nombre}"}  ${o.muestras.at(-1)}`)
    return filas.length ? filas : ['(sin resultados)']
  }
  switch (texto.replace(/\s+/g, '').toLowerCase()) {
    case 'up': return serie('nodos', 'up')
    case 'up==0': return serie('nodos', 'up', (m) => m === 0)
    // En PromQL, contar cero series no da 0: no da nada.
    case 'count(up)': return [O.contar(e) ? `{}  ${O.contar(e)}` : '(sin resultados)']
    case 'probe_success': return serie('web', 'probe_success')
    case 'alerts': {
      const filas = e.alertas.filter((a) => a.pasos).map((a) => `ALERTS{alertname="${a.nombre}", alertstate="${O.estadoDe(e, a) === 'activa' ? 'firing' : 'pending'}"}  1`)
      return filas.length ? filas : ['(sin resultados)']
    }
    default: return [`El simulador solo conoce estas consultas: ${CONSULTAS.join(' | ')}`]
  }
}

function cambiar(nombre: string, situacion: O.Situacion, c: Contexto): string[] {
  if (c.lab?.id === 'ingress' || c.lab?.id === 'cicd') return falla(nombre, situacion !== 'responde', c)
  if (c.lab?.id !== 'observabilidad') return ['Ese comando es de Observabilidad, Ingress y CI/CD. Abre uno, por ejemplo: cd ingress/simulador']
  const o = c.observabilidad.e.objetivos.find((x) => x.nombre === nombre)
  if (!o) return [`Objetivos: ${c.observabilidad.e.objetivos.map((x) => x.nombre).join(', ')}`]
  if (o.job === 'web' && situacion === 'ausente') return ['La web se vigila con una sonda: si desaparece, la sonda falla. Usa: fallar web']
  c.observabilidad.enviar({ tipo: 'cambiar', nombre, situacion })
  c.irA('simulador')
  return [`${nombre}: ${{ responde: 'vuelve a responder', falla: 'dejó de responder', ausente: 'desapareció' }[situacion]}`]
}

function kubectl(args: string[], c: Contexto): string[] {
  const sinPods = c.lab && SIN_PODS[c.lab.id]
  if (sinPods) return sinPods
  const [verbo, ...resto] = args
  if (!verbo) return [
    'Comandos del simulador:',
    'kubectl get pods | nodes | deployment | daemonset',
    'kubectl delete pod NOMBRE',
    'kubectl scale deployment web --replicas=5',
    'kubectl rollout undo deployment/web',
  ]
  if (!c.lab) return SIN_LAB
  const esDS = c.lab.id === 'daemonset'
  const d = c.deployment, ds = c.daemonset
  const pods = esDS
    ? ds.e.nodos.flatMap((n) => (n.pod ? [{ nombre: `ne-${n.pod.id}`, id: n.pod.id, fase: n.pod.fase, version: n.pod.version, nodo: n.nombre }] : []))
    : d.e.pods.map((p) => ({ nombre: `web-${p.id}`, id: p.id, fase: p.fase, version: p.version, nodo: '' }))

  if (verbo === 'get') {
    const que = resto[0] ?? ''
    if (/^(po|pods?)$/.test(que)) return pods.length ? tabla([
      ['NAME', 'READY', 'STATUS', 'VERSION', ...(esDS ? ['NODE'] : [])],
      ...pods.map((p) => [p.nombre, ...estadoPod[p.fase], `v${p.version}`, ...(esDS ? [p.nodo] : [])]),
    ]) : ['No resources found.']
    if (/^(no|nodes?)$/.test(que)) return esDS
      ? tabla([['NAME', 'STATUS', 'TAINTS'], ...ds.e.nodos.map((n) => [n.nombre, 'Ready', n.control ? 'NoSchedule' : '<none>'])])
      : ['Este simulador no muestra nodos. Prueba en el lab de DaemonSet.']
    if (/^(deploy|deployments?)$/.test(que)) return esDS ? ['No resources found.']
      : tabla([['NAME', 'READY', 'UP-TO-DATE'], ['web', `${D.listos(d.e).length}/${d.e.replicas}`, String(D.activos(d.e).filter((p) => p.version === d.e.version).length)]])
    if (/^(ds|daemonsets?)$/.test(que)) return esDS
      ? tabla([['NAME', 'DESIRED', 'READY'], ['node-exporter', String(DS.deseados(ds.e)), String(DS.listos(ds.e))]])
      : ['No resources found.']
    return ['Puedes pedir: pods, nodes, deployment o daemonset.']
  }

  if (verbo === 'delete') {
    const nombre = (resto[0] === 'pod' ? resto[1] : resto[0]?.replace(/^pod\//, '')) ?? ''
    const pod = pods.find((p) => p.nombre === nombre)
    if (!pod) return [nombre ? `No hay un pod "${nombre}". Mira los nombres con: kubectl get pods` : 'Falta el nombre: kubectl delete pod NOMBRE']
    const accion = { tipo: 'borrar', id: pod.id } as const
    esDS ? ds.enviar(accion) : d.enviar(accion)
    c.irA('simulador')
    return [`pod "${nombre}" deleted`]
  }

  if (verbo === 'scale') {
    if (esDS) return ['Un DaemonSet no se escala: tiene un pod por nodo. Agrega un nodo con el botón +.']
    const n = Number(/--replicas[= ](\d+)/.exec(args.join(' '))?.[1])
    if (!n || n > D.MAX_REPLICAS) return [`Indica entre 1 y ${D.MAX_REPLICAS}: kubectl scale deployment web --replicas=5`]
    d.enviar({ tipo: 'escalar', replicas: n })
    c.irA('simulador')
    return ['deployment.apps/web scaled']
  }

  if (verbo === 'rollout' && resto[0] === 'undo') {
    if (esDS) return ['El simulador de DaemonSet no guarda versiones. Usa: publicar']
    if (d.e.anterior === null) return ['No hay una versión anterior. Primero usa: publicar']
    d.enviar({ tipo: 'volver' })
    c.irA('simulador')
    return ['deployment.apps/web rolled back']
  }
  return ['El simulador no conoce ese comando. Escribe "kubectl" para ver los que sí.']
}

function explicar(texto: string, c: Contexto): string[] {
  if (!c.lab || !c.seleccion) return SIN_LAB
  if (!texto) return ['Indica un campo, por ejemplo: explica replicas']
  const buscado = normal(texto)
  // Primero el archivo abierto; dentro de cada uno, la coincidencia exacta.
  const archivos = [c.seleccion.archivo, ...c.lab.archivos.map((a) => a.nombre).filter((a) => a !== c.seleccion!.archivo)]
  for (const calza of [(r: string) => normal(campo(r)) === buscado, (r: string) => normal(r).includes(buscado)]) {
    for (const archivo of archivos) {
      const bloques = bloquesDe(c.lab, archivo)
      const bloque = bloques.findIndex((b) => calza(b.ruta))
      if (bloque !== -1) {
        c.elegir({ archivo, bloque })
        return [`${archivo}, línea ${bloques[bloque]!.rango.desde}: ${bloques[bloque]!.titulo}`]
      }
    }
  }
  return [`"${texto}" no tiene explicación en este lab. Usa Tab para ver los campos.`]
}

function mover(paso: number, c: Contexto): string[] {
  if (!c.lab || !c.seleccion) return SIN_LAB
  const { archivo } = c.seleccion
  const bloques = bloquesDe(c.lab, archivo)
  const bloque = c.seleccion.bloque + paso
  if (!bloques[bloque]) return [paso > 0 ? 'Ya estás en el último bloque.' : 'Ya estás en el primer bloque.']
  c.elegir({ archivo, bloque })
  return [`${bloque + 1} de ${bloques.length}: ${bloques[bloque]!.titulo}`]
}

const seccionDe = (texto?: string) =>
  texto ? secciones.find((s) => s.id.startsWith(normal(texto)) || normal(s.nombre).startsWith(normal(texto)))?.id : undefined

function abrir(destino: string, c: Contexto): string[] {
  const [id = '', sub] = normal(destino).replace(/^(~?\/)|\/$/g, '').split('/')
  if (['', '..', '~', 'inicio'].includes(id)) { c.abrir(null); return [] }
  const lab = labs.find((l, i) => l.id === id || String(i + 1) === id) ?? labs.find((l) => l.id.startsWith(id))
  if (!lab && c.lab && !sub && seccionDe(id)) { c.irA(seccionDe(id)!); return [] }
  if (!lab) return [`No existe el lab "${destino}". Hay: ${labs.map((l) => l.id).join(', ')}`]
  c.abrir(lab.id, seccionDe(sub))
  return []
}

export function ejecutar(linea: string, c: Contexto): string[] {
  const [orden = '', ...args] = linea.trim().split(/\s+/)
  const resto = args.join(' ')
  const nombre = normal(orden) === 'k' ? 'kubectl' : normal(orden)
  const mando = mandoDe(c)
  if (mando?.ordenes.includes(nombre)) {
    c.irA('simulador')
    return mando.ejecutar(nombre, args.map((a) => a.toLowerCase()))
  }
  if (PROPIAS[nombre]) return [`Ese comando es de otro lab: cd ${PROPIAS[nombre]}/simulador`]
  if (mando && ['kubectl', 'publicar', 'fallar', 'quitar', 'volver'].includes(nombre)) return [mando.pista]
  switch (normal(orden)) {
    case '': return []
    case 'ayuda': case 'help': case '?': return AYUDA
    case 'ls':
      return c.lab ? [`Secciones: ${secciones.map((s) => s.id).join('  ')}`, `Archivos:  ${c.lab.archivos.map((a) => a.nombre).join('  ')}`] : grupos.flatMap((g) => [g.titulo, ...g.labs.map((l) => `  ${String(labs.indexOf(l) + 1).padStart(2)}  ${l.id}`)])
    case 'cd': case 'abrir': return abrir(resto, c)
    case 'inicio': return abrir('', c)
    case 'ir': {
      if (!c.lab) return SIN_LAB
      const s = seccionDe(args[0])
      if (!s) return [`Puedes ir a: ${secciones.map((x) => x.id).join('  ')}`]
      const parte = Number(args[1] ?? 0)
      c.irA(s, Number.isInteger(parte) && parte > 0 ? parte : 0)
      return []
    }
    case 'cat': {
      if (!c.lab) return SIN_LAB
      const archivo = c.lab.archivos.find((a) => a.nombre === resto || a.nombre === `${resto}.yaml`)
      if (!archivo) return [`Archivos de este lab: ${c.lab.archivos.map((a) => a.nombre).join(', ')}`]
      c.elegir({ archivo: archivo.nombre, bloque: 0 })
      return []
    }
    case 'explica': case 'explain': return explicar(resto, c)
    case 'sig': case 'siguiente': return mover(1, c)
    case 'ant': case 'anterior': return mover(-1, c)
    case 'kubectl': case 'k': return kubectl(args, c)
    case 'enviar': case 'caer': case 'devolver': case 'estado': return cola(normal(orden), resto, c)
    case 'correr': return correr(resto, c)
    case 'curl': return curl(args, c)
    case 'consulta': return consultar(resto, c)
    case 'alertas': return consultar('ALERTS', c)
    case 'fallar': return cambiar(resto, 'falla', c)
    case 'quitar': return cambiar(resto, 'ausente', c)
    case 'volver': return cambiar(resto, 'responde', c)
    case 'publicar': {
      if (!c.lab) return SIN_LAB
      if (SIN_PODS[c.lab.id]) return SIN_PODS[c.lab.id]!
      const accion = { tipo: 'publicar', rota: normal(resto) === 'rota' } as const
      c.lab.id === 'daemonset' ? c.daemonset.enviar(accion) : c.deployment.enviar(accion)
      c.irA('simulador')
      return [accion.rota ? 'Publicaste una versión rota.' : 'Publicaste una versión nueva.']
    }
    case 'crt': {
      if (resto !== 'on' && resto !== 'off') return [`El efecto está ${c.efecto ? 'encendido' : 'apagado'}. Usa: crt on, crt off`]
      c.ponerEfecto(resto === 'on')
      return []
    }
    case 'brillo': {
      const n = Number(resto)
      if (!resto || !Number.isInteger(n) || n < 1 || n > BRILLO_MAX) return [`El brillo está en ${c.brillo}. Usa un número de 1 a ${BRILLO_MAX}, por ejemplo: brillo 8`]
      c.ponerBrillo(n)
      return []
    }
    case 'letra': {
      const n = resto === '+' ? c.letra + 1 : resto === '-' ? c.letra - 1 : Number(resto)
      if (resto === '+' && n > c.letraMax) return ['La letra ya está en su tamaño máximo.']
      if (resto === '-' && n < 1) return ['La letra ya está en su tamaño mínimo.']
      if (!resto || !Number.isInteger(n) || n < 1 || n > c.letraMax) return [`La letra está en ${c.letra}. Usa: letra +, letra -, o un número de 1 a ${c.letraMax}`]
      c.ponerLetra(n)
      return []
    }
    case 'limpiar': case 'clear': c.limpiar(); return []
    default: return [`No existe el comando "${orden}". Escribe "ayuda" para ver la lista.`]
  }
}

const COMANDOS = ['ayuda', 'ls', 'cd', 'ir', 'cat', 'explica', 'sig', 'ant', 'kubectl', 'publicar', 'consulta', 'alertas', 'fallar', 'quitar', 'volver', 'curl', 'correr', 'enviar', 'caer', 'devolver', 'estado', 'escribir', 'probar', 'carga', 'commit', 'revertir', 'sincronizar', 'caso', 'pista', 'responder', 'helm', 'cortar', 'terraform', 'editar', 'mano', 'perder', 'avanzar', 'reintentar', 'traza', 'tramo', 'causa', 'estrategia', 'desastre', 'hasta', 'copias', 'crt', 'brillo', 'letra', 'limpiar', 'inicio']

function opciones(previas: string[], c: Contexto): string[] {
  const [orden, ...args] = previas
  if (!orden) return COMANDOS
  const mando = mandoDe(c), propia = orden === 'k' ? 'kubectl' : orden
  if (mando?.ordenes.includes(propia)) return mando.opciones(propia, args)
  const kube = orden === 'kubectl' || orden === 'k'
  if (kube && args.length === 0) return ['get', 'delete', 'scale', 'rollout']
  if (kube && args[0] === 'get') return ['pods', 'nodes', 'deployment', 'daemonset']
  if (kube && args[0] === 'delete') return args[1] !== 'pod' ? ['pod'] : c.lab?.id === 'daemonset'
    ? c.daemonset.e.nodos.flatMap((n) => (n.pod ? [`ne-${n.pod.id}`] : [])) : c.deployment.e.pods.map((p) => `web-${p.id}`)
  if (kube && args[0] === 'scale') return [['deployment'], ['web'], ['--replicas=']][args.length - 1] ?? []
  if (kube && args[0] === 'rollout') return [['undo'], ['deployment/web']][args.length - 1] ?? []
  if (args.length) return []
  if (orden === 'cd' || orden === 'abrir') return [...labs.map((l) => l.id), '..']
  if (orden === 'cat') return c.lab?.archivos.map((a) => a.nombre) ?? []
  if (orden === 'explica') return [...new Set(c.lab?.anotaciones.map((a) => campo(a.ruta)))].sort()
  if (orden === 'ir') return secciones.map((s) => s.id)
  if (orden === 'crt') return ['on', 'off']
  if (orden === 'publicar') return ['rota']
  if (orden === 'consulta') return CONSULTAS
  if (orden === 'enviar') return Object.keys(ENVIOS)
  if (orden === 'correr') return ['pr', 'main']
  if (c.lab?.id === 'cicd' && ['fallar', 'volver'].includes(orden)) return C.FALLAS.map((f) => f.id)
  if (orden === 'curl') return I.HOSTS.map((h) => `https://${h}`)
  if (['fallar', 'quitar', 'volver'].includes(orden)) return c.lab?.id === 'ingress' ? I.FALLAS.map((f) => f.id) : c.observabilidad.e.objetivos.map((o) => o.nombre)
  return []
}

/** Completa la última palabra. Si hay varias opciones, avanza hasta donde coinciden y las devuelve. */
export function completar(linea: string, c: Contexto): { linea: string; opciones: string[] } {
  const partes = linea.trimStart().split(/\s+/)
  const ultima = partes.pop() ?? ''
  const posibles = opciones(partes, c).filter((o) => o.toLowerCase().startsWith(ultima.toLowerCase()))
  if (!posibles.length) return { linea, opciones: [] }
  let comun = posibles[0]!
  for (const p of posibles) while (!p.startsWith(comun)) comun = comun.slice(0, -1)
  const unica = posibles.length === 1
  const palabra = comun.length >= ultima.length ? comun : ultima
  return {
    linea: [...partes, palabra].join(' ') + (unica && !palabra.endsWith('=') ? ' ' : ''),
    opciones: unica ? [] : posibles,
  }
}
