/** Sigue una petición por el clúster y dice en qué punto se detiene. Los resultados son los observados con Traefik. */
export type Esquema = 'http' | 'https'
export const HOSTS = ['bitacora.localhost', 'otra.localhost'] as const
export type Host = (typeof HOSTS)[number]
export const FALLAS = [
  { id: 'clase', nombre: 'Clase equivocada' },
  { id: 'certificado', nombre: 'Certificado sin emitir' },
  { id: 'puerto', nombre: 'Puerto inexistente' },
  { id: 'pods', nombre: 'Cero pods' },
] as const
export type Falla = (typeof FALLAS)[number]['id']
export type Estado = { esquema: Esquema; host: Host; fallas: Falla[] }
export type Accion =
  | { tipo: 'pedir'; esquema: Esquema; host: Host }
  | { tipo: 'falla'; id: Falla; activa: boolean }
  | { tipo: 'reiniciar' }

export type Resultado = 'pasa' | 'aviso' | 'corta' | 'sin-llegar'
export type Paso = { nombre: string; resultado: Resultado; texto: string }
export type Recorrido = { pasos: Paso[]; codigo: 200 | 301 | 404 | 503; respuesta: string; confiable: boolean }

export const inicial = (): Estado => ({ esquema: 'https', host: 'bitacora.localhost', fallas: [] })

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'pedir': return { ...e, esquema: a.esquema, host: a.host }
    case 'falla': return { ...e, fallas: [...e.fallas.filter((f) => f !== a.id), ...(a.activa ? [a.id] : [])] }
    case 'reiniciar': return inicial()
  }
}

const NOMBRES = ['Traefik', 'Certificado', 'Ingress', 'Service', 'Pod']

export function recorrer(e: Estado): Recorrido {
  const hay = (f: Falla) => e.fallas.includes(f)
  const pasos: Paso[] = []
  const anotar = (resultado: Resultado, texto: string) => { pasos.push({ nombre: NOMBRES[pasos.length]!, resultado, texto }) }
  const terminar = (codigo: Recorrido['codigo'], respuesta: string): Recorrido => {
    const confiable = !pasos.some((p) => p.resultado === 'aviso')
    while (pasos.length < NOMBRES.length) anotar('sin-llegar', 'La petición no llega hasta aquí.')
    return { pasos, codigo, respuesta, confiable }
  }

  if (e.esquema === 'http') {
    anotar('corta', 'Entró sin cifrar. Traefik pide volver a entrar por https, sea cual sea el nombre.')
    return terminar(301, `Moved Permanently, a https://${e.host}:8443`)
  }
  anotar('pasa', 'Entró por el puerto cifrado.')

  // Traefik solo conoce los nombres y certificados de los Ingress de su clase.
  const conocido = e.host === 'bitacora.localhost' && !hay('clase')
  if (conocido && !hay('certificado')) anotar('pasa', `Emitido por Bitacora CA local para ${e.host}.`)
  else anotar('aviso', conocido
    ? 'El Secret web-tls no existe. Traefik usa uno propio, y el navegador muestra una advertencia.'
    : `Traefik no tiene uno para ${e.host}. Usa uno propio, y el navegador muestra una advertencia.`)

  if (!conocido) {
    anotar('corta', hay('clase')
      ? 'El Ingress pide la clase "nginx" y nadie la atiende. Para Traefik no existe.'
      : `Ninguna regla menciona ${e.host}.`)
    return terminar(404, 'page not found')
  }
  if (hay('puerto')) {
    anotar('corta', 'La regla apunta a un puerto que el Service no tiene, así que Traefik la descarta.')
    return terminar(404, 'page not found')
  }
  anotar('pasa', `La regla de ${e.host} envía a web:http.`)

  if (hay('pods')) {
    anotar('corta', 'El Service existe, pero no tiene ningún pod listo detrás.')
    return terminar(503, 'no available server')
  }
  anotar('pasa', 'Tiene 3 pods listos.')
  anotar('pasa', 'nginx entrega la página.')
  return terminar(200, 'OK')
}
