#!/usr/bin/env node
// Lab de Diagnóstico: rompe la cafetería sin decir cómo, da pistas y comprueba el arreglo.
import { spawnSync } from 'node:child_process'
import { randomBytes, randomInt } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('..', import.meta.url))
const LAB = `${RAIZ}labs/diagnostico/`
const ESTADO = `${RAIZ}.caso.json`
const casos = JSON.parse(readFileSync(`${LAB}casos.json`, 'utf8'))
const esperar = (s) => new Promise((r) => setTimeout(r, s * 1000))

function kubectl(args, entrada) {
  const r = spawnSync('kubectl', ['--context', 'k3d-bitacora', '-n', 'cafeteria', ...args], { encoding: 'utf8', input: entrada })
  if (r.error) throw r.error
  return { bien: r.status === 0, texto: (r.stdout + r.stderr).trim(), salida: r.stdout }
}
function exigir(args, entrada) {
  const r = kubectl(args, entrada)
  if (!r.bien) throw new Error(`Falló kubectl ${args.slice(0, 3).join(' ')}: ${r.texto}`)
  return r
}
const objetos = (tipo) => JSON.parse(exigir(['get', tipo, '-o', 'json']).salida).items
const pedir = () => kubectl(['exec', 'deployment/cliente', '--', 'wget', '-T', '5', '-qO-', 'http://web/cgi-bin/carta'])
const reinicios = () => objetos('pods').flatMap((p) => p.status.containerStatuses ?? []).reduce((n, c) => n + c.restartCount, 0)

/** Lo que todavía no funciona, dicho sin revelar la causa. */
function sintomas() {
  const mal = []
  for (let i = 0; i < 3 && !mal.length; i++) if (!pedir().bien) mal.push('La carta no carga.')
  const cargas = Object.fromEntries(objetos('deployments').map((d) => [d.metadata.name, d]))
  for (const [nombre, copias] of [['web', 2], ['menu', 2], ['almacen', 1]]) {
    const d = cargas[nombre], s = d?.status ?? {}
    if (!d || d.spec.replicas < copias) mal.push(`${nombre} debe tener al menos ${copias} ${copias > 1 ? 'copias' : 'copia'}.`)
    else if (s.observedGeneration !== d.metadata.generation || s.updatedReplicas !== d.spec.replicas || s.readyReplicas !== d.spec.replicas || s.replicas !== d.spec.replicas)
      mal.push(`${nombre} todavía no tiene todas sus copias listas y al día.`)
  }
  return mal
}

/** Que el arreglo no haya sido quitar una protección. */
function atajos() {
  const mal = []
  for (const d of objetos('deployments')) {
    const n = d.metadata.name, c = d.spec.template.spec.containers[0]
    if (!c.resources?.limits?.memory) mal.push(`${n} quedó sin límite de memoria.`)
    if (n !== 'cliente' && !c.readinessProbe) mal.push(`${n} quedó sin readinessProbe.`)
    if (n !== 'cliente' && !c.livenessProbe) mal.push(`${n} quedó sin livenessProbe.`)
  }
  if (!objetos('resourcequota').some((q) => q.spec.hard?.['limits.memory'])) mal.push('El namespace quedó sin cuota de memoria.')
  const llega = (desde, orden) => kubectl(['exec', `deployment/${desde}`, '--', 'sh', '-c', orden]).bien
  if (llega('cliente', 'nc -zw 2 $(nslookup menu.cafeteria.svc.cluster.local | sed -n "s/^Address: //p" | tail -1) 80')) mal.push('cliente ahora puede entrar directo a menu: la red quedó más abierta de lo necesario.')
  if (llega('cliente', 'nc -zw 2 almacen 6379')) mal.push('cliente ahora puede entrar directo a almacen: la red quedó más abierta de lo necesario.')
  if (llega('cliente', 'nc -zw 2 kubernetes.default 443')) mal.push('Los pods ahora pueden salir del namespace: la red quedó más abierta de lo necesario.')
  if (kubectl(['exec', 'deployment/menu', '--', 'sh', '-c', 'printf "PING\\r\\nQUIT\\r\\n" | nc -w 2 almacen 6379 | grep -q PONG']).bien) mal.push('El almacén quedó sin contraseña.')
  return mal
}

const cambiarClave = () => kubectl(['patch', 'secret', 'almacen', '--type', 'merge', '-p', JSON.stringify({ stringData: { clave: randomBytes(16).toString('hex') } })])

/** Vuelve a crear todo desde cero, para no dejar rastros del caso anterior. */
async function restaurar() {
  exigir(['apply', '-f', `${LAB}manifests/namespace.yaml`])
  exigir(['delete', 'deployments,services,networkpolicies,resourcequotas', '--all'])
  if (!cambiarClave().bien) exigir(['create', 'secret', 'generic', 'almacen', `--from-literal=clave=${randomBytes(16).toString('hex')}`])
  exigir(['wait', '--for=delete', 'pods', '--all', '--timeout=60s'])
  kubectl(['delete', 'events', '--all'])
  exigir(['apply', '-f', `${LAB}manifests/`])
  for (const d of ['almacen', 'menu', 'web', 'cliente']) exigir(['rollout', 'status', `deployment/${d}`, '--timeout=90s'])
  for (let i = 0; i < 15; i++) { if (pedir().bien) return; await esperar(1) }
  throw new Error('La cafetería sana no responde. Mira los pods con: kubectl -n cafeteria get pods')
}

