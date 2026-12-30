package adaptadores

import (
	"context"
	"time"

	"github.com/redis/go-redis/v9"

	"bitacora/colas/aplicacion"
	"bitacora/colas/dominio"
)

// Valkey implementa aplicacion.Registro y aplicacion.Cobrador.
type Valkey struct {
	cliente *redis.Client
	plazo   time.Duration // Cuánto dura un reclamo si el consumidor muere sin soltarlo.
	demora  time.Duration // Simula un cobro lento.
}

func NuevoValkey(direccion string, plazo, demora time.Duration) *Valkey {
	// Falla rápido: de reintentar se encarga la cola. Por defecto insiste más que el plazo del mensaje.
	cliente := redis.NewClient(&redis.Options{Addr: direccion, MaxRetries: -1, DialerRetries: 1, DialTimeout: 2 * time.Second})
	return &Valkey{cliente: cliente, plazo: plazo, demora: demora}
}

func clave(id string) string { return "pedido:" + id }

// Reclamar usa SET NX: si dos consumidores lo intentan a la vez, solo uno lo consigue.
func (v *Valkey) Reclamar(ctx context.Context, id string) (aplicacion.Reclamo, error) {
	previo, err := v.cliente.SetArgs(ctx, clave(id), "en curso", redis.SetArgs{Mode: "NX", Get: true, TTL: v.plazo}).Result()
	switch {
	case err == redis.Nil:
		return aplicacion.Libre, nil
	case err != nil:
		return aplicacion.Libre, err
	case previo == "terminado":
		return aplicacion.Terminado, nil
	}
	return aplicacion.EnCurso, nil
}

// Confirmar lo recuerda por 4 días, igual que lo que la cola guarda un mensaje.
func (v *Valkey) Confirmar(ctx context.Context, id string) error {
	return v.cliente.Set(ctx, clave(id), "terminado", 4*24*time.Hour).Err()
}

func (v *Valkey) Soltar(ctx context.Context, id string) error {
	return v.cliente.Del(ctx, clave(id)).Err()
}

// Cobrar anota el cobro. Cuenta las veces para que un cobro doble quede a la vista.
func (v *Valkey) Cobrar(ctx context.Context, p dominio.Pedido) error {
	time.Sleep(v.demora)
	return v.cliente.HIncrBy(ctx, "cobros", p.ID, 1).Err()
}

// Cobros devuelve cuántas veces se cobró cada pedido.
func (v *Valkey) Cobros(ctx context.Context) (map[string]string, error) {
	return v.cliente.HGetAll(ctx, "cobros").Result()
}

// SinRegistro deja pasar todo. Existe para ver qué ocurre sin idempotencia.
type SinRegistro struct{}

func (SinRegistro) Reclamar(context.Context, string) (aplicacion.Reclamo, error) {
	return aplicacion.Libre, nil
}
func (SinRegistro) Confirmar(context.Context, string) error { return nil }
func (SinRegistro) Soltar(context.Context, string) error    { return nil }
