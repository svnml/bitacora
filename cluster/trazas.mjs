#!/usr/bin/env node
// Lab de Logs y trazas: consulta Tempo y Loki desde la terminal, a través del clúster y sin abrir puertos.
import { spawnSync } from 'node:child_process'

const NO_ESTA = 'Esa traza no está. O todavía no llega, o nunca se guardó.'

function pedir(servicio, ruta) {
  const r = spawnSync('kubectl', ['--context', 'k3d-bitacora', 'get', '--raw', `/api/v1/namespaces/trazas/services/${servicio}/proxy${ruta}`], { encoding: 'utf8', maxBuffer: 64 << 20 })
  if (r.error) throw r.error
  if (r.status !== 0) throw new Error(/NotFound/.test(r.stderr) ? NO_ESTA : r.stderr.trim())
  return JSON.parse(r.stdout)
}
const ms = (nano) => Number(nano) / 1e6
const redondo = (n) => (n < 10 ? n.toFixed(1) : String(Math.round(n)))
// Tempo entrega los ids en base64; en los logs van en hexadecimal.
const hex = (id = '') => (/^[0-9a-f]{16}$/.test(id) ? id : Buffer.from(id, 'base64').toString('hex'))
const valor = (v = {}) => v.stringValue ?? v.intValue ?? v.boolValue ?? v.doubleValue

/** Dibuja la traza como cascada: cada tramo debajo de quien lo llamó, y su barra donde ocurrió. */
function traza(id) {
  const r = pedir('tempo:3200', `/api/v2/traces/${id}`)
  if (!r.trace?.resourceSpans) throw new Error(NO_ESTA)
  const tramos = r.trace.resourceSpans.flatMap((b) => {
    const servicio = valor(b.resource.attributes.find((a) => a.key === 'service.name')?.value)
    return b.scopeSpans.flatMap((s) => s.spans.map((x) => ({
      id: hex(x.spanId), padre: hex(x.parentSpanId), nombre: x.name, servicio, error: /ERROR|^2$/.test(String(x.status?.code)),
      desde: ms(x.startTimeUnixNano), dura: ms(BigInt(x.endTimeUnixNano) - BigInt(x.startTimeUnixNano)),
    })))
  }).sort((a, b) => a.desde - b.desde)
  const inicio = Math.min(...tramos.map((t) => t.desde)), total = Math.max(...tramos.map((t) => t.desde + t.dura)) - inicio
  const ANCHO = 30, existe = new Set(tramos.map((t) => t.id))
  console.log(`traza ${id}   ${tramos.length} tramos   ${redondo(total)} ms\n`)
  const dibujar = (t, nivel) => {
    const a = Math.min(ANCHO - 1, Math.floor(((t.desde - inicio) / total) * ANCHO)), largo = Math.min(ANCHO - a, Math.max(1, Math.round((t.dura / total) * ANCHO)))
    console.log(`${t.servicio.padEnd(9)}${('  '.repeat(nivel) + t.nombre).slice(0, 44).padEnd(45)}${redondo(t.dura).padStart(6)} ms  ${(' '.repeat(a) + '█'.repeat(largo)).padEnd(ANCHO)}${t.error ? '  ERROR' : ''}`)
    for (const h of tramos.filter((x) => x.padre === t.id)) dibujar(h, nivel + 1)
  }
  for (const t of tramos.filter((x) => !existe.has(x.padre))) dibujar(t, 0)
}

/** Lista trazas que cumplen una condición TraceQL. */
function buscar(consulta = '{}') {
  const { traces = [] } = pedir('tempo:3200', `/api/search?limit=50&q=${encodeURIComponent(consulta)}`)
  if (!traces.length) console.log('Ninguna traza cumple esa condición.')
  for (const t of traces) console.log(`${t.traceID.padStart(32, '0')}  ${String(t.durationMs ?? 0).padStart(6)} ms  ${(t.rootServiceName ?? '').padEnd(9)} ${t.rootTraceName ?? ''}`)
}

/** Muestra los logs de la última hora que cumplen una consulta LogQL, del más antiguo al más nuevo. */
function registros(consulta = '{service_name="api"}') {
  const desde = (Date.now() - 3600e3) * 1e6
  const { data } = pedir('loki:3100', `/loki/api/v1/query_range?limit=100&start=${BigInt(desde)}&query=${encodeURIComponent(consulta)}`)
  const lineas = data.result.flatMap((s) => s.values.map(([t, texto]) => ({ t, texto, de: s.stream.service_name })))
  if (!lineas.length) console.log('Ningún log cumple esa consulta.')
  for (const l of lineas.sort((a, b) => (a.t < b.t ? -1 : 1))) console.log(`${l.de.padEnd(9)} ${l.texto}`)
}

const [orden, arg] = process.argv.slice(2)
try {
  if (orden === 'traza' && /^[0-9a-f]{32}$/.test(arg ?? '')) traza(arg)
  else if (orden === 'buscar') buscar(arg || undefined)
  else if (orden === 'registros') registros(arg || undefined)
  else throw new Error('Usa: make traza ID=<32 letras>, make buscar-trazas Q=\'{ duration > 500ms }\' o make registros Q=\'{service_name="api"}\'')
} catch (e) { console.error(e.message); process.exit(1) }
