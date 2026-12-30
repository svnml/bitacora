// Package dominio contiene las reglas del negocio. No importa Gin ni PostgreSQL.
package dominio

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"
)

// Los errores que el resto del programa sabe distinguir.
var (
	ErrInvalida     = errors.New("reserva inválida")
	ErrNoExiste     = errors.New("no existe")
	ErrSinCupo      = errors.New("no quedan asientos suficientes")
	ErrClaveReusada = errors.New("la clave ya se usó con otra reserva")
	ErrSinBase      = errors.New("la base de datos no responde")
)

// MaxAsientos es el tope por reserva.
const MaxAsientos = 6

// Funcion es una película en una sala, a una hora.
type Funcion struct {
	ID       int64     `json:"id"`
	Pelicula string    `json:"pelicula"`
	Empieza  time.Time `json:"empieza"`
	Cupo     int       `json:"cupo"`
	Libres   int       `json:"libres"`
}

// Reserva son los asientos de un cliente en una función.
type Reserva struct {
	ID        string    `json:"id"`
	FuncionID int64     `json:"funcion_id"`
	Cliente   string    `json:"cliente"`
	Asientos  int       `json:"asientos"`
	Creada    time.Time `json:"creada"`
}

// Validar comprueba lo que se puede saber sin mirar la base.
func (r Reserva) Validar() error {
	if strings.TrimSpace(r.Cliente) == "" {
		return fmt.Errorf("%w: falta el cliente", ErrInvalida)
	}
	if r.Asientos < 1 || r.Asientos > MaxAsientos {
		return fmt.Errorf("%w: los asientos van de 1 a %d", ErrInvalida, MaxAsientos)
	}
	return nil
}

// Repositorio es lo que la API necesita de una base de datos.
type Repositorio interface {
	Funciones(ctx context.Context, despues int64, limite int) ([]Funcion, error)
	Funcion(ctx context.Context, id int64) (Funcion, error)
	// Reservar guarda la reserva y descuenta los asientos. Si la clave ya se usó, devuelve
	// la reserva original y repetida es true.
	Reservar(ctx context.Context, r Reserva, clave string) (guardada Reserva, repetida bool, err error)
	Listo(ctx context.Context) error
}
