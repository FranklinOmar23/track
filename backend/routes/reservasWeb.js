// Bandeja de reservas web del panel. Requiere el permiso 'reservas_web'.
// Alcance de datos: cada usuario ve solo las reservas de los viajes que tiene asignados (como el resto del sistema).
//
//   GET   /api/reservas-web               → listado paginado con filtros (contrato { data: { data, isThereNextPage, page, limit } })
//   GET   /api/reservas-web/contadores    → cantidad por estado (para los chips y el menú)
//   GET   /api/reservas-web/:id           → detalle con pasajeros
//   GET   /api/reservas-web/:id/coincidencias → clientes que coinciden por documento o teléfono
//   PATCH /api/reservas-web/:id/estado    → { estado: contactado | rechazada | cancelada, motivo? }
//   POST  /api/reservas-web/:id/convertir → ver convertirReserva en utils/reservasWeb.js
import { asyncRouter } from '../utils/asyncRouter.js';
import pool from '../db.js';
import { viajesPermitidos, tienePermiso, rechazarSinAcceso } from '../utils/permisos.js';
import { normalizarFecha } from '../utils/pago.js';
import { ErrorReserva, ESTADOS, cambiarEstadoReserva, convertirReserva, edadAdulto } from '../utils/reservasWeb.js';

const router = asyncRouter();

const LIMIT_DEFECTO = 100;
const LIMIT_MAXIMO = 1000;

// Estado real: una pendiente/contactada vencida cuenta como expirada aunque la tarea programada no haya pasado
const SQL_ESTADO = "CASE WHEN r.estado IN ('pendiente', 'contactado') AND r.hold_hasta <= NOW() THEN 'expirada' ELSE r.estado END";

/**
 * Filtros: todas las propiedades de la reserva (nombre en la API → columna, tipo de comparación).
 * contains = LIKE %valor%, eq = igualdad, date = mismo día.
 */
const FILTROS = {
  id: ['r.id', 'eq'],
  codigo: ['r.codigo', 'contains'],
  viajeId: ['r.viaje_id', 'eq'],
  tarifaId: ['r.tarifa_id', 'eq'],
  tipoHabitacion: ['r.tipo_habitacion', 'eq'],
  titularNombre: ['r.titular_nombre', 'contains'],
  telefono: ['r.telefono', 'contains'],
  documento: ['r.documento', 'contains'],
  correo: ['r.correo', 'contains'],
  notaCliente: ['r.nota_cliente', 'contains'],
  adultos: ['r.adultos', 'eq'],
  ninos: ['r.ninos', 'eq'],
  totalEstimado: ['r.total_estimado', 'eq'],
  divisa: ['r.divisa', 'eq'],
  estado: [SQL_ESTADO, 'eq'],
  holdHasta: ['r.hold_hasta', 'date'],
  motivoRechazo: ['r.motivo_rechazo', 'contains'],
  estadoPor: ['r.estado_por', 'contains'],
  estadoAt: ['r.estado_at', 'date'],
  clienteId: ['r.cliente_id', 'eq'],
  habitacionId: ['r.habitacion_id', 'eq'],
  convertidaPor: ['r.convertida_por', 'contains'],
  convertidaAt: ['r.convertida_at', 'date'],
  origen: ['r.origen', 'eq'],
  ip: ['r.ip', 'eq'],
  createdAt: ['r.created_at', 'date'],
  updatedAt: ['r.updated_at', 'date'],
};
const NUMERICOS = new Set(['id', 'viajeId', 'tarifaId', 'adultos', 'ninos', 'totalEstimado', 'clienteId', 'habitacionId']);

class ErrorFiltro extends Error {}

/** Alcance + filtros + rango de fechas → { where, params }. */
const construirWhere = (query, auth) => {
  const where = [];
  const params = [];

  // 1) Alcance: solo viajes asignados (null = todos)
  const permitidos = viajesPermitidos(auth);
  if (permitidos) { where.push('r.viaje_id IN (?)'); params.push(permitidos.length ? permitidos : [0]); }

  // 2) Filtros por propiedad
  for (const [prop, [columna, modo]] of Object.entries(FILTROS)) {
    const valor = query[prop];
    if (valor === undefined || valor === null || valor === '') continue;
    if (modo === 'contains') { where.push(`${columna} LIKE ?`); params.push(`%${String(valor)}%`); continue; }
    if (modo === 'date') {
      const dia = normalizarFecha(valor);
      if (!dia) throw new ErrorFiltro(`Fecha inválida en el filtro ${prop}.`);
      where.push(`${columna} >= ? AND ${columna} < ? + INTERVAL 1 DAY`); params.push(dia, dia);
      continue;
    }
    if (NUMERICOS.has(prop)) {
      const n = Number(valor);
      if (!Number.isFinite(n)) throw new ErrorFiltro(`Valor inválido en el filtro ${prop}.`);
      where.push(`${columna} = ?`); params.push(n);
      continue;
    }
    if (prop === 'estado' && !ESTADOS.includes(String(valor))) throw new ErrorFiltro('Estado inválido.');
    where.push(`${columna} = ?`); params.push(String(valor));
  }

  // Búsqueda libre de la bandeja: código, titular, teléfono o documento
  if (query.q) {
    const q = `%${String(query.q).trim()}%`;
    where.push('(r.codigo LIKE ? OR r.titular_nombre LIKE ? OR r.telefono LIKE ? OR r.documento LIKE ?)');
    params.push(q, q, q, q);
  }

  // 3) Rango sobre la fecha principal (created_at: cuándo llegó la reserva)
  const desde = normalizarFecha(query.fechaDesde);
  const hasta = normalizarFecha(query.fechaHasta);
  if (desde === false || hasta === false) throw new ErrorFiltro('fechaDesde / fechaHasta inválidas (AAAA-MM-DD).');
  if (desde && hasta && desde > hasta) throw new ErrorFiltro('fechaDesde no puede ser posterior a fechaHasta.');
  if (desde) { where.push('r.created_at >= ?'); params.push(desde); }
  if (hasta) { where.push('r.created_at < ? + INTERVAL 1 DAY'); params.push(hasta); }

  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
};

