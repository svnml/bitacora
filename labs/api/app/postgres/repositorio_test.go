package postgres

import (
	"context"
	"errors"
	"os"
	"sync"
	"sync/atomic"
	"testing"

	"bitacora/entradas/dominio"
)

// Estas pruebas usan un PostgreSQL de verdad: lo que importa es cómo se comporta con varias conexiones a la vez.
func preparar(t *testing.T, cupo int) (Repositorio, int64) {
	t.Helper()
	url := os.Getenv("BASE_PRUEBA")
	if url == "" {
		t.Skip("falta BASE_PRUEBA; usa make probar-api")
	}
	if _, err := Migrar(t.Context(), url); err != nil {
		t.Fatal(err)
	}
	pool, err := Abrir(t.Context(), url, 10)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	var id int64
	if err := pool.QueryRow(t.Context(), "INSERT INTO funciones (pelicula, empieza, cupo, libres) VALUES ('prueba', now(), $1, $1) RETURNING id", cupo).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return Repositorio{Pool: pool}, id
}

func reserva(id int64) dominio.Reserva {
	return dominio.Reserva{FuncionID: id, Cliente: "ana", Asientos: 1}
}

// todos lanza n reservas a la vez y cuenta las que se guardaron.
func todos(ctx context.Context, r Repositorio, n int, nueva dominio.Reserva, clave string) (guardadas, repetidas, sinCupo int64) {
	var grupo sync.WaitGroup
	for range n {
		grupo.Go(func() {
			_, repetida, err := r.Reservar(ctx, nueva, clave)
			switch {
			case repetida && err == nil:
				atomic.AddInt64(&repetidas, 1)
			case err == nil:
				atomic.AddInt64(&guardadas, 1)
			case errors.Is(err, dominio.ErrSinCupo):
				atomic.AddInt64(&sinCupo, 1)
			}
		})
	}
	grupo.Wait()
	return
}

func TestNoSeVendeDeMas(t *testing.T) {
	r, id := preparar(t, 10)
	if g, _, s := todos(t.Context(), r, 50, reserva(id), ""); g != 10 || s != 40 {
		t.Fatalf("guardadas %d, sin cupo %d", g, s)
	}
	f, err := r.Funcion(t.Context(), id)
	if err != nil || f.Libres != 0 {
		t.Fatalf("libres %d, %v", f.Libres, err)
	}
}

func TestLaMismaClaveReservaUnaVez(t *testing.T) {
	r, id := preparar(t, 10)
	clave := "k-" + t.Name() + string(rune('a'+id%26)) + os.Getenv("HOSTNAME")
	if g, rep, _ := todos(t.Context(), r, 20, reserva(id), clave); g != 1 || rep != 19 {
		t.Fatalf("guardadas %d, repetidas %d", g, rep)
	}
	otra := reserva(id)
	otra.Asientos = 3
	if _, _, err := r.Reservar(t.Context(), otra, clave); !errors.Is(err, dominio.ErrClaveReusada) {
		t.Fatalf("otra reserva con la misma clave: %v", err)
	}
}

func TestSinCupoNoDejaRastro(t *testing.T) {
	r, id := preparar(t, 2)
	n := reserva(id)
	n.Asientos = 3
	if _, _, err := r.Reservar(t.Context(), n, "k-rastro"); !errors.Is(err, dominio.ErrSinCupo) {
		t.Fatal(err)
	}
	var filas int
	if err := r.Pool.QueryRow(t.Context(), "SELECT count(*) FROM reservas WHERE funcion_id = $1", id).Scan(&filas); err != nil || filas != 0 {
		t.Fatalf("quedaron %d filas, %v", filas, err)
	}
}

func TestLoQueNoExiste(t *testing.T) {
	r, _ := preparar(t, 1)
	for _, clave := range []string{"", "k-nada"} {
		if _, _, err := r.Reservar(t.Context(), reserva(999999), clave); !errors.Is(err, dominio.ErrNoExiste) {
			t.Fatalf("clave %q: %v", clave, err)
		}
	}
	if _, err := r.Funcion(t.Context(), 999999); !errors.Is(err, dominio.ErrNoExiste) {
		t.Fatal(err)
	}
}

func TestMigrarALaVezAplicaUnaSolaVez(t *testing.T) {
	r, _ := preparar(t, 1)
	var antes, despues int
	_ = r.Pool.QueryRow(t.Context(), "SELECT count(*) FROM migraciones").Scan(&antes)
	var grupo sync.WaitGroup
	for range 4 {
		grupo.Go(func() {
			if nuevas, err := Migrar(t.Context(), os.Getenv("BASE_PRUEBA")); err != nil || len(nuevas) != 0 {
				t.Errorf("nuevas %v, %v", nuevas, err)
			}
		})
	}
	grupo.Wait()
	_ = r.Pool.QueryRow(t.Context(), "SELECT count(*) FROM migraciones").Scan(&despues)
	if antes != 2 || despues != antes {
		t.Fatalf("antes %d, después %d", antes, despues)
	}
}
