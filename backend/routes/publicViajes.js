// API pública de viajes para sadojtours.com (sin login). Solo viajes publicados y no cerrados.
//   GET /api/public/viajes        → listado paginado { data: { data, isThereNextPage, page, limit } }
//       Filtros: id, slug, nombre, tipo, divisa, categoria, destino, etiqueta, destacado (0/1), fechaInicio, fechaFin,
//       fechaDesde / fechaHasta (sobre fecha_inicio, la fecha principal de un viaje), page, limit.
//       Orden: por fecha de salida (los más próximos primero) y luego id.
//   GET /api/public/viajes/:ref   → ficha completa por id o slug (contenido, fotos, itinerario, tarifas, cupos, plan de pago, SEO)
import { asyncRouter } from '../utils/asyncRouter.js';
import pool from '../db.js';
import { normalizarFecha } from '../utils/pago.js';
import { fotoPagina } from '../utils/paginaWeb.js';
import { horasHold, edadAdulto } from '../utils/reservasWeb.js';

const router = asyncRouter();

const FILTROS = {
  id: ['v.id', 'eq'],
  slug: ['v.slug', 'eq'],
  nombre: ['v.nombre', 'contains'],
  tipo: ['v.tipo', 'eq'],
  divisa: ['v.divisa', 'eq'],
  categoria: ['s.categoria', 'eq'],
  destino: ['s.destino', 'contains'],
  etiqueta: ['s.etiqueta', 'contains'],
  destacado: ['s.destacado', 'bool'],
  fechaInicio: ['v.fecha_inicio', 'date'],
  fechaFin: ['v.fecha_fin', 'date'],
};

const BASE = `
  FROM viajes v
  LEFT JOIN sitio_trip_content s ON s.id_sistema = CAST(v.id AS CHAR)
  WHERE v.web_publicado = 1 AND COALESCE(v.estado, 'activo') <> 'cerrado'`;

const SQL_USADOS = `
  SELECT viaje_id, COALESCE(SUM(adultos + ninos), 0) AS usados FROM reservas_web
  WHERE viaje_id IN (?) AND origen = 'web'
    AND (estado = 'confirmada' OR (estado IN ('pendiente', 'contactado') AND hold_hasta > NOW()))
  GROUP BY viaje_id`;

const primera = (json) => {
  try { return (JSON.parse(json || '[]') || [])[0] || null; } catch { return null; }
};
const sinTodo = (v) => (/^TODO\b/i.test(String(v || '')) ? '' : (v || ''));

router.get('/', async (req, res) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const where = [];
  const params = [];
  for (const [prop, [columna, modo]] of Object.entries(FILTROS)) {
    const valor = req.query[prop];
    if (valor === undefined || valor === '') continue;
    if (modo === 'contains') { where.push(`${columna} LIKE ?`); params.push(`%${valor}%`); continue; }
    if (modo === 'bool') { where.push(`COALESCE(${columna}, 0) = ?`); params.push(['1', 'true'].includes(String(valor)) ? 1 : 0); continue; }
    if (modo === 'date') {
      const dia = normalizarFecha(valor);
      if (!dia) return res.status(400).json({ error: `Fecha inválida en el filtro ${prop}.` });
      where.push(`${columna} = ?`); params.push(dia);
      continue;
    }
    where.push(`${columna} = ?`); params.push(prop === 'id' ? Number(valor) : String(valor));
  }
  const desde = normalizarFecha(req.query.fechaDesde);
  const hasta = normalizarFecha(req.query.fechaHasta);
  if (desde === false || hasta === false) return res.status(400).json({ error: 'fechaDesde / fechaHasta inválidas (AAAA-MM-DD).' });
  if (desde && hasta && desde > hasta) return res.status(400).json({ error: 'fechaDesde no puede ser posterior a fechaHasta.' });
  if (desde) { where.push('v.fecha_inicio >= ?'); params.push(desde); }
  if (hasta) { where.push('v.fecha_inicio <= ?'); params.push(hasta); }

  const [rows] = await pool.query(`
    SELECT v.id, v.slug, v.nombre, COALESCE(v.tipo, 'resort') AS tipo, COALESCE(v.divisa, 'USD') AS divisa,
           v.fecha_inicio, v.fecha_fin, v.web_cupo, s.resumen_corto, s.destino, s.categoria, s.etiqueta,
           COALESCE(s.destacado, 0) AS destacado, s.fotos,
           (SELECT MIN(t.precio_adulto) FROM viaje_tarifas t WHERE t.viaje_id = v.id AND t.activa = 1 AND t.precio_adulto > 0) AS precio_desde
    ${BASE} ${where.length ? `AND ${where.join(' AND ')}` : ''}
    ORDER BY v.fecha_inicio IS NULL, v.fecha_inicio, v.id
    LIMIT ? OFFSET ?`, [...params, limit + 1, (page - 1) * limit]);

  const pagina = rows.slice(0, limit);
  const usados = new Map();
  if (pagina.length) {
    const [u] = await pool.query(SQL_USADOS, [pagina.map((v) => v.id)]);
    for (const r of u) usados.set(r.viaje_id, Number(r.usados));
  }
  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    data: {
      data: pagina.map((v) => {
        const libres = Math.max(0, (Number(v.web_cupo) || 0) - (usados.get(v.id) || 0));
        return {
          id: v.id,
          slug: v.slug,
          nombre: v.nombre,
          tipo: v.tipo,
          divisa: v.divisa,
          fechaInicio: v.fecha_inicio,
          fechaFin: v.fecha_fin,
          resumenCorto: v.resumen_corto || '',
          destino: sinTodo(v.destino),
          categoria: sinTodo(v.categoria),
          etiqueta: sinTodo(v.etiqueta),
          destacado: !!v.destacado,
          portada: primera(v.fotos),
          precioDesde: v.precio_desde === null ? null : Number(v.precio_desde),
          cuposLibres: libres,
          agotado: libres === 0,
        };
      }),
      isThereNextPage: rows.length > limit,
      page,
      limit,
    },
  });
});

