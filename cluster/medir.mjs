#!/usr/bin/env node
// Lab de Respaldo y recuperación: compara lo que el cajero anotó afuera con lo que hay en la base.
import { spawnSync } from 'node:child_process'
const kubectl = (...args) => {
  const r = spawnSync('kubectl', ['--context', 'k3d-bitacora', '-n', 'banco', ...args], { encoding: 'utf8', maxBuffer: 256 << 20 })
  if (r.status !== 0) { console.error(r.stderr.trim()); process.exit(1) }
  return r.stdout.trim().split('\n').filter(Boolean)
}
const minutos = Number(process.argv[2]) || 5
const anotado = kubectl('logs', 'deployment/cajero', '--timestamps', `--since=${minutos}m`).map((l) => l.split(' ')).map(([t, que, numero]) => ({ t: Date.parse(t), ok: que === 'ok', numero }))
const enLaBase = new Set(kubectl('exec', 'postgres-0', '-c', 'postgres', '--', 'psql', '-U', 'banco', '-qtAc', 'select numero from movimientos'))
const hora = (t) => new Date(t).toISOString().slice(11, 19)
// Las caídas: desde el último "ok" hasta que vuelve otro.
const caidas = []
for (const [i, m] of anotado.entries()) {
  if (m.ok) continue
  if (!i || anotado[i - 1].ok) caidas.push({ desde: anotado[i - 1]?.t ?? m.t, hasta: null })
  if (anotado[i + 1]?.ok) caidas.at(-1).hasta = anotado[i + 1].t
}
const ultima = caidas.at(-1)
if (!ultima) { console.log(`Ninguna caída en los últimos ${minutos} minutos.`); process.exit() }
// Lo perdido antes de la caída anterior ya se contó entonces.
const desde = caidas.at(-2)?.hasta ?? 0
const perdidos = anotado.filter((m) => m.ok && m.t >= desde && !enLaBase.has(m.numero))
console.log(`Última caída, en UTC: ${hora(ultima.desde)}`)
console.log(`Sin servicio (RTO):   ${ultima.hasta ? `${Math.round((ultima.hasta - ultima.desde) / 1000)} s` : 'todavía caído'}`)
console.log(perdidos.length
  ? `Perdidos (RPO):       ${perdidos.length} movimientos confirmados, de ${hora(perdidos[0].t)} a ${hora(perdidos.at(-1).t)}: ${Math.round((perdidos.at(-1).t - perdidos[0].t) / 1000)} s`
  : 'Perdidos (RPO):       ninguno')
