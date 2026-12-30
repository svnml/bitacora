package web

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/prometheus/client_golang/prometheus"
)

const claveID = "peticion"
const maxCuerpo = 16 << 10

// identificar le pone un nombre a cada petición. Sale en el log y en los errores.
func identificar() gin.HandlerFunc {
	return func(c *gin.Context) {
		id := rand.Text()[:10]
		c.Set(claveID, id)
		c.Header("X-Request-ID", id)
		c.Next()
	}
}

// esDelPublico deja fuera lo que preguntan Kubernetes y Prometheus cada pocos segundos: es puro ruido.
func esDelPublico(r *http.Request) bool {
	return r.URL.Path != "/salud" && r.URL.Path != "/listo" && r.URL.Path != "/metrics"
}

// registrar escribe una línea por petición, después de atenderla.
func registrar(log *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		inicio := time.Now()
		c.Next()
		if !esDelPublico(c.Request) {
			return
		}
		nivel := slog.LevelInfo
		if c.Writer.Status() >= 500 {
			nivel = slog.LevelError
		}
		log.Log(c.Request.Context(), nivel, "peticion", "id", c.GetString(claveID), "metodo", c.Request.Method,
			"ruta", c.Request.URL.Path, "codigo", c.Writer.Status(), "ms", time.Since(inicio).Milliseconds(), "error", c.Errors.String())
	}
}

// medir publica cuántas peticiones hubo y cuánto tardaron.
func medir(registro *prometheus.Registry) gin.HandlerFunc {
	duracion := prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Name: "http_peticion_segundos", Help: "Duración de las peticiones.", Buckets: []float64{.005, .01, .05, .1, .5, 1, 2, 5},
	}, []string{"metodo", "ruta", "codigo"})
	registro.MustRegister(duracion)
	return func(c *gin.Context) {
		inicio := time.Now()
		c.Next()
		// FullPath es la plantilla, "/v1/funciones/:id". Con la dirección real habría una serie por cada id.
		duracion.WithLabelValues(c.Request.Method, c.FullPath(), strconv.Itoa(c.Writer.Status())).Observe(time.Since(inicio).Seconds())
	}
}

// recuperar convierte un panic en un 500, para que no se corte la conexión sin respuesta.
func recuperar(log *slog.Logger) gin.HandlerFunc {
	return gin.CustomRecoveryWithWriter(nil, func(c *gin.Context, causa any) {
		log.ErrorContext(c.Request.Context(), "panic", "id", c.GetString(claveID), "causa", fmt.Sprint(causa))
		responderError(c, http.StatusInternalServerError, "error interno")
	})
}

// limitar pone un plazo a cada petición y un tamaño máximo a su cuerpo.
func limitar(plazo time.Duration) gin.HandlerFunc {
	return func(c *gin.Context) {
		ctx, cancelar := context.WithTimeout(c.Request.Context(), plazo)
		defer cancelar()
		c.Request = c.Request.WithContext(ctx)
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxCuerpo)
		c.Next()
	}
}

// exigirToken compara en tiempo constante, para no revelar cuántas letras coinciden.
func exigirToken(token string) gin.HandlerFunc {
	esperado := []byte("Bearer " + token)
	return func(c *gin.Context) {
		if token == "" || subtle.ConstantTimeCompare([]byte(c.GetHeader("Authorization")), esperado) != 1 {
			c.Header("WWW-Authenticate", "Bearer")
			responderError(c, http.StatusUnauthorized, "falta un token válido")
			return
		}
		c.Next()
	}
}
