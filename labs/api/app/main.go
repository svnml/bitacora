// Aquí se arma todo: se lee la configuración, se abre la base y se enciende el servidor.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"sync/atomic"
	"syscall"
	"time"

	"bitacora/entradas/postgres"
	"bitacora/entradas/taquilla"
	"bitacora/entradas/trazas"
	"bitacora/entradas/web"

	"github.com/gin-gonic/gin"
)

func main() {
	ctx, parar := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer parar()
	if err := ejecutar(ctx, os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "Error:", err)
		os.Exit(1)
	}
}

func ejecutar(ctx context.Context, args []string) error {
	orden := ""
	if len(args) > 0 {
		orden = args[0]
	}
	switch orden {
	case "servir":
		return servir(ctx)
	case "taquilla":
		return venderEnTaquilla(ctx)
	case "migrar":
		aplicadas, err := postgres.Migrar(ctx, os.Getenv("BASE_URL"))
		fmt.Println("migraciones nuevas:", len(aplicadas), aplicadas)
		return err
	case "carga":
		return carga(ctx, args[1:])
	case "esperar":
		<-ctx.Done()
		return nil
	}
	return errors.New("usa: servir | taquilla | migrar | carga reservar CANTIDAD FUNCION | carga comprar CANTIDAD FUNCION | carga leer DURACION")
}

func servir(ctx context.Context) error {
	gin.SetMode(gin.ReleaseMode)
	log := trazas.Log(os.Stdout)
	enviarPendiente, err := trazas.Iniciar(ctx, "api", log)
	if err != nil {
		return err
	}
	defer enviarPendiente()
	pool, err := postgres.Abrir(ctx, os.Getenv("BASE_URL"), entero("CONEXIONES", 5))
	if err != nil {
		return err
	}
	defer pool.Close()

	repo := postgres.Repositorio{Pool: pool, SinControl: os.Getenv("CONTROL_CUPO") == "no"}
	if repo.SinControl {
		log.Warn("sin control de cupo: se puede vender de más")
	}
	var cerrando atomic.Bool
	rutas := web.Rutas(repo, web.Config{Token: os.Getenv("TOKEN"), Plazo: duracion("PLAZO", 2*time.Second), Cerrando: cerrando.Load}, log)
	return atender(ctx, rutas, &cerrando, log)
}

// venderEnTaquilla enciende el otro servicio: no toca la base, solo le habla a la API.
func venderEnTaquilla(ctx context.Context) error {
	gin.SetMode(gin.ReleaseMode)
	log := trazas.Log(os.Stdout)
	enviarPendiente, err := trazas.Iniciar(ctx, "taquilla", log)
	if err != nil {
		return err
	}
	defer enviarPendiente()
	return atender(ctx, taquilla.Rutas(os.Getenv("API_URL"), os.Getenv("TOKEN"), log), new(atomic.Bool), log)
}

// atender enciende el servidor y espera el aviso de apagado.
func atender(ctx context.Context, rutas http.Handler, cerrando *atomic.Bool, log *slog.Logger) error {
	servidor := &http.Server{
		Addr: ":8080", Handler: rutas,
		ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second,
		WriteTimeout: 10 * time.Second, IdleTimeout: time.Minute,
	}
	fallo := make(chan error, 1)
	go func() { fallo <- servidor.ListenAndServe() }()
	log.Info("escuchando", "direccion", servidor.Addr)

	select {
	case err := <-fallo:
		return err
	case <-ctx.Done():
	}
	return apagar(servidor, cerrando, duracion("PAUSA_CIERRE", 5*time.Second), log)
}

// apagar deja de recibir y termina lo que está en curso. La pausa da tiempo a que
// Kubernetes saque al pod del Service: hasta entonces siguen llegando peticiones.
func apagar(servidor *http.Server, cerrando *atomic.Bool, pausa time.Duration, log *slog.Logger) error {
	cerrando.Store(true)
	log.Info("apagando", "pausa", pausa.String())
	time.Sleep(pausa)
	ctx, cancelar := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancelar()
	return servidor.Shutdown(ctx)
}

func duracion(nombre string, defecto time.Duration) time.Duration {
	if d, err := time.ParseDuration(os.Getenv(nombre)); err == nil {
		return d
	}
	return defecto
}

func entero(nombre string, defecto int) int {
	if n, err := strconv.Atoi(os.Getenv(nombre)); err == nil {
		return n
	}
	return defecto
}
