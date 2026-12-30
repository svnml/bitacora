package postgres

import (
	"context"
	"embed"
	"fmt"
	"io/fs"

	"github.com/jackc/pgx/v5"
)

//go:embed migraciones/*.sql
var archivos embed.FS

// Un número cualquiera, siempre el mismo: identifica el turno para migrar.
const turno = 7301

// Migrar aplica, en orden, los archivos que todavía no se aplicaron.
func Migrar(ctx context.Context, url string) ([]string, error) {
	con, err := pgx.Connect(ctx, url)
	if err != nil {
		return nil, err
	}
	defer con.Close(context.WithoutCancel(ctx))

	// Si dos pods arrancan juntos, el segundo espera aquí hasta que termine el primero.
	if _, err := con.Exec(ctx, "SELECT pg_advisory_lock($1)", turno); err != nil {
		return nil, err
	}
	if _, err := con.Exec(ctx, "CREATE TABLE IF NOT EXISTS migraciones (nombre text PRIMARY KEY, aplicada timestamptz NOT NULL DEFAULT now())"); err != nil {
		return nil, err
	}
	nombres, err := fs.Glob(archivos, "migraciones/*.sql")
	if err != nil {
		return nil, err
	}
	var aplicadas []string
	for _, nombre := range nombres {
		nueva, err := aplicar(ctx, con, nombre)
		if err != nil {
			return aplicadas, fmt.Errorf("%s: %w", nombre, err)
		}
		if nueva {
			aplicadas = append(aplicadas, nombre)
		}
	}
	return aplicadas, nil
}

// aplicar corre un archivo y lo anota en la misma transacción: quedan las dos cosas o ninguna.
func aplicar(ctx context.Context, con *pgx.Conn, nombre string) (bool, error) {
	sql, err := archivos.ReadFile(nombre)
	if err != nil {
		return false, err
	}
	nueva := false
	err = pgx.BeginFunc(ctx, con, func(tx pgx.Tx) error {
		fila, err := tx.Exec(ctx, "INSERT INTO migraciones (nombre) VALUES ($1) ON CONFLICT DO NOTHING", nombre)
		if err != nil || fila.RowsAffected() == 0 {
			return err
		}
		nueva = true
		_, err = tx.Exec(ctx, string(sql))
		return err
	})
	return nueva, err
}
