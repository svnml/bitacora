// Package dominio contiene las reglas del negocio. No importa nada de colas ni de bases de datos.
package dominio

import (
	"encoding/json"
	"errors"
	"fmt"
)

// ErrInvalido indica que el pedido nunca se podrá procesar, por más que se reintente.
var ErrInvalido = errors.New("pedido inválido")

// Pedido es lo que hay que cobrar.
type Pedido struct {
	ID      string `json:"id"`
	Cliente string `json:"cliente"`
	Total   int    `json:"total"`
}

// Leer convierte el cuerpo de un mensaje en un pedido y comprueba que tenga sentido.
func Leer(cuerpo string) (Pedido, error) {
	var p Pedido
	if err := json.Unmarshal([]byte(cuerpo), &p); err != nil {
		return Pedido{}, fmt.Errorf("%w: %v", ErrInvalido, err)
	}
	if p.ID == "" || p.Cliente == "" {
		return Pedido{}, fmt.Errorf("%w: falta el id o el cliente", ErrInvalido)
	}
	if p.Total <= 0 {
		return Pedido{}, fmt.Errorf("%w: el total es %d", ErrInvalido, p.Total)
	}
	return p, nil
}
