// GET /api/cambios?desde=123  →  { ultimo, usuarios, reservasNuevas, reservasCambio }
// `ultimo`: id del cambio más reciente (la pantalla lo guarda y lo manda en la siguiente consulta).
// `usuarios`: quién hizo cambios después de `desde`, sin contar a esta misma pestaña.
// `reservasNuevas`: reservas que llegaron desde la página (solo con permiso 'reservas_web' y de viajes visibles).
// `reservasCambio`: true si cambió algo de reservas web (para refrescar la bandeja y el contador del menú).
// `resenasCambio`: true si llegó o se moderó una reseña (solo con permiso 'sitio_web').
// `solicitudesCambio`: true si llegó o se atendió una cotización de vuelo o un mensaje de contacto (permiso 'reservas_web').
// Los cambios de 'web' (la página) y 'sistema' (tareas programadas) no cuentan como usuarios.
import { asyncRouter } from '../utils/asyncRouter.js';
import pool from '../db.js';
import { tienePermiso, puedeVerViaje } from '../utils/permisos.js';

const router = asyncRouter();

const AUTOMATICOS = new Set(['web', 'sistema']);
const RUTA_NUEVA = '/api/reservas-web/nueva/';

router.get('/', async (req, res) => {
  const desde = Number(req.query.desde);
  const cliente = String(req.get('x-cliente') || '');

  if (!Number.isInteger(desde) || desde < 0) {
    const [[{ ultimo }]] = await pool.query('SELECT COALESCE(MAX(id), 0) AS ultimo FROM cambios');
    return res.json({ ultimo: Number(ultimo), usuarios: [], reservasNuevas: [], reservasCambio: false, resenasCambio: false, solicitudesCambio: false });
  }

  // Sin cambios nuevos (lo normal) basta una consulta por la clave primaria
  const [filas] = await pool.query(
    'SELECT id, usuario, cliente, ruta FROM cambios WHERE id > ? ORDER BY id LIMIT 500', [desde]);
  const ultimo = filas.length ? filas[filas.length - 1].id : desde;
  // Los de esta misma pestaña no cuentan (ya los tiene); sin id de pestaña, se compara por usuario
  const ajenos = filas.filter((f) => (cliente ? f.cliente !== cliente : f.usuario !== req.usuario));
  const usuarios = [...new Set(ajenos.filter((f) => !AUTOMATICOS.has(f.usuario)).map((f) => f.usuario))];

  let reservasNuevas = [];
  let reservasCambio = false;
  if (tienePermiso(req.auth, 'reservas_web')) {
    reservasCambio = ajenos.some((f) => String(f.ruta).startsWith('/api/reservas-web')
      || (String(f.ruta).startsWith('/api/logs/') && f.ruta.endsWith('/deshacer')));
    const codigos = ajenos.filter((f) => String(f.ruta).startsWith(RUTA_NUEVA)).map((f) => f.ruta.slice(RUTA_NUEVA.length));
    if (codigos.length) {
      const [rows] = await pool.query(
        `SELECT r.id, r.codigo, r.titular_nombre, r.viaje_id, v.nombre AS viaje FROM reservas_web r
         LEFT JOIN viajes v ON v.id = r.viaje_id WHERE r.codigo IN (?) ORDER BY r.id`, [codigos]);
      reservasNuevas = rows
        .filter((r) => puedeVerViaje(req.auth, r.viaje_id))
        .map((r) => ({ id: r.id, codigo: r.codigo, titular: r.titular_nombre, viaje: r.viaje || '' }));
    }
  }

  const deshizo = (f) => String(f.ruta).startsWith('/api/logs/') && f.ruta.endsWith('/deshacer');
  const resenasCambio = tienePermiso(req.auth, 'sitio_web')
    && ajenos.some((f) => String(f.ruta).startsWith('/api/resenas') || /^\/api\/viajes\/\d+\/resenas/.test(f.ruta) || deshizo(f));

  const solicitudesCambio = tienePermiso(req.auth, 'reservas_web')
    && ajenos.some((f) => /^\/api\/(cotizaciones-vuelo|mensajes-contacto)/.test(f.ruta) || deshizo(f));

  res.json({ ultimo, usuarios, reservasNuevas, reservasCambio, resenasCambio, solicitudesCambio });
});

export default router;
