-- Fase 2 del sitio web: reservas que entran desde sadojtours.com.
-- Incluye lo mínimo de la Fase 1 que las reservas necesitan (publicación, cupo web y tarifas por tipo de habitación).
-- db-init.js lo aplica de forma idempotente al arrancar el servidor.

-- ── Publicación del viaje en la web ──
ALTER TABLE viajes
  ADD COLUMN IF NOT EXISTS web_publicado TINYINT(1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS web_cupo INT NULL,              -- personas que se pueden reservar por la web (NULL = sin cupo web)
  ADD COLUMN IF NOT EXISTS web_reservas_hasta DATE NULL;   -- último día para reservar (NULL = hasta que se cierre)

-- ── Tarifas por tipo de habitación ──
-- precio_adulto es por persona: la habitación se crea con total = precio_adulto × adultos
-- (el sistema reparte el total entre los adultos, ver utils/totales.js).
CREATE TABLE IF NOT EXISTS viaje_tarifas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  viaje_id INT NOT NULL,
  tipo_habitacion ENUM('Single', 'Doble', 'Triple') NOT NULL,
  precio_adulto DECIMAL(12,2) NOT NULL DEFAULT 0,
  precio_nino DECIMAL(12,2) NOT NULL DEFAULT 0,
  max_adultos TINYINT NOT NULL DEFAULT 2,
  max_ninos TINYINT NOT NULL DEFAULT 0,
  activa TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  UNIQUE KEY uq_viaje_tipo (viaje_id, tipo_habitacion),
  CONSTRAINT fk_tarifa_viaje FOREIGN KEY (viaje_id) REFERENCES viajes(id) ON DELETE CASCADE
);

-- ── Reservas web ──
-- Estados: pendiente | contactado | confirmada | rechazada | cancelada | expirada
-- Una reserva pendiente o contactada aparta el cupo hasta hold_hasta. Al convertirla en habitación queda confirmada.
CREATE TABLE IF NOT EXISTS reservas_web (
  id INT AUTO_INCREMENT PRIMARY KEY,
  codigo VARCHAR(20) NOT NULL,                 -- SDJ-26-00043
  token_publico VARCHAR(64) NOT NULL,          -- para que el cliente vea su reserva y suba el comprobante
  viaje_id INT NULL,
  tarifa_id INT NULL,
  tipo_habitacion VARCHAR(10) NULL,
  titular_nombre VARCHAR(150) NOT NULL,
  telefono VARCHAR(40) NOT NULL,
  documento VARCHAR(40) NULL,
  correo VARCHAR(150) NULL,
  nota_cliente TEXT NULL,
  adultos TINYINT NOT NULL DEFAULT 1,
  ninos TINYINT NOT NULL DEFAULT 0,
  total_estimado DECIMAL(12,2) NOT NULL DEFAULT 0,
  divisa VARCHAR(10) NOT NULL DEFAULT 'USD',
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
  hold_hasta DATETIME NULL,
  motivo_rechazo VARCHAR(255) NULL,
  estado_por VARCHAR(50) NULL,
  estado_at DATETIME NULL,
  cliente_id INT NULL,
  habitacion_id INT NULL,
  convertida_por VARCHAR(50) NULL,
  convertida_at DATETIME NULL,
  origen VARCHAR(20) NOT NULL DEFAULT 'web',   -- web | migrada (las migradas no cuentan para el cupo)
  origen_id CHAR(36) NULL,                     -- id en sitio_reservas (migración idempotente)
  ip VARCHAR(45) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NULL,
  UNIQUE KEY uq_codigo (codigo),
  UNIQUE KEY uq_token (token_publico),
  UNIQUE KEY uq_origen (origen_id),
  INDEX idx_viaje_estado (viaje_id, estado),
  INDEX idx_estado_hold (estado, hold_hasta),
  INDEX idx_created (created_at),
  INDEX idx_ip (ip, created_at),
  CONSTRAINT fk_reserva_viaje FOREIGN KEY (viaje_id) REFERENCES viajes(id) ON DELETE SET NULL,
  CONSTRAINT fk_reserva_cliente FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE SET NULL,
  CONSTRAINT fk_reserva_habitacion FOREIGN KEY (habitacion_id) REFERENCES habitaciones(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS reservas_web_pasajeros (
  id INT AUTO_INCREMENT PRIMARY KEY,
  reserva_id INT NOT NULL,
  nombre VARCHAR(150) NOT NULL,
  edad TINYINT NULL,
  es_nino TINYINT(1) NOT NULL DEFAULT 0,
  posicion TINYINT NOT NULL DEFAULT 1,
  INDEX idx_reserva (reserva_id),
  CONSTRAINT fk_pasajero_reserva FOREIGN KEY (reserva_id) REFERENCES reservas_web(id) ON DELETE CASCADE
);

-- De dónde salió cada persona: 'panel' (cargada a mano) o 'web' (convertida desde una reserva)
ALTER TABLE personas ADD COLUMN IF NOT EXISTS origen VARCHAR(10) NOT NULL DEFAULT 'panel';

-- Configuración: horas que se aparta el cupo y edad desde la que se cuenta como adulto
INSERT IGNORE INTO configuracion (clave, valor) VALUES ('reservas_web_hold_horas', '48');
INSERT IGNORE INTO configuracion (clave, valor) VALUES ('reservas_web_edad_adulto', '12');
