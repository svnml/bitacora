package trazas

import (
	"bytes"
	"context"
	"strings"
	"testing"

	"go.opentelemetry.io/otel/trace"
)

func TestElLogLlevaLaTraza(t *testing.T) {
	var salida bytes.Buffer
	log := Log(&salida)
	log.InfoContext(t.Context(), "sin")
	if strings.Contains(salida.String(), "trace_id") {
		t.Fatal("inventó una traza:", salida.String())
	}
	ctx := trace.ContextWithSpanContext(context.Background(), trace.NewSpanContext(trace.SpanContextConfig{TraceID: trace.TraceID{1}, SpanID: trace.SpanID{2}}))
	log.InfoContext(ctx, "con")
	if !strings.Contains(salida.String(), `"trace_id":"01000000000000000000000000000000","span_id":"0200000000000000"`) {
		t.Fatal(salida.String())
	}
}
