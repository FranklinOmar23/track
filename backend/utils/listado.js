// Listados paginados con filtros, con el contrato de siempre:
//   { data: { data, isThereNextPage, page, limit } }
// - page (1) y limit (100, tope 1000); se piden limit + 1 filas para saber si hay otra página (sin COUNT).
// - Un filtro por propiedad: 'contains' (LIKE), 'eq', 'num', 'bool', 'date' (mismo día).
// - fechaDesde / fechaHasta (inclusivos, por día) sobre la fecha principal.
import pool from '../db.js';
import { normalizarFecha } from './pago.js';

export class ErrorApi extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

/** Envuelve un handler: los ErrorApi salen como { error } con su código; el resto va al manejador general. */
export const manejar = (fn) => async (req, res, next) => {
  try {
    await fn(req, res, next);
  } catch (error) {
    if (error instanceof ErrorApi) return res.status(error.status).json({ error: error.message });
    throw error;
  }
};

export const paginacion = (query = {}) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(1000, Math.max(1, parseInt(query.limit, 10) || 100));
  return { page, limit, offset: (page - 1) * limit };
};

/**
 * filtros = { propiedad: [columna, modo, valoresPermitidos?] }
 * Devuelve { where: ['...'], params: [...] } para sumar a otras condiciones.
 */
export const construirFiltros = (query = {}, filtros = {}, fechaColumna = null) => {
  const where = [];
  const params = [];
  for (const [prop, [col, modo, permitidos]] of Object.entries(filtros)) {
    const v = query[prop];
    if (v === undefined || v === null || v === '') continue;
    if (modo === 'contains') { where.push(`${col} LIKE ?`); params.push(`%${v}%`); continue; }
    if (modo === 'bool') { where.push(`${col} = ?`); params.push(['1', 'true'].includes(String(v)) ? 1 : 0); continue; }
    if (modo === 'num') {
      if (!Number.isFinite(Number(v))) throw new ErrorApi(400, `Valor inválido en el filtro ${prop}.`);
      where.push(`${col} = ?`); params.push(Number(v)); continue;
    }
    if (modo === 'date') {
      const dia = normalizarFecha(v);
      if (!dia) throw new ErrorApi(400, `Fecha inválida en el filtro ${prop} (AAAA-MM-DD).`);
      where.push(`${col} >= ? AND ${col} < ? + INTERVAL 1 DAY`); params.push(dia, dia); continue;
    }
    if (permitidos && !permitidos.includes(String(v))) throw new ErrorApi(400, `Valor inválido en el filtro ${prop}.`);
    where.push(`${col} = ?`); params.push(String(v));
  }
  if (fechaColumna) {
    const desde = normalizarFecha(query.fechaDesde);
    const hasta = normalizarFecha(query.fechaHasta);
    if (desde === false || hasta === false) throw new ErrorApi(400, 'fechaDesde / fechaHasta inválidas (AAAA-MM-DD).');
    if (desde && hasta && desde > hasta) throw new ErrorApi(400, 'fechaDesde no puede ser posterior a fechaHasta.');
    if (desde) { where.push(`${fechaColumna} >= ?`); params.push(desde); }
    if (hasta) { where.push(`${fechaColumna} < ? + INTERVAL 1 DAY`); params.push(hasta); }
  }
  return { where, params };
};

/**
 * Ejecuta el listado. `sql` = SELECT ... FROM ... (sin WHERE); `fijos` = condiciones que siempre aplican.
 * `orden` debe ser determinista (terminar en la clave primaria).
 */
export const listar = async ({ sql, query = {}, filtros = {}, fechaColumna = null, fijos = [], paramsFijos = [], orden, mapear = (r) => r }) => {
  const { page, limit, offset } = paginacion(query);
  const f = construirFiltros(query, filtros, fechaColumna);
  const condiciones = [...fijos, ...f.where];
  const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
  const [rows] = await pool.query(`${sql} ${where} ORDER BY ${orden} LIMIT ? OFFSET ?`,
    [...paramsFijos, ...f.params, limit + 1, offset]);
  return {
    data: {
      data: rows.slice(0, limit).map(mapear),
      isThereNextPage: rows.length > limit,
      page,
      limit,
    },
  };
};
