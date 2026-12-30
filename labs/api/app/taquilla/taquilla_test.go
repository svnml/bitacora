package taquilla

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"bitacora/entradas/trazas"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
)

// probar pide algo a la taquilla con una API falsa, y devuelve lo que la API recibió en "traceparent".
func probar(t *testing.T, metodo, ruta string, codigo int) (*httptest.ResponseRecorder, []string, tracetest.SpanStubs) {
	t.Helper()
	var mu sync.Mutex
	var cabeceras []string
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		cabeceras = append(cabeceras, r.Header.Get("traceparent"))
		w.WriteHeader(codigo)
		_, _ = io.WriteString(w, `{"funciones":[{"id":1},{"id":2}]}`)
	}))
	defer api.Close()
	memoria := tracetest.NewInMemoryExporter()
	otel.SetTracerProvider(trace.NewTracerProvider(trace.WithSyncer(memoria)))
	otel.SetTextMapPropagator(trazas.Propagador())
	w := httptest.NewRecorder()
	Rutas(api.URL, "x", trazas.Log(io.Discard)).ServeHTTP(w, httptest.NewRequest(metodo, ruta, strings.NewReader(`{}`)))
	return w, cabeceras, memoria.GetSpans()
}

func TestLaTrazaLlegaALaAPI(t *testing.T) {
	w, cabeceras, tramos := probar(t, "POST", "/comprar/1", 200)
	id := w.Header().Get("X-Traza")
	if w.Code != 200 || len(cabeceras) != 2 || len(tramos) != 3 {
		t.Fatalf("código %d, cabeceras %v, tramos %d", w.Code, cabeceras, len(tramos))
	}
	for _, c := range cabeceras {
		if !strings.HasPrefix(c, "00-"+id+"-") {
			t.Fatalf("la API recibió %q y la traza es %s", c, id)
		}
	}
}

func TestSinPropagarLaAPINoSeEntera(t *testing.T) {
	t.Setenv("PROPAGAR", "no")
	if _, cabeceras, _ := probar(t, "POST", "/comprar/1", 200); cabeceras[0] != "" {
		t.Fatal(cabeceras)
	}
}

func TestSiLaAPIRechazaNoSigue(t *testing.T) {
	if w, cabeceras, _ := probar(t, "POST", "/comprar/9", 404); w.Code != 404 || len(cabeceras) != 1 {
		t.Fatal(w.Code, cabeceras)
	}
}

func TestCartelera(t *testing.T) {
	if w, _, _ := probar(t, "GET", "/cartelera", 200); w.Code != 200 || !strings.Contains(w.Body.String(), `"funciones":[`) {
		t.Fatal(w.Code, w.Body.String())
	}
}
