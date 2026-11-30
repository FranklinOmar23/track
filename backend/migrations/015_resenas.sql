-- Fase 3: reseñas verificadas.
-- Cada pasajero adulto de un viaje cerrado recibe un enlace personal de un solo uso (sadojtours.com/r/<token>).
-- La reseña que llega por ese enlace sale como "Viajero verificado"; todas pasan por moderación antes de publicarse.
-- db-init.js lo aplica de forma idempotente al arrancar el servidor.

CREATE TABLE IF NOT EXISTS resenas_invitaciones (
  id INT AUTO_INCREMENT PRIMARY KEY,
  viaje_id INT NOT NULL,
  persona_id INT NULL,                  -- sin FK: si se borra la persona, la invitación se conserva
  nombre VARCHAR(255) NOT NULL,
  telefono VARCHAR(40) NULL,            -- de la ficha del cliente enlazado, si tiene
  habitacion VARCHAR(10) NULL,
  token VARCHAR(16) NOT NULL,
  expira_at DATETIME NOT NULL,
  enviada_at DATETIME NULL,
  recordada_at DATETIME NULL,
  agradecida_at DATETIME NULL,
  usada_at DATETIME NULL,
  creado_por VARCHAR(50) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_token (token),
  UNIQUE KEY uq_viaje_persona (viaje_id, persona_id),
  CONSTRAINT fk_invitacion_viaje FOREIGN KEY (viaje_id) REFERENCES viajes(id) ON DELETE CASCADE
);

-- Estados: pendiente | aprobada | rechazada. "destacada" es aparte (solo se muestra si además está aprobada).
CREATE TABLE IF NOT EXISTS resenas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  viaje_id INT NULL,
  viaje_nombre VARCHAR(255) NULL,       -- texto que traían las reseñas viejas
  invitacion_id INT NULL,
  nombre VARCHAR(255) NOT NULL,
  iniciales VARCHAR(8) NULL,
  calificacion TINYINT NOT NULL,
  texto TEXT NOT NULL,
  foto_archivo_id INT NULL,             -- sitio_archivos
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
  destacada TINYINT(1) NOT NULL DEFAULT 0,
  verificada TINYINT(1) NOT NULL DEFAULT 0,
  moderada_por VARCHAR(50) NULL,
  moderada_at DATETIME NULL,
  origen VARCHAR(20) NOT NULL DEFAULT 'invitacion',  -- invitacion | migrada
  origen_id CHAR(36) NULL,              -- id en sitio_reviews (migración idempotente)
  ip VARCHAR(45) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_invitacion (invitacion_id),
  UNIQUE KEY uq_origen (origen_id),
  INDEX idx_estado (estado, created_at),
  INDEX idx_viaje (viaje_id, estado),
  CONSTRAINT fk_resena_viaje FOREIGN KEY (viaje_id) REFERENCES viajes(id) ON DELETE SET NULL
);

-- Reseñas viejas de la página: entran sin verificar, con su estado y enlazadas al viaje si el nombre coincide
INSERT IGNORE INTO resenas (nombre, iniciales, viaje_id, viaje_nombre, calificacion, texto, estado, verificada, origen, origen_id, moderada_por, created_at)
SELECT s.nombre, s.iniciales,
       (SELECT v.id FROM viajes v WHERE LOWER(TRIM(v.nombre)) = LOWER(TRIM(s.viaje)) ORDER BY v.id DESC LIMIT 1),
       s.viaje, LEAST(GREATEST(s.calificacion, 1), 5), s.texto,
       CASE LOWER(s.estado) WHEN 'aprobado' THEN 'aprobada' WHEN 'aprobada' THEN 'aprobada'
                            WHEN 'rechazado' THEN 'rechazada' WHEN 'rechazada' THEN 'rechazada' ELSE 'pendiente' END,
       0, 'migrada', s.id, 'migracion', s.creado_en
FROM sitio_reviews s;