const SELECT_RESERVA = `
  SELECT r.id, r.codigo, r.viaje_id, r.tarifa_id, r.tipo_habitacion, r.titular_nombre, r.telefono, r.documento, r.correo,
         r.nota_cliente, r.adultos, r.ninos, r.total_estimado, r.divisa, r.estado AS estado_guardado, ${SQL_ESTADO} AS estado,
         r.hold_hasta, TIMESTAMPDIFF(MINUTE, NOW(), r.hold_hasta) AS minutos, r.motivo_rechazo, r.estado_por, r.estado_at,
         r.cliente_id, r.habitacion_id, r.convertida_por, r.convertida_at, r.origen, r.created_at, r.updated_at,
         v.nombre AS viaje_nombre, v.slug AS viaje_slug, COALESCE(v.tipo, 'resort') AS viaje_tipo, COALESCE(v.estado, 'activo') AS viaje_estado,
         (SELECT COUNT(*) FROM comprobantes c WHERE c.entidad = 'reserva_web' AND c.entidad_id = r.id) AS comprobantes
  FROM reservas_web r
  LEFT JOIN viajes v ON v.id = r.viaje_id`;

const aReserva = (r) => ({
  id: r.id,
  codigo: r.codigo,
  viajeId: r.viaje_id,
  viaje: r.viaje_id ? { id: r.viaje_id, nombre: r.viaje_nombre, slug: r.viaje_slug, tipo: r.viaje_tipo, estado: r.viaje_estado } : null,
  tarifaId: r.tarifa_id,
  tipoHabitacion: r.tipo_habitacion,
  titularNombre: r.titular_nombre,
  telefono: r.telefono,
  documento: r.documento || '',
  correo: r.correo || '',
  notaCliente: r.nota_cliente || '',
  adultos: Number(r.adultos),
  ninos: Number(r.ninos),
  totalEstimado: Number(r.total_estimado),
  divisa: r.divisa,
  estado: r.estado,
  estadoGuardado: r.estado_guardado,
  holdHasta: r.hold_hasta,
  // Solo mientras aparta el cupo
  minutosRestantes: ['pendiente', 'contactado'].includes(r.estado) && r.minutos !== null ? Number(r.minutos) : null,
  motivoRechazo: r.motivo_rechazo || '',
  estadoPor: r.estado_por,
  estadoAt: r.estado_at,
  clienteId: r.cliente_id,
  habitacionId: r.habitacion_id,
  convertidaPor: r.convertida_por,
  convertidaAt: r.convertida_at,
  origen: r.origen,
  comprobantes: Number(r.comprobantes) || 0,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Responde los errores esperados con su código; el resto va al manejador general. */
const manejar = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof ErrorReserva) return res.status(error.status).json({ error: error.message, ...error.extra });
    if (error instanceof ErrorFiltro) return res.status(400).json({ error: error.message });
    throw error;
  }
};

