// Package postgres guarda las funciones y reservas en PostgreSQL.
package postgres

import (
	"context"
	"errors"
	"fmt"
	"time"

	"bitacora/entradas/dominio"

	"github.com/exaring/otelpgx"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repositorio cumple dominio.Repositorio.
type Repositorio struct {
	Pool *pgxpool.Pool
	// SinControl lee el cupo y después lo escribe. Existe para el lab: así se vende de más.
	SinControl bool
}

// Abrir prepara el grupo de conexiones. No falla si la base todavía no responde.
func Abrir(ctx context.Context, url string, conexiones int) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	cfg.MaxConns = int32(conexiones)
	cfg.MaxConnLifetime = 30 * time.Minute
	cfg.ConnConfig.ConnectTimeout = 2 * time.Second
	// Crea un tramo por cada consulta, y otro por la espera de una conexión libre.
	cfg.ConnConfig.Tracer = otelpgx.NewTracer(otelpgx.WithTrimSQLInSpanName(), otelpgx.WithQuerySpanNamePrefix())
	return pgxpool.NewWithConfig(ctx, cfg)
}

func (r Repositorio) Reservar(ctx context.Context, nueva dominio.Reserva, clave string) (dominio.Reserva, bool, error) {
	guardada, repetida := nueva, false
	err := pgx.BeginFunc(ctx, r.Pool, func(tx pgx.Tx) error {
		// NULLIF: sin clave se guarda NULL, y muchos NULL no chocan entre sí.
		err := tx.QueryRow(ctx, `INSERT INTO reservas (funcion_id, cliente, asientos, clave)
			SELECT id, $2, $3, NULLIF($4, '') FROM funciones WHERE id = $1
			ON CONFLICT (clave) DO NOTHING RETURNING id, creada`,
			nueva.FuncionID, nueva.Cliente, nueva.Asientos, clave).Scan(&guardada.ID, &guardada.Creada)
		if errors.Is(err, pgx.ErrNoRows) {
			repetida = true
			guardada, err = original(ctx, tx, nueva, clave)
			return err
		}
		if err != nil {
			return err
		}
		return r.descontar(ctx, tx, nueva)
	})
	return guardada, repetida, traducir(err)
}

// descontar resta los asientos solo si alcanzan, en una sola instrucción.
func (r Repositorio) descontar(ctx context.Context, tx pgx.Tx, n dominio.Reserva) error {
	if r.SinControl {
		return descontarSinControl(ctx, tx, n)
	}
	fila, err := tx.Exec(ctx, "UPDATE funciones SET libres = libres - $2 WHERE id = $1 AND libres >= $2", n.FuncionID, n.Asientos)
	if err == nil && fila.RowsAffected() == 0 {
		return dominio.ErrSinCupo
	}
	return err
}

// descontarSinControl parece correcto, y lo es con un cliente a la vez.
func descontarSinControl(ctx context.Context, tx pgx.Tx, n dominio.Reserva) error {
	var libres int
	if err := tx.QueryRow(ctx, "SELECT libres FROM funciones WHERE id = $1", n.FuncionID).Scan(&libres); err != nil {
		return err
	}
	if libres < n.Asientos {
		return dominio.ErrSinCupo
	}
	_, err := tx.Exec(ctx, "UPDATE funciones SET libres = $2 WHERE id = $1", n.FuncionID, libres-n.Asientos)
	return err
}

// original busca la reserva que ya usó la clave. Si no hay ninguna, lo que faltaba era la función.
func original(ctx context.Context, tx pgx.Tx, n dominio.Reserva, clave string) (dominio.Reserva, error) {
	var o dominio.Reserva
	err := tx.QueryRow(ctx, "SELECT id, funcion_id, cliente, asientos, creada FROM reservas WHERE clave = $1", clave).
		Scan(&o.ID, &o.FuncionID, &o.Cliente, &o.Asientos, &o.Creada)
	if err != nil {
		return o, err
	}
	if o.FuncionID != n.FuncionID || o.Cliente != n.Cliente || o.Asientos != n.Asientos {
		return dominio.Reserva{}, dominio.ErrClaveReusada
	}
	return o, nil
}

const columnas = "id, pelicula, empieza, cupo, libres"

// Funciones pagina por id: "las que siguen después de esta". No usa OFFSET, que se vuelve lento.
func (r Repositorio) Funciones(ctx context.Context, despues int64, limite int) ([]dominio.Funcion, error) {
	filas, err := r.Pool.Query(ctx, "SELECT "+columnas+" FROM funciones WHERE id > $1 ORDER BY id LIMIT $2", despues, limite)
	if err != nil {
		return nil, traducir(err)
	}
	funciones, err := pgx.CollectRows(filas, pgx.RowToStructByPos[dominio.Funcion])
	return funciones, traducir(err)
}

func (r Repositorio) Funcion(ctx context.Context, id int64) (dominio.Funcion, error) {
	filas, err := r.Pool.Query(ctx, "SELECT "+columnas+" FROM funciones WHERE id = $1", id)
	if err != nil {
		return dominio.Funcion{}, traducir(err)
	}
	f, err := pgx.CollectExactlyOneRow(filas, pgx.RowToStructByPos[dominio.Funcion])
	return f, traducir(err)
}

// Listo comprueba que haya una conexión que sirva.
func (r Repositorio) Listo(ctx context.Context) error {
	ctx, cancelar := context.WithTimeout(ctx, time.Second)
	defer cancelar()
	return traducir(r.Pool.Ping(ctx))
}

// traducir cambia los errores de PostgreSQL por los del dominio, para que web no los conozca.
func traducir(err error) error {
	var conexion *pgconn.ConnectError
	switch {
	case err == nil:
		return nil
	case errors.Is(err, pgx.ErrNoRows):
		return fmt.Errorf("la función %w", dominio.ErrNoExiste)
	case errors.As(err, &conexion), errors.Is(err, context.DeadlineExceeded):
		return fmt.Errorf("%w: %w", dominio.ErrSinBase, err)
	}
	return err
}
