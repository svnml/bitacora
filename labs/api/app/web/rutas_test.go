package web

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"bitacora/entradas/dominio"

	"github.com/gin-gonic/gin"
)

// repoFalso responde lo que cada prueba necesita: aquí se prueba HTTP, no la base.
type repoFalso struct {
	err       error
	repetida  bool
	recibida  dominio.Reserva
	clave     string
	funciones int
	antes     func(context.Context)
}

func (r *repoFalso) Funciones(ctx context.Context, despues int64, limite int) ([]dominio.Funcion, error) {
	if r.antes != nil {
		r.antes(ctx)
	}
	var f []dominio.Funcion
	for id := despues + 1; id <= int64(r.funciones) && len(f) < limite; id++ {
		f = append(f, dominio.Funcion{ID: id})
	}
	return f, r.err
}
func (r *repoFalso) Funcion(_ context.Context, id int64) (dominio.Funcion, error) {
	return dominio.Funcion{ID: id}, r.err
}
func (r *repoFalso) Reservar(_ context.Context, n dominio.Reserva, clave string) (dominio.Reserva, bool, error) {
	r.recibida, r.clave = n, clave
	n.ID = "r1"
	return n, r.repetida, r.err
}
func (r *repoFalso) Listo(context.Context) error { return r.err }

func servidor(repo dominio.Repositorio, cerrando bool) *gin.Engine {
	gin.SetMode(gin.TestMode)
	return Rutas(repo, Config{Token: "t", Plazo: time.Second, Cerrando: func() bool { return cerrando }}, slog.New(slog.NewTextHandler(io.Discard, nil)))
}

func pedir(r *gin.Engine, metodo, ruta, cuerpo string, cabeceras ...string) *httptest.ResponseRecorder {
	peticion := httptest.NewRequest(metodo, ruta, strings.NewReader(cuerpo))
	for i := 0; i+1 < len(cabeceras); i += 2 {
		peticion.Header.Set(cabeceras[i], cabeceras[i+1])
	}
	respuesta := httptest.NewRecorder()
	r.ServeHTTP(respuesta, peticion)
	return respuesta
}

const buena = `{"cliente":"ana","asientos":2}`

func TestCodigosAlReservar(t *testing.T) {
	casos := []struct {
		nombre, ruta, cuerpo, token string
		repo                        repoFalso
		codigo                      int
	}{
		{"creada", "1", buena, "t", repoFalso{}, 201},
		{"repetida", "1", buena, "t", repoFalso{repetida: true}, 200},
		{"sin token", "1", buena, "", repoFalso{}, 401},
		{"token equivocado", "1", buena, "x", repoFalso{}, 401},
		{"no es JSON", "1", `{`, "t", repoFalso{}, 400},
		{"campo desconocido", "1", `{"cliente":"ana","asiento":2}`, "t", repoFalso{}, 400},
		{"id que no es número", "abc", buena, "t", repoFalso{}, 400},
		{"cuerpo enorme", "1", `{"cliente":"` + strings.Repeat("a", maxCuerpo) + `"}`, "t", repoFalso{}, 400},
		{"cero asientos", "1", `{"cliente":"ana","asientos":0}`, "t", repoFalso{}, 422},
		{"demasiados asientos", "1", `{"cliente":"ana","asientos":7}`, "t", repoFalso{}, 422},
		{"sin cliente", "1", `{"cliente":" ","asientos":1}`, "t", repoFalso{}, 422},
		{"clave reusada", "1", buena, "t", repoFalso{err: dominio.ErrClaveReusada}, 422},
		{"función que no existe", "9", buena, "t", repoFalso{err: dominio.ErrNoExiste}, 404},
		{"sin cupo", "1", buena, "t", repoFalso{err: dominio.ErrSinCupo}, 409},
		{"base caída", "1", buena, "t", repoFalso{err: dominio.ErrSinBase}, 503},
		{"error inesperado", "1", buena, "t", repoFalso{err: errors.New("clave=secreta")}, 500},
	}
	for _, c := range casos {
		t.Run(c.nombre, func(t *testing.T) {
			r := pedir(servidor(&c.repo, false), "POST", "/v1/funciones/"+c.ruta+"/reservas", c.cuerpo, "Authorization", "Bearer "+c.token)
			if r.Code != c.codigo {
				t.Fatalf("código %d, se esperaba %d: %s", r.Code, c.codigo, r.Body)
			}
			if strings.Contains(r.Body.String(), "secreta") {
				t.Fatal("la respuesta muestra el error interno")
			}
			if r.Code >= 400 && r.Header().Get("Content-Type") != "application/problem+json" {
				t.Fatalf("formato de error: %s", r.Header().Get("Content-Type"))
			}
		})
	}
}

func TestLaClaveLlegaAlRepositorio(t *testing.T) {
	repo := &repoFalso{}
	pedir(servidor(repo, false), "POST", "/v1/funciones/3/reservas", buena, "Authorization", "Bearer t", "Idempotency-Key", "k1")
	if repo.clave != "k1" || repo.recibida.FuncionID != 3 || repo.recibida.Asientos != 2 {
		t.Fatalf("recibió %+v con clave %q", repo.recibida, repo.clave)
	}
}

func TestLaPaginacionDiceDondeSeguir(t *testing.T) {
	r := servidor(&repoFalso{funciones: 3}, false)
	leer := func(ruta string) (ids int, siguiente *int64) {
		var p struct {
			Funciones []dominio.Funcion
			Siguiente *int64
		}
		if err := json.Unmarshal(pedir(r, "GET", ruta, "").Body.Bytes(), &p); err != nil {
			t.Fatal(err)
		}
		return len(p.Funciones), p.Siguiente
	}
	if n, sig := leer("/v1/funciones?limite=2"); n != 2 || sig == nil || *sig != 2 {
		t.Fatalf("primera página: %d, %v", n, sig)
	}
	if n, sig := leer("/v1/funciones?limite=2&despues=2"); n != 1 || sig != nil {
		t.Fatalf("última página: %d, %v", n, sig)
	}
}

func TestCadaPeticionTienePlazo(t *testing.T) {
	repo := &repoFalso{antes: func(ctx context.Context) {
		if _, hay := ctx.Deadline(); !hay {
			t.Error("la consulta no tiene plazo")
		}
	}}
	pedir(servidor(repo, false), "GET", "/v1/funciones", "")
}

func TestUnPanicSeResponde(t *testing.T) {
	r := pedir(servidor(&repoFalso{antes: func(context.Context) { panic("ups") }}, false), "GET", "/v1/funciones", "")
	if r.Code != 500 || strings.Contains(r.Body.String(), "ups") {
		t.Fatalf("%d %s", r.Code, r.Body)
	}
}

func TestSaludNoDependeDeLaBase(t *testing.T) {
	caida := servidor(&repoFalso{err: dominio.ErrSinBase}, false)
	if s, l := pedir(caida, "GET", "/salud", "").Code, pedir(caida, "GET", "/listo", "").Code; s != 200 || l != 503 {
		t.Fatalf("salud %d, listo %d", s, l)
	}
	if l := pedir(servidor(&repoFalso{}, true), "GET", "/listo", "").Code; l != 503 {
		t.Fatalf("apagándose: %d", l)
	}
}

func TestDireccionesQueNoExisten(t *testing.T) {
	r := servidor(&repoFalso{}, false)
	if a, b := pedir(r, "GET", "/nada", "").Code, pedir(r, "DELETE", "/v1/funciones", "").Code; a != 404 || b != 405 {
		t.Fatalf("%d %d", a, b)
	}
}
