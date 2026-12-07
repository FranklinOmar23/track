-- Próximos viajes: salidas que vienen pero todavía no tienen fecha (sección "Próximos viajes" de la página).
-- El cliente marca "Me interesa" con su correo y teléfono; cuando el viaje tiene fecha se le avisa por correo.
-- Solo agrega dos tablas nuevas. db-init.js lo aplica de forma idempotente al arrancar el servidor.
-- (Sin punto y coma ni guiones dobles dentro de textos: el aplicador separa por punto y coma.)
-- tipo: playa | montana | rio | resort | internacional
-- cuando: texto libre con la época aproximada (Marzo, Semana Santa, Verano)
-- fotos = JSON [{ url, descripcion }] con urls de /api/public/archivos/:id
-- viaje_id: el viaje real del sistema cuando ya se programa (opcional)
-- avisado_at: cuándo se avisó a los interesados que ya tiene fecha
CREATE TABLE IF NOT EXISTS sitio_proximos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slug VARCHAR(100) NOT NULL,
  nombre VARCHAR(150) NOT NULL,
  tipo VARCHAR(20) NOT NULL,
  destino VARCHAR(150) NULL,
  anio SMALLINT NOT NULL,
  cuando VARCHAR(80) NULL,
  resumen VARCHAR(300) NULL,
  descripcion TEXT NULL,
  precio_estimado VARCHAR(80) NULL,
  fotos TEXT NULL,
  viaje_id INT NULL,
  fecha_inicio DATE NULL,
  fecha_fin DATE NULL,
  avisado_at DATETIME NULL,
  orden INT NOT NULL DEFAULT 0,
  publicado TINYINT(1) NOT NULL DEFAULT 0,
  actualizado_por VARCHAR(50) NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_slug (slug),
  INDEX idx_publicado (publicado, anio, orden),
  CONSTRAINT fk_proximo_viaje FOREIGN KEY (viaje_id) REFERENCES viajes(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS sitio_interesados (
  id INT AUTO_INCREMENT PRIMARY KEY,
  proximo_id INT NOT NULL,
  nombre VARCHAR(150) NULL,
  correo VARCHAR(150) NOT NULL,
  telefono VARCHAR(40) NOT NULL,
  ip VARCHAR(45) NULL,
  avisado_at DATETIME NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_proximo_correo (proximo_id, correo),
  INDEX idx_pendientes (proximo_id, avisado_at),
  CONSTRAINT fk_interesado_proximo FOREIGN KEY (proximo_id) REFERENCES sitio_proximos(id) ON DELETE CASCADE
);
