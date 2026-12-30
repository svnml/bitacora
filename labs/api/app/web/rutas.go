// Package web traduce entre HTTP y el dominio, con Gin.
package web

import (
	"log/slog"
	"time"

	"bitacora/entradas/dominio"

	"github.com/gin-gonic/gin"
	"github.com/gin-gonic/gin/binding"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"go.opentelemetry.io/contrib/instrumentation/github.com/gin-gonic/gin/otelgin"
)

// Config es lo que cambia entre ambientes.
type Config struct {
	Token string
	Plazo time.Duration
	// Cerrando avisa que el pod se está apagando, para dejar de recibir peticiones.
	Cerrando func() bool
}

type api struct {
	repo dominio.Repositorio
	cfg  Config
}

// Rutas arma el servidor: primero lo que pasa en todas las peticiones, después cada dirección.
func Rutas(repo dominio.Repositorio, cfg Config, log *slog.Logger) *gin.Engine {
	binding.EnableDecoderDisallowUnknownFields = true
	a := api{repo: repo, cfg: cfg}
	registro := prometheus.NewRegistry()

	r := gin.New()
	r.HandleMethodNotAllowed = true
	_ = r.SetTrustedProxies(nil)
	r.Use(identificar(), otelgin.Middleware("api", otelgin.WithFilter(esDelPublico)), registrar(log), medir(registro), recuperar(log))
	r.NoRoute(func(c *gin.Context) { responderError(c, 404, "esa dirección no existe") })
	r.NoMethod(func(c *gin.Context) { responderError(c, 405, "esa dirección no acepta "+c.Request.Method) })

	r.GET("/salud", func(c *gin.Context) { c.String(200, "ok") })
	r.GET("/listo", a.listo)
	r.GET("/metrics", gin.WrapH(promhttp.HandlerFor(registro, promhttp.HandlerOpts{})))

	v1 := r.Group("/v1", limitar(cfg.Plazo))
	v1.GET("/funciones", a.listarFunciones)
	v1.GET("/funciones/:id", a.verFuncion)
	v1.POST("/funciones/:id/reservas", exigirToken(cfg.Token), a.reservar)
	return r
}
