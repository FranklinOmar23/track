-- ============================================================================
-- Resort MamaTingo · Sadoj Tours — Estructura completa de la base de datos
-- Generado desde la base de datos real (11.8.9-MariaDB-log) el 2026-11-26
--
-- Solo estructura (tablas, índices, llaves foráneas). NO incluye datos.
-- Se puede correr en una base vacía:  mysql -u USUARIO -p NOMBRE_BD < schema.sql
-- Es seguro correrlo de nuevo: usa CREATE TABLE IF NOT EXISTS.
-- Nota: el backend también crea/actualiza estas tablas solo al iniciar (db-init.js).
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- ────────────────────────────────────────────────────────────────────────────
-- TABLAS DE LA APP DE PAGOS
-- ────────────────────────────────────────────────────────────────────────────

-- cambios — Cambios recientes para ver en vivo lo que hacen otras personas (se limpia a las 24 h).
CREATE TABLE IF NOT EXISTS `cambios` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `usuario` varchar(50) DEFAULT NULL,
  `cliente` varchar(40) DEFAULT NULL,
  `metodo` varchar(10) NOT NULL,
  `ruta` varchar(200) NOT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- clientes — Directorio de clientes.
CREATE TABLE IF NOT EXISTS `clientes` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `nombre` varchar(150) NOT NULL,
  `telefono` varchar(40) DEFAULT NULL,
  `whatsapp` varchar(40) DEFAULT NULL,
  `correo` varchar(150) DEFAULT NULL,
  `documento` varchar(40) DEFAULT NULL,
  `fecha_nacimiento` date DEFAULT NULL,
  `ciudad` varchar(100) DEFAULT NULL,
  `direccion` varchar(255) DEFAULT NULL,
  `notas` text DEFAULT NULL,
  `es_fijo` tinyint(1) NOT NULL DEFAULT 0,
  `creado_por` varchar(50) DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  `updated_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_nombre` (`nombre`),
  KEY `idx_documento` (`documento`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- comprobantes — Fotos de comprobantes (pagos, transferencias, penalidades).
CREATE TABLE IF NOT EXISTS `comprobantes` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `entidad` varchar(20) NOT NULL,
  `entidad_id` int(11) NOT NULL,
  `nombre` varchar(200) NOT NULL,
  `mime` varchar(100) NOT NULL,
  `tamano` int(11) NOT NULL,
  `datos` mediumblob NOT NULL,
  `subido_por` varchar(50) DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_entidad` (`entidad`,`entidad_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- configuracion — Configuración general (clave/valor).
CREATE TABLE IF NOT EXISTS `configuracion` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `clave` varchar(50) NOT NULL,
  `valor` text NOT NULL,
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `clave` (`clave`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- viajes — Viajes (cada uno con su precio, fechas, estado abierto/cerrado).
CREATE TABLE IF NOT EXISTS `viajes` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `nombre` varchar(255) NOT NULL,
  `fecha_inicio` date DEFAULT NULL,
  `fecha_fin` date DEFAULT NULL,
  `nota` text DEFAULT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `tipo` enum('resort','tour') DEFAULT 'resort',
  `divisa` varchar(10) DEFAULT 'USD',
  `slug` varchar(255) DEFAULT NULL,
  `token_compartir` varchar(100) DEFAULT NULL,
  `compartir_activo` tinyint(1) DEFAULT 1,
  `expira_compartir` datetime DEFAULT NULL,
  `edad_minima_pago` int(11) NOT NULL DEFAULT 0,
  `tipo_compartir` varchar(20) DEFAULT 'completo',
  `ganancia_tipo` varchar(20) NOT NULL DEFAULT 'ninguna',
  `ganancia_valor` decimal(12,2) NOT NULL DEFAULT 0.00,
  `estado` varchar(20) NOT NULL DEFAULT 'activo',
  `cerrado_at` datetime DEFAULT NULL,
  `saldo_banco` decimal(12,2) DEFAULT NULL,
  `saldo_banco_at` datetime DEFAULT NULL,
  `saldo_banco_por` varchar(50) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `slug` (`slug`),
  UNIQUE KEY `token_compartir` (`token_compartir`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- habitaciones — Habitaciones de cada viaje.
CREATE TABLE IF NOT EXISTS `habitaciones` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `numero` varchar(10) NOT NULL,
  `tipo` enum('Single','Doble','Triple') NOT NULL DEFAULT 'Doble',
  `total` decimal(10,2) NOT NULL DEFAULT 0.00,
  `precio_nino` decimal(10,2) DEFAULT 0.00,
  `es_stack` tinyint(1) NOT NULL DEFAULT 0,
  `nota` text DEFAULT NULL,
  `etiqueta` varchar(100) DEFAULT 'General',
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `viaje_id` int(11) DEFAULT NULL,
  `en_revision` tinyint(1) NOT NULL DEFAULT 0,
  `revision_nota` varchar(255) DEFAULT NULL,
  `revision_por` varchar(50) DEFAULT NULL,
  `revision_at` datetime DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_num_por_viaje` (`viaje_id`,`numero`),
  KEY `idx_tipo` (`tipo`),
  KEY `idx_es_stack` (`es_stack`),
  CONSTRAINT `fk_habitaciones_viaje` FOREIGN KEY (`viaje_id`) REFERENCES `viajes` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- personas — Personas dentro de cada habitación.
CREATE TABLE IF NOT EXISTS `personas` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `habitacion_id` int(11) NOT NULL,
  `nombre` varchar(255) NOT NULL,
  `posicion` tinyint(4) NOT NULL DEFAULT 1,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `es_nino` tinyint(1) NOT NULL DEFAULT 0,
  `es_gratis` tinyint(1) NOT NULL DEFAULT 0,
  `es_stack` tinyint(1) NOT NULL DEFAULT 0,
  `cliente_id` int(11) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `unique_persona_habitacion` (`habitacion_id`,`posicion`),
  KEY `idx_habitacion` (`habitacion_id`),
  KEY `idx_nombre` (`nombre`),
  KEY `idx_cliente` (`cliente_id`),
  CONSTRAINT `fk_persona_cliente` FOREIGN KEY (`cliente_id`) REFERENCES `clientes` (`id`) ON DELETE SET NULL,
  CONSTRAINT `personas_ibfk_1` FOREIGN KEY (`habitacion_id`) REFERENCES `habitaciones` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- historial_movimientos — Historial de movimientos.
CREATE TABLE IF NOT EXISTS `historial_movimientos` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `persona_id` int(11) NOT NULL,
  `habitacion_origen_id` int(11) NOT NULL,
  `habitacion_destino_id` int(11) NOT NULL,
  `fecha_movimiento` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `habitacion_origen_id` (`habitacion_origen_id`),
  KEY `habitacion_destino_id` (`habitacion_destino_id`),
  KEY `idx_persona` (`persona_id`),
  KEY `idx_fecha` (`fecha_movimiento`),
  CONSTRAINT `historial_movimientos_ibfk_1` FOREIGN KEY (`persona_id`) REFERENCES `personas` (`id`) ON DELETE CASCADE,
  CONSTRAINT `historial_movimientos_ibfk_2` FOREIGN KEY (`habitacion_origen_id`) REFERENCES `habitaciones` (`id`) ON DELETE CASCADE,
  CONSTRAINT `historial_movimientos_ibfk_3` FOREIGN KEY (`habitacion_destino_id`) REFERENCES `habitaciones` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- logs_actividad — Registro de actividad + datos para deshacer.
CREATE TABLE IF NOT EXISTS `logs_actividad` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `usuario` varchar(50) DEFAULT NULL,
  `accion` varchar(30) DEFAULT NULL,
  `entidad` varchar(30) DEFAULT NULL,
  `entidad_id` int(11) DEFAULT NULL,
  `descripcion` varchar(500) DEFAULT NULL,
  `fecha` datetime DEFAULT current_timestamp(),
  `deshacer` longtext DEFAULT NULL,
  `deshecho_at` datetime DEFAULT NULL,
  `deshecho_por` varchar(50) DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_fecha` (`fecha`),
  KEY `idx_accion` (`accion`),
  KEY `idx_usuario` (`usuario`),
  KEY `idx_entidad` (`entidad`,`entidad_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- pagos — Pagos de cada persona.
CREATE TABLE IF NOT EXISTS `pagos` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `persona_id` int(11) NOT NULL,
  `mes` varchar(3) NOT NULL,
  `monto` decimal(10,2) NOT NULL DEFAULT 0.00,
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `anio` smallint(6) DEFAULT NULL,
  `fecha_recibido` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  KEY `idx_persona` (`persona_id`),
  KEY `idx_mes` (`mes`),
  KEY `idx_persona_mes` (`persona_id`,`mes`),
  KEY `idx_anio_mes` (`anio`,`mes`),
  CONSTRAINT `pagos_ibfk_1` FOREIGN KEY (`persona_id`) REFERENCES `personas` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- penalidades — Penalidades del hotel (van por fuera de los montos del viaje).
CREATE TABLE IF NOT EXISTS `penalidades` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `viaje_id` int(11) NOT NULL,
  `persona_nombre` varchar(150) NOT NULL,
  `habitacion` varchar(30) DEFAULT NULL,
  `fecha` date NOT NULL,
  `monto` decimal(12,2) NOT NULL,
  `cobrado` decimal(12,2) NOT NULL DEFAULT 0.00,
  `pagada_hotel` tinyint(1) NOT NULL DEFAULT 0,
  `nota` varchar(255) DEFAULT NULL,
  `creado_por` varchar(50) DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  `persona_id` int(11) DEFAULT NULL,
  `motivo` varchar(40) NOT NULL DEFAULT 'salida',
  PRIMARY KEY (`id`),
  KEY `idx_viaje_fecha` (`viaje_id`,`fecha`),
  CONSTRAINT `fk_penalidad_viaje` FOREIGN KEY (`viaje_id`) REFERENCES `viajes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- transferencias — Transferencias / cortes de la cuenta al hotel.
CREATE TABLE IF NOT EXISTS `transferencias` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `viaje_id` int(11) NOT NULL,
  `fecha` date NOT NULL,
  `monto` decimal(12,2) NOT NULL,
  `corte` date DEFAULT NULL,
  `referencia` varchar(100) DEFAULT NULL,
  `nota` varchar(255) DEFAULT NULL,
  `creado_por` varchar(50) DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  KEY `idx_viaje_fecha` (`viaje_id`,`fecha`),
  CONSTRAINT `fk_transferencia_viaje` FOREIGN KEY (`viaje_id`) REFERENCES `viajes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- usuarios — Usuarios del sistema y sus permisos.
CREATE TABLE IF NOT EXISTS `usuarios` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `username` varchar(50) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `nombre_display` varchar(100) DEFAULT NULL,
  `created_at` datetime DEFAULT current_timestamp(),
  `es_admin` tinyint(1) NOT NULL DEFAULT 0,
  `activo` tinyint(1) NOT NULL DEFAULT 1,
  `permisos` text DEFAULT NULL,
  `todos_viajes` tinyint(1) NOT NULL DEFAULT 1,
  PRIMARY KEY (`id`),
  UNIQUE KEY `username` (`username`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- usuario_viajes — A qué viajes tiene acceso cada usuario.
CREATE TABLE IF NOT EXISTS `usuario_viajes` (
  `usuario_id` int(11) NOT NULL,
  `viaje_id` int(11) NOT NULL,
  PRIMARY KEY (`usuario_id`,`viaje_id`),
  KEY `fk_uv_viaje` (`viaje_id`),
  CONSTRAINT `fk_uv_usuario` FOREIGN KEY (`usuario_id`) REFERENCES `usuarios` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_uv_viaje` FOREIGN KEY (`viaje_id`) REFERENCES `viajes` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ────────────────────────────────────────────────────────────────────────────
-- TABLAS DEL SITIO WEB (están en la misma base, pero esta app no las usa)
-- ────────────────────────────────────────────────────────────────────────────

-- sitio_about_content
CREATE TABLE IF NOT EXISTS `sitio_about_content` (
  `id` tinyint(4) NOT NULL DEFAULT 1,
  `historia_titulo` varchar(255) DEFAULT NULL,
  `historia_parrafo1` text DEFAULT NULL,
  `historia_parrafo2` text DEFAULT NULL,
  `foto_placeholder` varchar(255) DEFAULT NULL,
  `stats` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`stats`)),
  `equipo` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`equipo`)),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- sitio_contact_messages
CREATE TABLE IF NOT EXISTS `sitio_contact_messages` (
  `id` char(36) NOT NULL,
  `nombre` varchar(255) NOT NULL,
  `whatsapp` varchar(64) NOT NULL,
  `motivo` varchar(64) DEFAULT NULL,
  `mensaje` text NOT NULL,
  `estado` varchar(20) DEFAULT 'pendiente',
  `creado_en` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- sitio_flight_quotes
CREATE TABLE IF NOT EXISTS `sitio_flight_quotes` (
  `id` char(36) NOT NULL,
  `tipo_viaje` varchar(32) DEFAULT NULL,
  `origen` varchar(255) NOT NULL,
  `destino` varchar(255) NOT NULL,
  `fecha_salida` varchar(32) DEFAULT NULL,
  `fecha_regreso` varchar(32) DEFAULT NULL,
  `adultos` int(11) DEFAULT 1,
  `ninos` int(11) DEFAULT 0,
  `clase` varchar(32) DEFAULT NULL,
  `nombre` varchar(255) NOT NULL,
  `whatsapp` varchar(64) NOT NULL,
  `nota` text DEFAULT NULL,
  `estado` varchar(20) DEFAULT 'pendiente',
  `creado_en` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- sitio_flight_routes
CREATE TABLE IF NOT EXISTS `sitio_flight_routes` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `origen` varchar(64) NOT NULL,
  `destino` varchar(64) NOT NULL,
  `precio_usd` decimal(10,2) NOT NULL,
  `orden` int(11) DEFAULT 0,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- sitio_gallery_albums
CREATE TABLE IF NOT EXISTS `sitio_gallery_albums` (
  `id` char(36) NOT NULL,
  `nombre` varchar(255) NOT NULL,
  `fecha` varchar(64) DEFAULT NULL,
  `publicado` tinyint(1) DEFAULT 0,
  `fotos` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`fotos`)),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- sitio_reservas
CREATE TABLE IF NOT EXISTS `sitio_reservas` (
  `id` char(36) NOT NULL,
  `viaje_id` varchar(32) DEFAULT NULL,
  `nombre_viaje` varchar(255) DEFAULT NULL,
  `nombre` varchar(255) NOT NULL,
  `telefono` varchar(64) NOT NULL,
  `email` varchar(255) DEFAULT NULL,
  `adultos` int(11) DEFAULT 1,
  `ninos` int(11) DEFAULT 0,
  `fecha_preferida` varchar(64) DEFAULT NULL,
  `nota` text DEFAULT NULL,
  `estado` varchar(20) DEFAULT 'pendiente',
  `creado_en` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- sitio_reviews
CREATE TABLE IF NOT EXISTS `sitio_reviews` (
  `id` char(36) NOT NULL,
  `nombre` varchar(255) NOT NULL,
  `iniciales` varchar(8) DEFAULT NULL,
  `viaje` varchar(255) DEFAULT NULL,
  `calificacion` tinyint(4) NOT NULL,
  `texto` text NOT NULL,
  `estado` varchar(20) DEFAULT 'pendiente',
  `creado_en` timestamp NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- sitio_trip_content
CREATE TABLE IF NOT EXISTS `sitio_trip_content` (
  `id_sistema` varchar(32) NOT NULL,
  `nombre_sistema` varchar(255) DEFAULT NULL,
  `categoria` varchar(32) DEFAULT '',
  `destino` varchar(255) DEFAULT '',
  `etiqueta` varchar(255) DEFAULT '',
  `precio_usd` decimal(10,2) DEFAULT 0.00,
  `precio_rd` decimal(12,2) DEFAULT 0.00,
  `imagen_placeholder` varchar(255) DEFAULT '',
  `descripcion_larga` text DEFAULT NULL,
  `calificacion` tinyint(4) DEFAULT 0,
  `precio_noche_usd` decimal(10,2) DEFAULT 0.00,
  `precio_noche_rd` decimal(12,2) DEFAULT 0.00,
  `destacado` tinyint(1) DEFAULT 0,
  `publicado` tinyint(1) DEFAULT 0,
  `fotos` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`fotos`)),
  `galeria` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`galeria`)),
  `itinerario` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`itinerario`)),
  `incluye` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`incluye`)),
  `no_incluye` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`no_incluye`)),
  `amenidades` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`amenidades`)),
  `created_at` timestamp NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  PRIMARY KEY (`id_sistema`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
