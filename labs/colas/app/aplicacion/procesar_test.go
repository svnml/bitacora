package aplicacion

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"
	"time"

	"bitacora/colas/dominio"
)

// Las pruebas usan adaptadores en memoria: no hace falta SQS para probar las reglas.
type colaFalsa struct {
	recibir    func(context.Context) []Mensaje
	borrados   int
	pospuestos []time.Duration
}

func (c *colaFalsa) Recibir(ctx context.Context) ([]Mensaje, error) {
	return c.recibir(ctx), ctx.Err()
}
func (c *colaFalsa) Borrar(context.Context, Mensaje) error { c.borrados++; return nil }
func (c *colaFalsa) Posponer(_ context.Context, _ Mensaje, d time.Duration) error {
	c.pospuestos = append(c.pospuestos, d)
	return nil
}

type registroFalso struct {
	estado map[string]Reclamo
	err    error
}

func (r *registroFalso) Reclamar(_ context.Context, id string) (Reclamo, error) {
	if r.err != nil {
		return Libre, r.err
	}
	previo := r.estado[id]
	if previo == Libre {
		r.estado[id] = EnCurso
	}
	return previo, nil
}
func (r *registroFalso) Confirmar(_ context.Context, id string) error {
	r.estado[id] = Terminado
	return nil
}
func (r *registroFalso) Soltar(_ context.Context, id string) error { delete(r.estado, id); return nil }

type cobradorFalso struct {
	cobros int
	err    error
}

func (c *cobradorFalso) Cobrar(context.Context, dominio.Pedido) error {
	if c.err != nil {
		return c.err
	}
	c.cobros++
	return nil
}

func nuevo() (Procesador, *colaFalsa, *registroFalso, *cobradorFalso) {
	c, r, k := &colaFalsa{}, &registroFalso{estado: map[string]Reclamo{}}, &cobradorFalso{}
	return Procesador{Cola: c, Registro: r, Cobrador: k, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), Contar: func(Resultado) {}}, c, r, k
}

func verificar(t *testing.T, obtenido, esperado Resultado, c *colaFalsa, borrados int, k *cobradorFalso, cobros int) {
	t.Helper()
	if obtenido != esperado || c.borrados != borrados || k.cobros != cobros {
		t.Fatalf("resultado %q, borrados %d, cobros %d; se esperaba %q, %d, %d", obtenido, c.borrados, k.cobros, esperado, borrados, cobros)
	}
}

const valido = `{"id":"p1","cliente":"ana","total":100}`

func TestUnPedidoRepetidoSeCobraUnaVez(t *testing.T) {
	p, c, _, k := nuevo()
	verificar(t, p.Atender(t.Context(), Mensaje{Cuerpo: valido, Intentos: 1}), Cobrado, c, 1, k, 1)
	verificar(t, p.Atender(t.Context(), Mensaje{Cuerpo: valido, Intentos: 1}), Duplicado, c, 2, k, 1)
}

func TestUnMensajeInvalidoNoSeBorra(t *testing.T) {
	for _, cuerpo := range []string{`{`, `{"id":"p1","cliente":"ana","total":0}`, `{"total":5}`} {
		p, c, _, k := nuevo()
		verificar(t, p.Atender(t.Context(), Mensaje{Cuerpo: cuerpo, Intentos: 1}), Invalido, c, 0, k, 0)
	}
}

func TestSiFallaElCobroSePuedeReintentar(t *testing.T) {
	p, c, _, k := nuevo()
	k.err = errors.New("sin conexión")
	verificar(t, p.Atender(t.Context(), Mensaje{Cuerpo: valido, Intentos: 2}), Fallido, c, 0, k, 0)
	if len(c.pospuestos) != 1 || c.pospuestos[0] != 4*time.Second {
		t.Fatalf("esperas: %v", c.pospuestos)
	}
	k.err = nil
	verificar(t, p.Atender(t.Context(), Mensaje{Cuerpo: valido, Intentos: 3}), Cobrado, c, 1, k, 1)
}

func TestNoTocaUnPedidoQueOtroEstaProcesando(t *testing.T) {
	p, c, r, k := nuevo()
	r.estado["p1"] = EnCurso
	verificar(t, p.Atender(t.Context(), Mensaje{Cuerpo: valido, Intentos: 1}), Ocupado, c, 0, k, 0)
}

func TestSinRegistroNoSeCobra(t *testing.T) {
	p, c, r, k := nuevo()
	r.err = errors.New("valkey caído")
	verificar(t, p.Atender(t.Context(), Mensaje{Cuerpo: valido, Intentos: 1}), Fallido, c, 0, k, 0)
}

func TestAlApagarTerminaLoQueEstabaRecibiendo(t *testing.T) {
	p, c, _, k := nuevo()
	ctx, apagar := context.WithCancel(t.Context())
	c.recibir = func(context.Context) []Mensaje {
		apagar() // La señal llega mientras espera; la cola entrega justo después.
		return []Mensaje{{Cuerpo: valido, Intentos: 1}}
	}
	p.Escuchar(ctx)
	verificar(t, Cobrado, Cobrado, c, 1, k, 1)
}

func TestLaEsperaCreceConUnMaximo(t *testing.T) {
	for intento, segundos := range map[int]int{0: 2, 1: 2, 2: 4, 5: 32, 6: 60, 50: 60} {
		if e := Espera(intento); e != time.Duration(segundos)*time.Second {
			t.Errorf("intento %d: %v", intento, e)
		}
	}
}
