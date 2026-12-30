// Aquí se arma todo: se eligen los adaptadores y se entregan al caso de uso.
package main

import (
	"context"
	"crypto/rand"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"slices"
	"strconv"
	"sync"
	"syscall"
	"time"

	"bitacora/colas/adaptadores"
	"bitacora/colas/aplicacion"
)

func main() {
	if err := ejecutar(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "Error:", err)
		os.Exit(1)
	}
}

func ejecutar(args []string) error {
	ctx, parar := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer parar()

	cola, err := adaptadores.NuevaSQS(ctx, os.Getenv("COLA_URL"))
	if err != nil {
		return err
	}
	dlq, err := adaptadores.NuevaSQS(ctx, os.Getenv("DLQ_URL"))
	if err != nil {
		return err
	}
	valkey := adaptadores.NuevoValkey(os.Getenv("VALKEY"), duracion("PLAZO", 10*time.Second), duracion("DEMORA", 0))

	orden := ""
	if len(args) > 0 {
		orden = args[0]
	}
	switch orden {
	case "consumir":
		return consumir(ctx, cola, dlq, valkey)
	case "enviar":
		return enviar(ctx, cola, args[1:])
	case "estado":
		return estado(ctx, cola, dlq, valkey)
	case "devolver":
		return dlq.Devolver(ctx)
	}
	return fmt.Errorf("usa: consumir | enviar pedido|repetido|defectuoso [cantidad] | estado | devolver")
}

func consumir(ctx context.Context, cola, dlq *adaptadores.SQS, valkey *adaptadores.Valkey) error {
	log := slog.New(slog.NewTextHandler(os.Stdout, nil))
	m := &metricas{cuenta: map[aplicacion.Resultado]int{}, dlq: dlq}

	var registro aplicacion.Registro = valkey
	if os.Getenv("IDEMPOTENCIA") == "no" {
		log.Warn("sin registro de pedidos: un duplicado se cobrará dos veces")
		registro = adaptadores.SinRegistro{}
	}

	http.Handle("/metrics", m)
	http.HandleFunc("/salud", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprintln(w, "ok") })
	go func() {
		servidor := &http.Server{Addr: ":8080", ReadHeaderTimeout: 5 * time.Second}
		if err := servidor.ListenAndServe(); err != nil {
			log.Error("servidor http", "error", err)
			os.Exit(1)
		}
	}()

	log.Info("esperando pedidos")
	aplicacion.Procesador{Cola: cola, Registro: registro, Cobrador: valkey, Log: log, Contar: m.contar}.Escuchar(ctx)
	log.Info("detenido sin dejar trabajo a medias")
	return nil
}

func enviar(ctx context.Context, cola *adaptadores.SQS, args []string) error {
	args = append(args, "pedido", "1")
	cantidad := 1
	if n, err := strconv.Atoi(args[1]); err == nil {
		cantidad = n
	}
	for range cantidad {
		id := "p-" + rand.Text()[:6]
		cuerpo, veces := fmt.Sprintf(`{"id":%q,"cliente":"ana","total":100}`, id), 1
		switch args[0] {
		case "pedido":
		case "repetido":
			veces = 2
		case "defectuoso":
			cuerpo = fmt.Sprintf(`{"id":%q,"cliente":"ana","total":-1}`, id)
		default:
			return fmt.Errorf("no sé enviar %q; usa pedido, repetido o defectuoso", args[0])
		}
		for range veces {
			if err := cola.Enviar(ctx, cuerpo); err != nil {
				return err
			}
		}
		fmt.Println("enviado", cuerpo)
	}
	return nil
}

func estado(ctx context.Context, cola, dlq *adaptadores.SQS, valkey *adaptadores.Valkey) error {
	esperando, enProceso, err := cola.Estado(ctx)
	if err != nil {
		return err
	}
	apartados, _, err := dlq.Estado(ctx)
	if err != nil {
		return err
	}
	fmt.Printf("cola       %d esperando, %d en proceso\ndlq        %d\n", esperando, enProceso, apartados)
	cobros, err := valkey.Cobros(ctx)
	if err != nil {
		return err
	}
	var dobles []string
	for id, n := range cobros {
		if n != "1" {
			dobles = append(dobles, id+" x"+n)
		}
	}
	slices.Sort(dobles)
	fmt.Printf("cobrados   %d\nde más     %v\n", len(cobros), dobles)
	return nil
}

func duracion(nombre string, defecto time.Duration) time.Duration {
	if d, err := time.ParseDuration(os.Getenv(nombre)); err == nil {
		return d
	}
	return defecto
}

// metricas publica los contadores en el formato de texto de Prometheus.
type metricas struct {
	mu     sync.Mutex
	cuenta map[aplicacion.Resultado]int
	dlq    *adaptadores.SQS
}

func (m *metricas) contar(r aplicacion.Resultado) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.cuenta[r]++
}

func (m *metricas) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	fmt.Fprintln(w, "# TYPE colas_mensajes_total counter")
	m.mu.Lock()
	for _, x := range []aplicacion.Resultado{aplicacion.Cobrado, aplicacion.Duplicado, aplicacion.Ocupado, aplicacion.Invalido, aplicacion.Fallido} {
		fmt.Fprintf(w, "colas_mensajes_total{resultado=%q} %d\n", x, m.cuenta[x])
	}
	m.mu.Unlock()
	ctx, cancelar := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancelar()
	if n, _, err := m.dlq.Estado(ctx); err == nil {
		fmt.Fprintf(w, "# TYPE colas_dlq_mensajes gauge\ncolas_dlq_mensajes %d\n", n)
	}
}