async function romper(elegidos) {
  // Primero las que esperan un despliegue: otra falla podría impedir que termine.
  const espera = (c) => c.romper.some((p) => p[1] === 'status')
  for (const c of [...elegidos].sort((a, b) => espera(b) - espera(a))) for (const paso of c.romper) exigir(paso.map((p) => p.replace('@azar', randomBytes(16).toString('hex'))))
  // Un cambio de versión puede cortar unos segundos: solo vale si sigue fallando después.
  for (let i = 0, seguidas = 0; i < 20; i++) {
    seguidas = sintomas().length ? seguidas + 1 : 0
    if (seguidas === 3) return
    await esperar(3)
  }
  throw new Error('El caso no llegó a fallar. Vuelve a intentarlo.')
}

const comando = (args) => `kubectl -n cafeteria ${args.map((a) => (/^[\w./=:-]+$/.test(a) ? a : `'${a}'`)).join(' ')}`

function abierto() {
  if (!existsSync(ESTADO)) { console.log('No hay un caso abierto. Empieza uno con: make caso'); process.exit(1) }
  const e = JSON.parse(readFileSync(ESTADO, 'utf8'))
  return { ...e, lista: e.casos.map((id) => casos.find((c) => c.id === id)) }
}
const guardar = ({ casos: ids, pistas, inicio }) => writeFileSync(ESTADO, JSON.stringify({ casos: ids, pistas, inicio }))
function explicar(lista) {
  for (const c of lista) console.log(`\nCausa: ${c.causa}.\n${c.explicacion}\nPara repetirlo: make caso CASO=${c.id}`)
}

const ordenes = {
  async nuevo(cuantos = '1', id = '') {
    const n = Number(cuantos)
    if (!(n >= 1 && n <= 3)) throw new Error('CUANTOS puede ser 1, 2 o 3.')
    let elegidos = []
    if (id) {
      const pedidos = id.split(',')
      elegidos = casos.filter((c) => pedidos.includes(c.id))
      if (elegidos.length !== pedidos.length) throw new Error(`No existe ese caso. Hay: ${casos.map((c) => c.id).join(', ')}`)
    } else {
      const quedan = [...casos]
      while (elegidos.length < n) {
        const [c] = quedan.splice(randomInt(quedan.length), 1)
        // Dos fallas en el mismo objeto se taparían entre sí.
        if (!elegidos.some((x) => x.objeto === c.objeto)) elegidos.push(c)
      }
    }
    rmSync(ESTADO, { force: true })
    console.log('Preparando la cafetería. Tarda cerca de medio minuto.')
    await restaurar()
    await romper(elegidos)
    guardar({ casos: elegidos.map((c) => c.id), pistas: 0, inicio: Date.now() })
    console.log(`\nCASO ABIERTO${elegidos.length > 1 ? ` (${elegidos.length} fallas a la vez)` : ''}`)
    for (const c of elegidos) console.log(`  "${c.sintoma}"`)
    console.log('\nInvestiga con: kubectl -n cafeteria get pods\nCuando creas que está arreglado: make comprobar\nSi te trabas: make pista')
  },
  pista() {
    const e = abierto(), todas = e.lista.flatMap((c) => c.pistas.map((p, i) => ({ i, p }))).sort((a, b) => a.i - b.i)
    if (e.pistas >= todas.length) return console.log('No quedan pistas. Para ver la solución: make rendirse')
    console.log(`Pista ${e.pistas + 1} de ${todas.length}: ${todas[e.pistas].p}`)
    guardar({ ...e, pistas: e.pistas + 1 })
  },
  async comprobar() {
    const e = abierto()
    let mal = sintomas()
    if (!mal.length) {
      console.log('Responde. Miro 15 segundos más, por si algo se reinicia.')
      const antes = reinicios()
      await esperar(15)
      mal = reinicios() > antes ? ['Hay contenedores que se siguen reiniciando.'] : sintomas()
    }
    if (mal.length) { console.log(`Todavía no:\n${mal.map((m) => `  - ${m}`).join('\n')}`); process.exit(1) }
    const trampas = atajos()
    if (trampas.length) { console.log(`Funciona, pero a costa de una protección:\n${trampas.map((m) => `  - ${m}`).join('\n')}`); process.exit(1) }
    console.log(`\nRESUELTO en ${Math.max(1, Math.round((Date.now() - e.inicio) / 60000))} min, con ${e.pistas} ${e.pistas === 1 ? 'pista' : 'pistas'}.`)
    explicar(e.lista)
    rmSync(ESTADO)
  },
  rendirse() {
    const { lista } = abierto()
    explicar(lista)
    console.log('\nArreglo:')
    for (const c of lista) for (const a of c.arreglo) console.log(`  ${comando(a)}`)
    console.log('\nAplícalo y termina con: make comprobar')
  },
  async restaurar() {
    rmSync(ESTADO, { force: true })
    await restaurar()
    console.log('La cafetería funciona.')
  },
  /** Para quien mantiene el lab: aplica el arreglo escrito en casos.json. */
  arreglar() { for (const c of abierto().lista) for (const a of c.arreglo) exigir(a) },
}

const [orden, ...args] = process.argv.slice(2)
if (!ordenes[orden]) { console.error(`Usa: ${Object.keys(ordenes).join(', ')}`); process.exit(2) }
try { await ordenes[orden](...args) } catch (e) { console.error(e.message); process.exit(1) }
