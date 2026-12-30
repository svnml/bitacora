package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

var errUso = errors.New("usa: carga reservar CANTIDAD FUNCION | carga comprar CANTIDAD FUNCION | carga leer DURACION")

// carga hace de muchos clientes a la vez y cuenta las respuestas.
func carga(ctx context.Context, args []string) error {
	if len(args) < 2 {
		return errUso
	}
	c := cliente{base: os.Getenv("API_URL"), cuenta: map[string]int{}, http: &http.Client{Timeout: 5 * time.Second,
		// Una conexión nueva por petición, como clientes distintos.
		Transport: &http.Transport{DisableKeepAlives: true}}}
	inicio := time.Now()
	var grupo sync.WaitGroup
	switch args[0] {
	case "reservar", "comprar":
		cantidad, err := strconv.Atoi(args[1])
		if err != nil || len(args) < 3 {
			return errUso
		}
		ruta := "/v1/funciones/" + args[2] + "/reservas"
		if args[0] == "comprar" {
			c.base, ruta = "http://taquilla", "/comprar/"+args[2]
		}
		for i := range cantidad {
			grupo.Go(func() {
				c.pedir(ctx, "POST", ruta, fmt.Sprintf(`{"cliente":"cliente-%d","asientos":1}`, i))
			})
		}
	case "leer":
		dura, err := time.ParseDuration(args[1])
		if err != nil {
			return errUso
		}
		for range 10 {
			grupo.Go(func() {
				for time.Since(inicio) < dura && ctx.Err() == nil {
					c.pedir(ctx, "GET", "/v1/funciones", "")
					time.Sleep(20 * time.Millisecond)
				}
			})
		}
	default:
		return errUso
	}
	grupo.Wait()
	for _, r := range slices.Sorted(maps.Keys(c.cuenta)) {
		fmt.Printf("%5d  %s\n", c.cuenta[r], r)
	}
	fmt.Printf("en %s; la más lenta, %s\n", time.Since(inicio).Round(10*time.Millisecond), c.lenta.Round(time.Millisecond))
	if c.traza != "" {
		fmt.Println("traza de la más lenta:", c.traza)
	}
	return nil
}

type cliente struct {
	base   string
	http   *http.Client
	mu     sync.Mutex
	cuenta map[string]int
	lenta  time.Duration
	traza  string
}

func (c *cliente) pedir(ctx context.Context, metodo, ruta, cuerpo string) {
	resultado, traza, inicio := "sin respuesta", "", time.Now()
	peticion, err := http.NewRequestWithContext(ctx, metodo, c.base+ruta, strings.NewReader(cuerpo))
	if err == nil {
		peticion.Header.Set("Authorization", "Bearer "+os.Getenv("TOKEN"))
		var respuesta *http.Response
		if respuesta, err = c.http.Do(peticion); err == nil {
			_, _ = io.Copy(io.Discard, respuesta.Body)
			respuesta.Body.Close()
			resultado, traza = respuesta.Status, respuesta.Header.Get("X-Traza")
		}
	}
	if err != nil {
		partes := strings.Split(err.Error(), ": ")
		resultado += ": " + partes[len(partes)-1]
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.cuenta[resultado]++
	if t := time.Since(inicio); t > c.lenta {
		c.lenta, c.traza = t, traza
	}
}
