package aplicacion

import (
	"context"
	"log/slog"
	"time"

	"bitacora/colas/dominio"
)

// Resultado es lo que pasó con una entrega. También es la etiqueta de la métrica.
type Resultado string

const (
	Cobrado   Resultado = "cobrado"
	Duplicado Resultado = "duplicado"
	Ocupado   Resultado = "ocupado"
	Invalido  Resultado = "invalido"
	Fallido   Resultado = "fallido"
)

// Procesador es el caso de uso: atender un pedido una sola vez.
type Procesador struct {
	Cola     Cola
	Registro Registro
	Cobrador Cobrador
	Log      *slog.Logger
	Contar   func(Resultado)
}

// Escuchar atiende mensajes hasta que se cancela ctx. Lo que esté en curso se termina, también la
// espera de un mensaje: si se corta, la cola puede entregarlo a una conexión que ya nadie lee.
func (p Procesador) Escuchar(ctx context.Context) {
	enCurso := context.WithoutCancel(ctx)
	for ctx.Err() == nil {
		mensajes, err := p.Cola.Recibir(enCurso)
		if err != nil {
			p.Log.Error("no se pudo leer la cola", "error", err)
			time.Sleep(time.Second)
			continue
		}
		for _, m := range mensajes {
			p.Contar(p.Atender(enCurso, m))
		}
	}
}

// Atender procesa una entrega. Solo borra el mensaje cuando el trabajo quedó hecho.
func (p Procesador) Atender(ctx context.Context, m Mensaje) Resultado {
	pedido, err := dominio.Leer(m.Cuerpo)
	if err != nil {
		p.Log.Warn("mensaje inválido", "intento", m.Intentos, "error", err)
		p.reintentar(ctx, m)
		return Invalido
	}
	log := p.Log.With("pedido", pedido.ID, "intento", m.Intentos)

	reclamo, err := p.Registro.Reclamar(ctx, pedido.ID)
	switch {
	case err != nil:
		log.Error("no se pudo consultar el registro", "error", err)
		p.reintentar(ctx, m)
		return Fallido
	case reclamo == Terminado:
		log.Info("duplicado, no se cobra de nuevo")
		p.borrar(ctx, m)
		return Duplicado
	case reclamo == EnCurso:
		log.Info("otro consumidor lo está procesando")
		p.reintentar(ctx, m)
		return Ocupado
	}

	log.Info("cobrando")
	if err := p.Cobrador.Cobrar(ctx, pedido); err != nil {
		log.Error("no se pudo cobrar", "error", err)
		if err := p.Registro.Soltar(ctx, pedido.ID); err != nil {
			log.Error("no se pudo soltar el pedido", "error", err)
		}
		p.reintentar(ctx, m)
		return Fallido
	}
	// Si el proceso muere justo aquí, el cobro existe pero nadie lo sabe. La guía explica cómo cerrarlo.
	if err := p.Registro.Confirmar(ctx, pedido.ID); err != nil {
		log.Error("cobrado, pero sin confirmar", "error", err)
	}
	p.borrar(ctx, m)
	log.Info("cobrado")
	return Cobrado
}

// Espera crece con cada intento: 2, 4, 8... segundos, con un máximo de un minuto.
func Espera(intento int) time.Duration {
	if intento < 1 {
		intento = 1
	}
	if intento > 5 {
		return time.Minute
	}
	return time.Second << intento
}

func (p Procesador) reintentar(ctx context.Context, m Mensaje) {
	if err := p.Cola.Posponer(ctx, m, Espera(m.Intentos)); err != nil {
		p.Log.Error("no se pudo posponer; volverá cuando venza su plazo", "error", err)
	}
}

func (p Procesador) borrar(ctx context.Context, m Mensaje) {
	if err := p.Cola.Borrar(ctx, m); err != nil {
		p.Log.Error("no se pudo borrar; llegará de nuevo", "error", err)
	}
}
