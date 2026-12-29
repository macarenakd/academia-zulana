-- Base de datos de Academia Zulana (Cloudflare D1)
-- Cada alumno, curso, inscripción, pago y ajuste es un registro aparte,
-- así dos dispositivos pueden cargar cosas a la vez sin pisarse.
CREATE TABLE IF NOT EXISTS registros (
  col     TEXT NOT NULL,
  id      TEXT NOT NULL,
  json    TEXT,                       -- vacío cuando está borrado
  rev     INTEGER NOT NULL,           -- número de cambio, siempre creciente
  por     INTEGER,                    -- usuario que hizo el último cambio
  fecha   INTEGER NOT NULL,
  PRIMARY KEY (col, id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS registros_rev ON registros (rev);

CREATE TABLE IF NOT EXISTS meta (clave TEXT PRIMARY KEY, valor INTEGER NOT NULL);
INSERT OR IGNORE INTO meta VALUES ('rev', 0);

CREATE TABLE IF NOT EXISTS usuarios (
  id     INTEGER PRIMARY KEY,
  email  TEXT NOT NULL UNIQUE,
  nombre TEXT NOT NULL,
  rol    TEXT NOT NULL CHECK (rol IN ('admin', 'usuario')),
  sal    TEXT NOT NULL,
  hash   TEXT NOT NULL,
  creado INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sesiones (
  hash    TEXT PRIMARY KEY,
  usuario INTEGER NOT NULL,
  vence   INTEGER NOT NULL
);
-- Códigos de un solo uso para crear una cuenta o cambiar una contraseña olvidada
CREATE TABLE IF NOT EXISTS invitaciones (
  hash  TEXT PRIMARY KEY,
  email TEXT,
  rol   TEXT NOT NULL CHECK (rol IN ('admin', 'usuario')),
  vence INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS intentos (clave TEXT NOT NULL, fecha INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS intentos_clave ON intentos (clave, fecha);
