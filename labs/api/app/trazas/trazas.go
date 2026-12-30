// Package trazas conecta el programa con OpenTelemetry: envía trazas y les pone su id a los logs.
package trazas

import (
	"context"
	"io"
	"log/slog"
	"os"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/propagation"
	"go.opentelemetry.io/otel/sdk/resource"
	"go.opentelemetry.io/otel/sdk/trace"
	oteltrace "go.opentelemetry.io/otel/trace"
)

// Iniciar deja las trazas andando. Devuelve la función que envía lo pendiente antes de salir.
// Sin OTEL_EXPORTER_OTLP_ENDPOINT no hace nada: la API funciona igual sin este lab.
func Iniciar(ctx context.Context, servicio string, log *slog.Logger) (func(), error) {
	if os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT") == "" {
		return func() {}, nil
	}
	exportador, err := otlptracehttp.New(ctx)
	if err != nil {
		return nil, err
	}
	pod, _ := os.Hostname()
	recurso := resource.NewSchemaless(attribute.String("service.name", servicio), attribute.String("k8s.pod.name", pod))
	proveedor := trace.NewTracerProvider(trace.WithBatcher(exportador, trace.WithBatchTimeout(time.Second)), trace.WithResource(recurso))
	otel.SetTracerProvider(proveedor)
	otel.SetTextMapPropagator(Propagador())
	otel.SetErrorHandler(otel.ErrorHandlerFunc(func(err error) { log.Warn("no se pudo enviar la traza", "error", err.Error()) }))
	return func() {
		ctx, cancelar := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancelar()
		_ = proveedor.Shutdown(ctx)
	}, nil
}

// Propagador lee y escribe la cabecera "traceparent", el estándar para pasar la traza entre programas.
// Con PROPAGAR=no la omite. Existe para el lab: así la traza se corta en dos.
func Propagador() propagation.TextMapPropagator {
	if os.Getenv("PROPAGAR") == "no" {
		return propagation.NewCompositeTextMapPropagator()
	}
	return propagation.TraceContext{}
}

// Log escribe JSON y agrega el id de la traza a cada línea que tenga una.
func Log(salida io.Writer) *slog.Logger {
	return slog.New(conTraza{slog.NewJSONHandler(salida, nil)})
}

type conTraza struct{ slog.Handler }

func (h conTraza) Handle(ctx context.Context, linea slog.Record) error {
	if s := oteltrace.SpanContextFromContext(ctx); s.IsValid() {
		linea.AddAttrs(slog.String("trace_id", s.TraceID().String()), slog.String("span_id", s.SpanID().String()))
	}
	return h.Handler.Handle(ctx, linea)
}
