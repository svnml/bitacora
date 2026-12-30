#!/usr/bin/env node
// Recorre todos los casos: rompe, graba lo que muestra kubectl, aplica el arreglo y exige que quede resuelto.
// Las salidas van al simulador de la web. Solo hace falta si cambias los casos o los manifiestos.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const RAIZ = fileURLToPath(new URL('..', import.meta.url))
const DESTINO = `${RAIZ}labs/diagnostico/salidas.json`
const casos = JSON.parse(readFileSync(`${RAIZ}labs/diagnostico/casos.json`, 'utf8'))
const correr = (programa, args) => spawnSync(programa, args, { encoding: 'utf8' })
const caso = (...args) => correr('node', [`${RAIZ}cluster/caso.mjs`, ...args])
const kubectl = (...args) => { const r = correr('kubectl', ['--context', 'k3d-bitacora', '-n', 'cafeteria', ...args]); return (r.stdout + r.stderr).trimEnd() }

/** De un describe largo, solo lo que ayuda a diagnosticar. */
function recortar(texto) {
  const fuera = /^(Namespace|Priority|Service Account|Annotations|QoS Class|Node-Selectors|Tolerations|Volumes|IPs|Controlled By|SeccompProfile|Start Time):/
  const dentro = /^ {4}(Container ID|Image ID|Host Port|Mounts):/
  const lineas = []
  let saltar = null
  for (const l of texto.split('\n')) {
    const sangria = l.search(/\S/)
    if (saltar !== null && sangria > saltar) continue
    saltar = fuera.test(l) || dentro.test(l) ? sangria : null
    if (saltar === null && l.trim()) lineas.push(l)
  }
  return lineas.join('\n')
}
function describirPod(nombre) {
  const pod = kubectl('get', 'pods', '-l', `app.kubernetes.io/name=${nombre}`, '-o', 'name').split('\n')[0]
  return pod.startsWith('pod/') ? recortar(kubectl('describe', pod)) : 'No resources found in cafeteria namespace.'
}
const ultimas = (t) => t.split('\n').filter((l) => !l.startsWith('Found ')).slice(-6).join('\n')

const consultas = {
  probar: () => kubectl('exec', 'deployment/cliente', '--', 'wget', '-T', '5', '-qO-', 'http://web/cgi-bin/carta'),
  pods: () => kubectl('get', 'pods'),
  deployments: () => kubectl('get', 'deployments'),
  services: () => kubectl('get', 'services', '-o', 'wide'),
  endpointslices: () => kubectl('get', 'endpointslices'),
  eventos: () => kubectl('get', 'events', '--sort-by=.lastTimestamp', '-o', 'custom-columns=TYPE:.type,REASON:.reason,OBJECT:.involvedObject.name,MESSAGE:.message').split('\n').filter((l, i) => !i || !/^Normal +(Pull|Created|Started|Scheduled|Killing|SuccessfulCreate|SuccessfulDelete)/.test(l)).slice(-10).join('\n'),
  red: () => kubectl('describe', 'networkpolicies').split('\n').filter((l) => l.trim() && !/^(Namespace|Created on|Labels|Annotations):/.test(l)).join('\n'),
  cuota: () => kubectl('describe', 'resourcequota'),
  config: () => kubectl('get', 'configmaps', 'web', 'menu', '-o', 'custom-columns=NAME:.metadata.name,DATA:.data'),
}
for (const p of ['web', 'menu', 'almacen']) {
  consultas[`describe-${p}`] = () => describirPod(p)
  consultas[`logs-${p}`] = () => ultimas(kubectl('logs', `deployment/${p}`, '--tail=6')) || '(sin logs)'
}

const salidas = existsSync(DESTINO) ? JSON.parse(readFileSync(DESTINO, 'utf8')) : {}
let mal = 0
for (const c of process.argv[2] ? casos.filter((x) => process.argv.slice(2).includes(x.id)) : casos) {
  const abrir = caso('nuevo', '1', c.id)
  await new Promise((r) => setTimeout(r, 25000))
  const roto = caso('comprobar')
  salidas[c.id] = Object.fromEntries(Object.entries(consultas).map(([id, f]) => [id, f()]))
  caso('arreglar')
  let fin
  for (let i = 0; i < 8; i++) { fin = caso('comprobar'); if (!fin.status) break; await new Promise((r) => setTimeout(r, 3000)) }
  const bien = !abrir.status && roto.status === 1 && !fin.status
  if (!bien) mal++
  console.log(`${bien ? 'ok ' : 'MAL'} ${c.id}${bien ? '' : `\n${abrir.stderr}${roto.stdout}${fin.stdout}${fin.stderr}`}`)
  writeFileSync(DESTINO, `${JSON.stringify(salidas, null, 1)}\n`)
}
process.exit(mal ? 1 : 0)
