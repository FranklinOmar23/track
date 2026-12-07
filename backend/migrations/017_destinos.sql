-- Destinos de la página: lugares donde se hacen tours o hay resorts, aunque no haya una salida programada.
-- Solo agrega una tabla nueva. db-init.js lo aplica de forma idempotente al arrancar el servidor.
-- (Sin punto y coma ni guiones dobles dentro de textos: el aplicador separa por punto y coma.)
-- tipo: playa | montana | rio | resort | ciudad | internacional
-- que_hacer = JSON [texto] y fotos = JSON [{ url, descripcion }] con urls de /api/public/archivos/:id
-- palabras: palabras separadas por coma para enlazar los viajes publicados que van a ese lugar
CREATE TABLE IF NOT EXISTS sitio_destinos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(100) NOT NULL,
  nombre VARCHAR(150) NOT NULL,
  tipo VARCHAR(20) NOT NULL,
  provincia VARCHAR(80) NULL,
  resumen VARCHAR(300) NULL,
  descripcion TEXT NULL,
  que_hacer TEXT NULL,
  fotos TEXT NULL,
  palabras VARCHAR(255) NULL,
  mejor_epoca VARCHAR(120) NULL,
  distancia VARCHAR(80) NULL,
  orden INT NOT NULL DEFAULT 0,
  destacado TINYINT(1) NOT NULL DEFAULT 0,
  publicado TINYINT(1) NOT NULL DEFAULT 0,
  actualizado_por VARCHAR(50) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_slug (slug),
  INDEX idx_publicado (publicado, destacado, orden),
  INDEX idx_tipo (tipo)
);
