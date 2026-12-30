import type { Mando } from './mando'

/** Versión reducida de RBAC y NetworkPolicy: cada regla solo permite, y sin ninguna que calce se niega. */
export const REGLAS = [
  { id: 'negar', nombre: 'negar-todo' }, { id: 'dns', nombre: 'dns' },
  { id: 'entrada', nombre: 'api-entrada' }, { id: 'salida', nombre: 'panel-salida' }, { id: 'binding', nombre: 'RoleBinding' },
] as const
export type Regla = (typeof REGLAS)[number]['id']
export const ORIGENES = ['panel', 'intruso'] as const
export type Origen = (typeof ORIGENES)[number]
export const DESTINOS = [
  { id: 'api', nombre: 'Pedir el saldo a la api' }, { id: 'ver', nombre: 'Listar pods' },
  { id: 'borrar', nombre: 'Borrar un pod' }, { id: 'secretos', nombre: 'Leer secretos' },
] as const
export type Destino = (typeof DESTINOS)[number]['id']
export type Estado = { reglas: Regla[]; origen: Origen; destino: Destino }
export type Accion =
  | { tipo: 'probar'; origen: Origen; destino: Destino }
  | { tipo: 'regla'; id: Regla; activa: boolean }
  | { tipo: 'reiniciar' }

export type Resultado = 'pasa' | 'corta' | 'sin-llegar'
export type Paso = { nombre: string; texto: string; resultado: Resultado }

export const inicial = (): Estado => ({ reglas: REGLAS.map((r) => r.id), origen: 'panel', destino: 'api' })

export function recorrer(e: Estado): { pasos: Paso[]; respuesta: string; bien: boolean } {
  const hay = (r: Regla) => e.reglas.includes(r)
  const panel = e.origen === 'panel', red = e.destino === 'api'
  // Un pod queda aislado si alguna política lo elige en esa dirección. dns elige a todos de salida.
  const salidaAislada = hay('negar') || hay('dns') || (panel && hay('salida'))
  const entradaAislada = hay('negar') || hay('entrada')
  const etapas: { nombre: string; bien: boolean; si: string; no: string; error: string }[] = [
    { nombre: 'DNS', bien: !salidaAislada || hay('dns'), si: salidaAislada ? 'La regla dns deja preguntar por el nombre' : 'Nada limita la salida', no: 'Ninguna regla permite salir a preguntar el nombre', error: 'Resolving timed out' },
    { nombre: 'Salida', bien: !salidaAislada || (panel && hay('salida')), si: salidaAislada ? 'panel-salida lo permite' : 'Nada limita la salida', no: `Ninguna regla permite esta salida de ${e.origen}`, error: 'Failed to connect' },
    ...(red ? [{ nombre: 'Entrada', bien: !entradaAislada || (panel && hay('entrada')), si: entradaAislada ? 'api-entrada permite a panel' : 'Nada limita la entrada', no: `Ninguna regla permite que ${e.origen} entre a la api`, error: 'Failed to connect' }]
      : [
        { nombre: 'Identidad', bien: panel, si: 'El token dice: soy la cuenta panel', no: 'Este pod no tiene token: llega como anónimo', error: '401 Unauthorized' },
        { nombre: 'Permiso', bien: e.destino === 'ver' && hay('binding'), si: 'El Role permite listar pods', no: hay('binding') ? 'El Role no menciona esta acción' : 'Ningún RoleBinding une la cuenta con el Role', error: '403 Forbidden' },
      ]),
  ]
  const falla = etapas.findIndex((x) => !x.bien)
  return {
    pasos: etapas.map((x, i) => ({
      nombre: x.nombre, resultado: falla === -1 || i < falla ? 'pasa' : i === falla ? 'corta' : 'sin-llegar',
      texto: falla !== -1 && i > falla ? 'No llega hasta aquí' : x.bien ? x.si : x.no,
    })),
    bien: falla === -1, respuesta: falla === -1 ? (red ? '200 {"saldo": 1200}' : '200 PodList') : etapas[falla]!.error,
  }
}

export function reducir(e: Estado, a: Accion): Estado {
  switch (a.tipo) {
    case 'probar': return { ...e, origen: a.origen, destino: a.destino }
    case 'regla': return { ...e, reglas: REGLAS.map((r) => r.id).filter((r) => (r === a.id ? a.activa : e.reglas.includes(r))) }
    case 'reiniciar': return inicial()
  }
}

const regla = (activa: boolean): Mando<Estado, Accion>['ordenes'][string] => (args, _, enviar) => {
  const r = REGLAS.find((x) => x.id === args[0] || x.nombre.toLowerCase() === args[0]?.toLowerCase())
  if (!r) return [`Reglas: ${REGLAS.map((x) => x.id).join(', ')}`]
  enviar({ tipo: 'regla', id: r.id, activa })
  return [`${r.nombre}: ${activa ? 'aplicada' : 'borrada'}`]
}
export const mando: Mando<Estado, Accion> = {
  pista: 'Prueba: probar panel api, probar intruso api, probar panel secretos, quitar dns, volver dns',
  ordenes: {
    probar(args, e, enviar) {
      const origen = ORIGENES.find((o) => o === args[0]), destino = DESTINOS.find((d) => d.id === (args[1] ?? 'api'))?.id
      if (!origen || !destino) return [`Usa: probar ${ORIGENES.join('|')} ${DESTINOS.map((d) => d.id).join('|')}`]
      enviar({ tipo: 'probar', origen, destino })
      return [recorrer({ ...e, origen, destino }).respuesta]
    },
    quitar: regla(false),
    volver: regla(true),
  },
  opciones: (orden, previos) => (orden === 'probar' ? [ORIGENES, DESTINOS.map((d) => d.id)][previos.length]?.slice() ?? [] : previos.length ? [] : REGLAS.map((r) => r.id)),
}
