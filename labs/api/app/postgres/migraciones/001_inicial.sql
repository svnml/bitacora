CREATE TABLE funciones (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pelicula text NOT NULL,
  empieza  timestamptz NOT NULL,
  cupo     int NOT NULL CHECK (cupo > 0),
  libres   int NOT NULL,
  CHECK (libres BETWEEN 0 AND cupo)
);

CREATE TABLE reservas (
  id         uuid PRIMARY KEY DEFAULT uuidv7(),
  funcion_id bigint NOT NULL REFERENCES funciones,
  cliente    text NOT NULL,
  asientos   int NOT NULL CHECK (asientos BETWEEN 1 AND 6),
  clave      text UNIQUE,
  creada     timestamptz NOT NULL DEFAULT now()
);

-- PostgreSQL no crea índices para las claves foráneas.
CREATE INDEX reservas_funcion ON reservas (funcion_id);
