/** Lo que un simulador ofrece a la terminal. Los labs nuevos lo definen junto a su propia lógica. */
export type Mando<E, A> = {
  pista: string
  /** Devuelve null si no reconoce los argumentos; la terminal muestra entonces la pista. */
  ordenes: Record<string, (args: string[], e: E, enviar: (a: A) => void) => string[] | null>
  opciones: (orden: string, previos: string[], e: E) => string[]
}
