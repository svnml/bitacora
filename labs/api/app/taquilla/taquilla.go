// Package taquilla es la puerta del público: recibe una compra y le pide a la API que la guarde.
package taquilla

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"go.opentelemetry.io/contrib/instrumentation/github.com/gin-gonic/gin/otelgin"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
	"go.opentelemetry.io/otel/trace"
)

type taquilla struct {
	api, token string
	cliente    *http.Client
	log        *slog.Logger
}

// Rutas arma el servidor. "api" es la dirección de la API de entradas.
func Rutas(api, token string, log *slog.Logger) *gin.Engine {
	t := taquilla{api: api, token: token, log: log,
		// Este transporte crea un tramo por cada petición que sale, y le agrega la cabecera traceparent.
		cliente: &http.Client{Timeout: 4 * time.Second, Transport: otelhttp.NewTransport(http.DefaultTransport)}}
	r := gin.New()
	r.Use(gin.CustomRecoveryWithWriter(nil, func(c *gin.Context, causa any) {
		log.ErrorContext(c.Request.Context(), "panic", "causa", fmt.Sprint(causa))
		c.AbortWithStatus(http.StatusInternalServerError)
	}))
	r.GET("/salud", func(c *gin.Context) { c.String(http.StatusOK, "ok") })
	publico := r.Group("/", otelgin.Middleware("taquilla"), t.registrar)
	publico.POST("/comprar/:funcion", t.comprar)
	publico.GET("/cartelera", t.cartelera)
	return r
}

// registrar devuelve el id de la traza al cliente y escribe una línea por petición.
func (t taquilla) registrar(c *gin.Context) {
	inicio, ctx := time.Now(), c.Request.Context()
	c.Header("X-Traza", trace.SpanContextFromContext(ctx).TraceID().String())
	c.Next()
	nivel := slog.LevelInfo
	if c.Writer.Status() >= 500 {
		nivel = slog.LevelError
	}
	t.log.Log(ctx, nivel, "peticion", "metodo", c.Request.Method, "ruta", c.Request.URL.Path,
		"codigo", c.Writer.Status(), "ms", time.Since(inicio).Milliseconds(), "error", c.Errors.String())
}

// comprar mira la función y después reserva. Son dos peticiones a la API dentro de la misma traza.
func (t taquilla) comprar(c *gin.Context) {
	ruta := "/v1/funciones/" + c.Param("funcion")
	if codigo, cuerpo, err := t.pedir(c.Request.Context(), http.MethodGet, ruta, nil); err != nil || codigo != http.StatusOK {
		responder(c, codigo, cuerpo, err)
		return
	}
	pedido, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 16<<10))
	if err != nil {
		c.AbortWithStatus(http.StatusRequestEntityTooLarge)
		return
	}
	codigo, cuerpo, err := t.pedir(c.Request.Context(), http.MethodPost, ruta+"/reservas", pedido)
	responder(c, codigo, cuerpo, err)
}

// cartelera junta los datos de todas las funciones.
func (t taquilla) cartelera(c *gin.Context) {
	codigo, cuerpo, err := t.pedir(c.Request.Context(), http.MethodGet, "/v1/funciones", nil)
	if err != nil || codigo != http.StatusOK {
		responder(c, codigo, cuerpo, err)
		return
	}
	var lista struct{ Funciones []struct{ ID int64 } }
	if err := json.Unmarshal(cuerpo, &lista); err != nil {
		responder(c, 0, nil, err)
		return
	}
	detalle := []json.RawMessage{}
	for _, f := range lista.Funciones {
		codigo, cuerpo, err := t.pedir(c.Request.Context(), http.MethodGet, fmt.Sprintf("/v1/funciones/%d", f.ID), nil)
		if err != nil || codigo != http.StatusOK {
			responder(c, codigo, cuerpo, err)
			return
		}
		detalle = append(detalle, cuerpo)
	}
	c.JSON(http.StatusOK, gin.H{"funciones": detalle})
}

// pedir llama a la API. El contexto lleva la traza: sin él, la API empezaría una nueva.
func (t taquilla) pedir(ctx context.Context, metodo, ruta string, cuerpo []byte) (int, []byte, error) {
	peticion, err := http.NewRequestWithContext(ctx, metodo, t.api+ruta, bytes.NewReader(cuerpo))
	if err != nil {
		return 0, nil, err
	}
	peticion.Header.Set("Authorization", "Bearer "+t.token)
	respuesta, err := t.cliente.Do(peticion)
	if err != nil {
		return 0, nil, err
	}
	defer respuesta.Body.Close()
	datos, err := io.ReadAll(respuesta.Body)
	return respuesta.StatusCode, datos, err
}

// responder pasa la respuesta de la API tal cual. Si no hubo respuesta, es un 502.
func responder(c *gin.Context, codigo int, cuerpo []byte, err error) {
	if err != nil {
		_ = c.Error(err)
		c.AbortWithStatusJSON(http.StatusBadGateway, gin.H{"title": "Bad Gateway", "status": 502, "detail": "la API no respondió"})
		return
	}
	c.Data(codigo, "application/json", cuerpo)
	c.Abort()
}