router.get('/', manejar(async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(LIMIT_MAXIMO, Math.max(1, parseInt(req.query.limit, 10) || LIMIT_DEFECTO));
  const { where, params } = construirWhere(req.query, req.auth);
  const [rows] = await pool.query(
    `${SELECT_RESERVA} ${where} ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    [...params, limit + 1, (page - 1) * limit]);
  const isThereNextPage = rows.length > limit;
  res.json({ data: { data: rows.slice(0, limit).map(aReserva), isThereNextPage, page, limit } });
}));

router.get('/contadores', manejar(async (req, res) => {
  // Mismos filtros que el listado, salvo el estado (los chips muestran todos los estados)
  const { estado, ...resto } = req.query;
  const { where, params } = construirWhere(resto, req.auth);
  const [rows] = await pool.query(
    `SELECT ${SQL_ESTADO} AS estado, COUNT(*) AS n FROM reservas_web r ${where} GROUP BY 1`, params);
  const contadores = Object.fromEntries(ESTADOS.map((e) => [e, 0]));
  for (const r of rows) contadores[r.estado] = Number(r.n);
  contadores.todas = rows.reduce((s, r) => s + Number(r.n), 0);
  res.json(contadores);
}));

const cargarReserva = async (req, res) => {
  const [rows] = await pool.query(`${SELECT_RESERVA} WHERE r.id = ?`, [Number(req.params.id)]);
  if (!rows[0]) { res.status(404).json({ error: 'Reserva no encontrada.' }); return null; }
  if (rechazarSinAcceso(req, res, rows[0].viaje_id)) return null;
  return rows[0];
};

router.get('/:id', manejar(async (req, res) => {
  const r = await cargarReserva(req, res);
  if (!r) return;
  const [pasajeros] = await pool.query(
    'SELECT id, nombre, edad, es_nino, posicion FROM reservas_web_pasajeros WHERE reserva_id = ? ORDER BY posicion', [r.id]);
  const [tarifas] = await pool.query(
    'SELECT precio_adulto, precio_nino, max_adultos, max_ninos FROM viaje_tarifas WHERE id = ?', [r.tarifa_id || 0]);
  const [habs] = await pool.query('SELECT numero FROM habitaciones WHERE id = ?', [r.habitacion_id || 0]);
  const [clis] = await pool.query('SELECT nombre FROM clientes WHERE id = ?', [r.cliente_id || 0]);
  const t = tarifas[0];
  res.json({
    ...aReserva(r),
    pasajeros: pasajeros.map((p) => ({ id: p.id, nombre: p.nombre, edad: p.edad, esNino: !!p.es_nino, posicion: p.posicion })),
    tarifa: t ? {
      precioAdulto: Number(t.precio_adulto), precioNino: Number(t.precio_nino),
      maxAdultos: Number(t.max_adultos), maxNinos: Number(t.max_ninos),
    } : null,
    habitacionNumero: habs[0]?.numero || null,
    clienteNombre: clis[0]?.nombre || null,
    edadAdulto: await edadAdulto(),
  });
}));

router.get('/:id/coincidencias', manejar(async (req, res) => {
  const r = await cargarReserva(req, res);
  if (!r) return;
  if (!tienePermiso(req.auth, 'clientes')) return res.json([]);
  const doc = String(r.documento || '').replace(/\D/g, '');
  const tel = String(r.telefono || '').replace(/\D/g, '').slice(-10);
  const condiciones = [];
  const params = [];
  if (doc.length >= 5) { condiciones.push("REGEXP_REPLACE(COALESCE(c.documento, ''), '[^0-9]', '') = ?"); params.push(doc); }
  if (tel.length >= 7) {
    condiciones.push("RIGHT(REGEXP_REPLACE(COALESCE(c.telefono, ''), '[^0-9]', ''), 10) = ?");
    condiciones.push("RIGHT(REGEXP_REPLACE(COALESCE(c.whatsapp, ''), '[^0-9]', ''), 10) = ?");
    params.push(tel, tel);
  }
  if (!condiciones.length) return res.json([]);
  const [clientes] = await pool.query(
    `SELECT c.id, c.nombre, c.documento, c.telefono, c.whatsapp FROM clientes c WHERE ${condiciones.join(' OR ')} ORDER BY c.nombre LIMIT 10`,
    params);
  const resultado = [];
  for (const c of clientes) {
    const [viajes] = await pool.query(
      `SELECT DISTINCT v.nombre FROM personas p JOIN habitaciones h ON h.id = p.habitacion_id JOIN viajes v ON v.id = h.viaje_id
       WHERE p.cliente_id = ? ORDER BY v.id DESC LIMIT 5`, [c.id]);
    const porDoc = doc.length >= 5 && String(c.documento || '').replace(/\D/g, '') === doc;
    const porTel = tel.length >= 7 && [c.telefono, c.whatsapp].some((x) => String(x || '').replace(/\D/g, '').slice(-10) === tel);
    resultado.push({
      id: c.id,
      nombre: c.nombre,
      documento: c.documento || '',
      telefono: c.telefono || c.whatsapp || '',
      coincide: porDoc && porTel ? 'ambos' : porDoc ? 'documento' : 'telefono',
      viajesAnteriores: viajes.map((v) => v.nombre),
    });
  }
  // Primero los que coinciden en documento y teléfono
  const orden = { ambos: 0, documento: 1, telefono: 2 };
  resultado.sort((a, b) => orden[a.coincide] - orden[b.coincide]);
  res.json(resultado);
}));

router.patch('/:id/estado', manejar(async (req, res) => {
  res.json(await cambiarEstadoReserva(Number(req.params.id), req.body || {}, { usuario: req.usuario, auth: req.auth }));
}));

router.post('/:id/convertir', manejar(async (req, res) => {
  res.status(201).json(await convertirReserva(Number(req.params.id), req.body || {}, { usuario: req.usuario, auth: req.auth }));
}));

export default router;
