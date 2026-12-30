FROM golang:1.27-alpine AS build
WORKDIR /app
COPY go.mod go.sum ./
RUN --mount=type=cache,target=/go/pkg/mod go mod download
COPY . .
RUN --mount=type=cache,target=/go/pkg/mod --mount=type=cache,target=/root/.cache/go-build \
  CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /colas .

# Un binario de Go no necesita sistema operativo: sin shell ni paquetes que parchar.
FROM scratch
COPY --from=build /colas /colas
USER 65532
ENTRYPOINT ["/colas"]
