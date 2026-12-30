package web

import (
	"context"
	"errors"
	"net/http"
	"strconv"

	"bitacora/entradas/dominio"

	"github.com/gin-gonic/gin"
)

type pedidoReserva struct {
	Cliente  string `json:"cliente"`
	Asientos int    `json:"asientos"`
}

func (a api) reservar(c *gin.Context) {
	id, ok := numero(c, c.Param("id"), "el id de la función")
	if !ok {
		return
	}
	var pedido pedidoReserva
	if err := c.ShouldBindJSON(&pedido); err != nil {
		responderError(c, http.StatusBadRequest, "el cuerpo no es el JSON esperado: "+err.Error())
		return
	}
	reserva := dominio.Reserva{FuncionID: id, Cliente: pedido.Cliente, Asientos: pedido.Asientos}
	if err := reserva.Validar(); err != nil {
		fallar(c, err)
		return
	}
	guardada, repetida, err := a.repo.Reservar(c.Request.Context(), reserva, c.GetHeader("Idempotency-Key"))
	if err != nil {
		fallar(c, err)
		return
	}
	if repetida {
		c.JSON(http.StatusOK, guardada)
		return
	}
	c.JSON(http.StatusCreated, guardada)
}

func (a api) listarFunciones(c *gin.Context) {
	despues, ok := numero(c, c.DefaultQuery("despues", "0"), "despues")
	if !ok {
		return
	}
	limite, ok := numero(c, c.DefaultQuery("limite", "20"), "limite")
	if !ok {
		return
	}
	// Se pide una de más para saber si hay otra página, sin contar la tabla completa.
	tope := int(min(max(limite, 1), 100))
	funciones, err := a.repo.Funciones(c.Request.Context(), despues, tope+1)
	if err != nil {
		fallar(c, err)
		return
	}
	var siguiente *int64
	if len(funciones) > tope {
		funciones = funciones[:tope]
		siguiente = &funciones[tope-1].ID
	}
	c.JSON(http.StatusOK, gin.H{"funciones": funciones, "siguiente": siguiente})
}

func (a api) verFuncion(c *gin.Context) {
	id, ok := numero(c, c.Param("id"), "el id de la función")
	if !ok {
		return
	}
	funcion, err := a.repo.Funcion(c.Request.Context(), id)
	if err != nil {
		fallar(c, err)
		return
	}
	c.JSON(http.StatusOK, funcion)
}

func (a api) listo(c *gin.Context) {
	if a.cfg.Cerrando() {
		responderError(c, http.StatusServiceUnavailable, "apagándose")
		return
	}
	if err := a.repo.Listo(c.Request.Context()); err != nil {
		fallar(c, err)
		return
	}
	c.String(http.StatusOK, "ok")
}

func numero(c *gin.Context, texto, nombre string) (int64, bool) {
	n, err := strconv.ParseInt(texto, 10, 64)
	if err != nil || n < 0 {
		responderError(c, http.StatusBadRequest, nombre+" debe ser un número entero")
		return 0, false
	}
	return n, true
}

// fallar elige el código HTTP. Lo que no reconoce es un 500, y su detalle va solo al log.
func fallar(c *gin.Context, err error) {
	switch {
	case errors.Is(err, context.Canceled):
		c.AbortWithStatus(499) // El cliente se fue: nadie va a leer la respuesta.
	case errors.Is(err, dominio.ErrInvalida), errors.Is(err, dominio.ErrClaveReusada):
		responderError(c, http.StatusUnprocessableEntity, err.Error())
	case errors.Is(err, dominio.ErrNoExiste):
		responderError(c, http.StatusNotFound, err.Error())
	case errors.Is(err, dominio.ErrSinCupo):
		responderError(c, http.StatusConflict, err.Error())
	case errors.Is(err, dominio.ErrSinBase):
		_ = c.Error(err)
		c.Header("Retry-After", "2")
		responderError(c, http.StatusServiceUnavailable, "vuelve a intentarlo en unos segundos")
	default:
		_ = c.Error(err)
		responderError(c, http.StatusInternalServerError, "error interno")
	}
}

// responderError usa el formato estándar de errores HTTP, RFC 9457.
func responderError(c *gin.Context, codigo int, detalle string) {
	c.Header("Content-Type", "application/problem+json")
	c.AbortWithStatusJSON(codigo, gin.H{
		"title": http.StatusText(codigo), "status": codigo, "detail": detalle, "peticion": c.GetString(claveID),
	})
}
