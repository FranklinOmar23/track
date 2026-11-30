-- Pestaña "Página web" del viaje (resto de la Fase 1): contenido de la ficha en sadojtours.com.
-- La ficha vive en sitio_trip_content (la tabla que ya lee la página; id_sistema = id del viaje).
-- db-init.js lo aplica de forma idempotente al arrancar el servidor.

-- Fotos subidas desde el panel (se guardan en la base, como los comprobantes) y servidas en /api/public/archivos/:id
CREATE TABLE IF NOT EXISTS sitio_archivos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(200) NOT NULL,
  mime VARCHAR(100) NOT NULL,
  tamano INT NOT NULL,
  datos MEDIUMBLOB NOT NULL,
  uso VARCHAR(30) NOT NULL DEFAULT 'viaje',   -- viaje | galeria | resena
  viaje_id INT NULL,
  subido_por VARCHAR(50) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_viaje (viaje_id)
);

-- Campos de la ficha que la tabla del sitio no tenía
ALTER TABLE sitio_trip_content
  ADD COLUMN IF NOT EXISTS resumen_corto VARCHAR(140) NULL,
  ADD COLUMN IF NOT EXISTS seo_titulo VARCHAR(70) NULL,
  ADD COLUMN IF NOT EXISTS seo_descripcion VARCHAR(170) NULL,
  ADD COLUMN IF NOT EXISTS plan_pago LONGTEXT NULL,
  ADD COLUMN IF NOT EXISTS actualizado_por VARCHAR(50) NULL;

-- Un viaje publicado desde el panel viejo del sitio queda publicado también para el sistema
UPDATE viajes v JOIN sitio_trip_content s ON s.id_sistema = CAST(v.id AS CHAR)
SET v.web_publicado = 1
WHERE s.publicado = 1 AND v.web_publicado = 0;