router.get('/:ref', async (req, res) => {
  const porId = /^\d+$/.test(req.params.ref);
  const [vs] = await pool.query(
    `SELECT v.id, v.slug, v.nombre, COALESCE(v.tipo, 'resort') AS tipo, COALESCE(v.divisa, 'USD') AS divisa,
            v.fecha_inicio, v.fecha_fin, COALESCE(v.edad_minima_pago, 0) AS edad_minima_pago,
            (v.web_reservas_hasta IS NULL OR v.web_reservas_hasta >= CURDATE()) AS abierta
     ${BASE} AND ${porId ? 'v.id' : 'v.slug'} = ?`, [porId ? Number(req.params.ref) : req.params.ref]);
  const v = vs[0];
  if (!v) return res.status(404).json({ error: 'Viaje no encontrado.' });

  const ficha = await fotoPagina(pool, v.id);
  const [[{ usados }]] = await pool.query(
    `SELECT COALESCE(SUM(adultos + ninos), 0) AS usados FROM reservas_web
     WHERE viaje_id = ? AND origen = 'web'
       AND (estado = 'confirmada' OR (estado IN ('pendiente', 'contactado') AND hold_hasta > NOW()))`, [v.id]);
  const libres = Math.max(0, (ficha.cupo || 0) - Number(usados));
  const tarifas = ficha.tarifas.filter((t) => t.activa).map(({ activa, ...t }) => t);

  res.set('Cache-Control', 'public, max-age=60');
  res.json({
    id: v.id,
    slug: v.slug,
    nombre: v.nombre,
    tipo: v.tipo,
    divisa: v.divisa,
    fechaInicio: v.fecha_inicio,
    fechaFin: v.fecha_fin,
    destacado: ficha.destacado,
    ...ficha.contenido,
    portada: ficha.fotos.portada,
    galeria: ficha.fotos.galeria,
    itinerario: ficha.itinerario,
    incluye: ficha.incluye,
    noIncluye: ficha.noIncluye,
    amenidades: ficha.amenidades,
    tarifas,
    precioDesde: tarifas.length ? Math.min(...tarifas.map((t) => t.precioAdulto)) : null,
    planPago: ficha.planPago,
    reservasHasta: ficha.reservasHasta,
    cuposLibres: libres,
    agotado: libres === 0,
    reservasAbiertas: !!Number(v.abierta) && libres > 0 && tarifas.length > 0,
    horasHold: await horasHold(),
    edadAdulto: await edadAdulto(),
    edadMinimaPago: Number(v.edad_minima_pago) || 0,
    // Sin texto SEO se usan el nombre y el resumen
    seo: {
      titulo: ficha.seo.titulo || v.nombre,
      descripcion: ficha.seo.descripcion || ficha.contenido.resumenCorto,
    },
  });
});

export default router;
