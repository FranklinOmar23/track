// Utilidades de prueba: base limpia, viajes publicados, solicitudes de reserva y "deshacer".
import { readFile } from 'node:fs/promises';
import mysql from 'mysql2/promise';
import pool from '../db.js';
import { initDb } from '../db-init.js';
import { PERMISOS_TODOS } from '../utils/permisos.js';
import { OPERACIONES } from '../utils/deshacer.js';

export const ADMIN = {
  id: 1, username: 'PRUEBA', esAdmin: true, activo: true, todosViajes: true, viajes: [], permisos: { ...PERMISOS_TODOS },
};

/** Borra y vuelve a crear la base de pruebas con schema.sql + db-init.js. */
export const prepararBase = async () => {
  const nombre = process.env.DB_NAME;
  const conexion = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
  });
  try {
    await conexion.query(`DROP DATABASE IF EXISTS \`${nombre}\``);
    await conexion.query(`CREATE DATABASE \`${nombre}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conexion.query(`USE \`${nombre}\``);
    await conexion.query(await readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
  } finally {
    await conexion.end();
  }
  await initDb();
};

export const cerrarBase = () => pool.end();

let contadorViajes = 0;

/** Crea un viaje publicado con cupo web y una tarifa Doble (y Single). */
export const crearViajePublicado = async ({ cupo = 10, edadMinimaPago = 0, precioAdulto = 15000, precioNino = 8000 } = {}) => {
  contadorViajes += 1;
  const [r] = await pool.query(
    `INSERT INTO viajes (nombre, slug, tipo, divisa, edad_minima_pago, estado, web_publicado, web_cupo, fecha_inicio, fecha_fin)
     VALUES (?, ?, 'resort', 'DOP', ?, 'activo', 1, ?, CURDATE() + INTERVAL 60 DAY, CURDATE() + INTERVAL 63 DAY)`,
    [`Viaje prueba ${contadorViajes}`, `viaje-prueba-${contadorViajes}-${Date.now()}`, edadMinimaPago, cupo]);
  const viajeId = r.insertId;
  await pool.query(
    `INSERT INTO viaje_tarifas (viaje_id, tipo_habitacion, precio_adulto, precio_nino, max_adultos, max_ninos, activa)
     VALUES (?, 'Doble', ?, ?, 2, 2, 1), (?, 'Single', ?, 0, 1, 0, 1)`,
    [viajeId, precioAdulto, precioNino, viajeId, precioAdulto * 1.4]);
  return { id: viajeId, cupo };
};

/** Cuerpo de POST /api/public/reservas. `pasajeros` = [{ nombre, edad }] o un número de adultos. */
export const solicitud = (viajeId, pasajeros = 1, extra = {}) => {
  const lista = typeof pasajeros === 'number'
    ? Array.from({ length: pasajeros }, (_, i) => ({ nombre: `Adulto ${i + 1} ${Math.random().toString(36).slice(2, 6)}`, edad: 30 }))
    : pasajeros;
  return {
    viajeId,
    tipoHabitacion: lista.length === 1 ? 'Single' : 'Doble',
    titular: { nombre: lista[0].nombre, telefono: '809-555-0142', documento: '001-1458730-6', correo: 'prueba@correo.com' },
    pasajeros: lista,
    ...extra,
  };
};

/** Igual que POST /api/logs/:id/deshacer. */
export const deshacer = async (logId) => {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [[log]] = await conn.query('SELECT deshacer FROM logs_actividad WHERE id = ? FOR UPDATE', [logId]);
    const datos = JSON.parse(log.deshacer);
    await OPERACIONES[datos.op](conn, datos);
    await conn.query('UPDATE logs_actividad SET deshecho_at = NOW(), deshecho_por = ? WHERE id = ?', ['PRUEBA', logId]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};

/** PNG de 1×1 en base64 (comprobante de prueba). */
export const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
