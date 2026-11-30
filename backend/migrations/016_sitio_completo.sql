-- Fase 4: todo el contenido de sadojtours.com se maneja desde el sistema.
-- - Solicitudes que llegan de la página: cotizaciones de vuelo y mensajes de contacto (con seguimiento en el panel).
-- - Contenido: datos generales (configuracion 'sitio_general'), Nosotros, galería, rutas de vuelo,
--   preguntas frecuentes y páginas de políticas.
-- Reutiliza las tablas sitio_* que ya leía la página y solo les agrega columnas.
-- db-init.js lo aplica de forma idempotente al arrancar el servidor.
-- (Sin punto y coma ni guiones dobles dentro de textos: el aplicador separa por punto y coma.)

-- Cotizaciones de vuelo. Estados: pendiente | contactado | cotizada | vendida | descartada
ALTER TABLE sitio_flight_quotes
  ADD COLUMN IF NOT EXISTS correo VARCHAR(150) NULL,
  ADD COLUMN IF NOT EXISTS precio_cotizado DECIMAL(10,2) NULL,
  ADD COLUMN IF NOT EXISTS divisa VARCHAR(3) NULL,
  ADD COLUMN IF NOT EXISTS nota_interna TEXT NULL,
  ADD COLUMN IF NOT EXISTS atendida_por VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS estado_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS ip VARCHAR(45) NULL,
  ADD INDEX IF NOT EXISTS idx_estado (estado),
  ADD INDEX IF NOT EXISTS idx_creado (creado_en),
  ADD INDEX IF NOT EXISTS idx_ip (ip, creado_en);

-- Mensajes de contacto. Estados: pendiente | leido | respondido | archivado
ALTER TABLE sitio_contact_messages
  ADD COLUMN IF NOT EXISTS correo VARCHAR(150) NULL,
  ADD COLUMN IF NOT EXISTS nota_interna TEXT NULL,
  ADD COLUMN IF NOT EXISTS atendida_por VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS estado_at DATETIME NULL,
  ADD COLUMN IF NOT EXISTS ip VARCHAR(45) NULL,
  ADD INDEX IF NOT EXISTS idx_estado (estado),
  ADD INDEX IF NOT EXISTS idx_creado (creado_en),
  ADD INDEX IF NOT EXISTS idx_ip (ip, creado_en);

-- Rutas de vuelo con precio de referencia ("desde US$ X")
ALTER TABLE sitio_flight_routes
  ADD COLUMN IF NOT EXISTS activo TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS actualizado_por VARCHAR(50) NULL,
  ADD COLUMN IF NOT EXISTS updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP;

-- Galería: fotos = JSON [{ url, descripcion }] con urls de /api/public/archivos/:id
ALTER TABLE sitio_gallery_albums
  ADD COLUMN IF NOT EXISTS descripcion TEXT NULL,
  ADD COLUMN IF NOT EXISTS orden INT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS viaje_id INT NULL,
  ADD COLUMN IF NOT EXISTS actualizado_por VARCHAR(50) NULL;

-- Nosotros (una sola fila, id = 1)
ALTER TABLE sitio_about_content
  ADD COLUMN IF NOT EXISTS actualizado_por VARCHAR(50) NULL;
INSERT IGNORE INTO sitio_about_content (id, stats, equipo) VALUES (1, '[]', '[]');

-- Preguntas frecuentes
CREATE TABLE IF NOT EXISTS sitio_faq (
  id INT AUTO_INCREMENT PRIMARY KEY,
  pregunta VARCHAR(300) NOT NULL,
  respuesta TEXT NOT NULL,
  categoria VARCHAR(60) NULL,
  orden INT NOT NULL DEFAULT 0,
  publicado TINYINT(1) NOT NULL DEFAULT 1,
  actualizado_por VARCHAR(50) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  INDEX idx_orden (orden)
);

-- Páginas de texto: políticas de cancelación y pagos, términos, privacidad... (contenido en Markdown)
CREATE TABLE IF NOT EXISTS sitio_paginas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(80) NOT NULL,
  titulo VARCHAR(150) NOT NULL,
  contenido MEDIUMTEXT NULL,
  orden INT NOT NULL DEFAULT 0,
  publicado TINYINT(1) NOT NULL DEFAULT 0,
  actualizado_por VARCHAR(50) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_slug (slug)
);

-- Páginas base sin publicar, para que el equipo solo tenga que escribirlas
INSERT IGNORE INTO sitio_paginas (slug, titulo, orden) VALUES
  ('politica-cancelacion', 'Política de cancelación', 1),
  ('politica-pagos', 'Política de pagos', 2),
  ('terminos', 'Términos y condiciones', 3),
  ('privacidad', 'Política de privacidad', 4);
