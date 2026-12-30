// Package aplicacion contiene el caso de uso y define qué necesita del exterior.
package aplicacion

import (
	"context"
	"time"

	"bitacora/colas/dominio"
)

// Mensaje es una entrega de la cola. El mismo pedido puede llegar en varias.
type Mensaje struct {
	Recibo   string
	Cuerpo   string
	Intentos int
}

// Cola es de donde llegan los mensajes. Hoy es SQS; el caso de uso no lo sabe.
type Cola interface {
	Recibir(ctx context.Context) ([]Mensaje, error)
	Borrar(ctx context.Context, m Mensaje) error
	Posponer(ctx context.Context, m Mensaje, espera time.Duration) error
}

// Reclamo dice en qué situación está un pedido.
type Reclamo int

const (
	Libre Reclamo = iota
	EnCurso
	Terminado
)

// Registro recuerda qué pedidos ya se procesaron, entre todos los consumidores.
type Registro interface {
	Reclamar(ctx context.Context, id string) (Reclamo, error)
	Confirmar(ctx context.Context, id string) error
	Soltar(ctx context.Context, id string) error
}

// Cobrador hace el cobro, que es el efecto que no se debe repetir.
type Cobrador interface {
	Cobrar(ctx context.Context, p dominio.Pedido) error
}
