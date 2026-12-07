// Pestaña "Página web" del viaje.
//   GET  /api/viajes/:id/pagina        → ficha completa + disponibilidad, pendientes, última edición y enlace público
//   PUT  /api/viajes/:id/pagina        → guarda toda la ficha (forma de fotoPagina); queda en Actividad y se puede deshacer
//   POST /api/viajes/:id/pagina/fotos  → sube una foto { nombre, mime, datos (base64) } → { id, url }
//                                        (queda guardada pero no se muestra hasta que se guarde la ficha con su url)
import { asyncRouter } from '../utils/asyncRouter.js';
import pool from '../db.js';
import { rechazarSinAcceso } from '../utils/permisos.js';
import { viajeEditable } from '../utils/viajeCerrado.js';
import { registrarLog, registrarLogEn } from '../utils/log.js';
import { optimizarFoto } from '../utils/foto.js';
import {
  fotoPagina, normalizarPagina, guardarPagina, resumirCambios, requisitosPublicar, urlPublicaViaje,
  TIPOS_FOTO, MAX_FOTO,
} from '../utils/paginaWeb.js';
import { disponibilidad, enTransaccion } from '../utils/reservasWeb.js';

const router = asyncRouter();

/** Base pública del backend para armar la url de las fotos (PUBLIC_API_URL o la del propio request). */
const basePublica = (req) => (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

const estadoPagina = async (conn, viajeId) => {
  const ficha = await fotoPagina(conn, viajeId);
  if (!ficha) return null;
  const [[viaje]] = await conn.query("SELECT id, slug, COALESCE(estado, 'activo') AS estado FROM viajes WHERE id = ?", [viajeId]);
  const [meta] = await conn.query('SELECT updated_at, actualizado_por FROM sitio_trip_content WHERE id_sistema = ?', [String(viajeId)]);
  const disp = await disponibilidad(conn, { id: viajeId, web_cupo: ficha.cupo });
  const [[{ pendientes }]] = await conn.query(
    `SELECT COUNT(*) AS pendientes FROM reservas_web
     WHERE viaje_id = ? AND estado IN ('pendiente', 'contactado') AND hold_hasta > NOW()`, [viajeId]);
  return {
    ...ficha,
    disponibilidad: disp,
    pendientes: Number(pendientes),
    faltanParaPublicar: requisitosPublicar(ficha),
    actualizadoAt: meta[0]?.updated_at || null,
    actualizadoPor: meta[0]?.actualizado_por || null,
    urlPublica: urlPublicaViaje(viaje),
    viajeCerrado: viaje.estado === 'cerrado',
  };
};

router.get('/:id/pagina', async (req, res) => {
  const viajeId = Number(req.params.id);
  if (rechazarSinAcceso(req, res, viajeId)) return;
  const estado = await estadoPagina(pool, viajeId);
  if (!estado) return res.status(404).json({ error: 'Viaje no encontrado.' });
  res.json(estado);
});

router.put('/:id/pagina', viajeEditable('crear_viajes'), async (req, res) => {
  const viajeId = Number(req.params.id);
  let errorValidacion = null;

  const resultado = await enTransaccion(async (conn) => {
    const [vs] = await conn.query('SELECT nombre FROM viajes WHERE id = ? FOR UPDATE', [viajeId]);
    if (!vs[0]) return null;
    const antes = await fotoPagina(conn, viajeId);
    const { error, datos } = normalizarPagina(req.body, antes);
    if (error) { errorValidacion = error; return null; }

    await guardarPagina(conn, viajeId, datos, req.usuario);
    const despues = await fotoPagina(conn, viajeId);
    const cambios = resumirCambios(antes, despues);
    if (cambios.length) {
      await registrarLogEn(conn, req.usuario, 'editar', 'viaje', viajeId,
        `${req.usuario} cambió la página web de ${vs[0].nombre}: ${cambios.join(', ')}`,
        { op: 'viaje.pagina', viajeId, antes, despues });
    }
    return estadoPagina(conn, viajeId);
  });

  if (errorValidacion) return res.status(400).json({ error: errorValidacion });
  if (!resultado) return res.status(404).json({ error: 'Viaje no encontrado.' });
  res.json(resultado);
});

router.post('/:id/pagina/fotos', viajeEditable('crear_viajes'), async (req, res) => {
  const viajeId = Number(req.params.id);
  const { nombre, mime, datos } = req.body || {};
  if (!TIPOS_FOTO.includes(mime)) return res.status(400).json({ error: 'Solo se aceptan fotos JPG, PNG o WEBP.' });
  const buffer = Buffer.from(String(datos || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (!buffer.length) return res.status(400).json({ error: 'El archivo está vacío.' });
  if (buffer.length > MAX_FOTO) return res.status(413).json({ error: 'La foto pesa más de 10 MB.' });
  const f = await optimizarFoto({ buffer, mime, nombre: String(nombre || 'foto').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 195) });
  const nombreLimpio = f.nombre;

  const [r] = await pool.query(
    "INSERT INTO sitio_archivos (nombre, mime, tamano, datos, uso, viaje_id, subido_por) VALUES (?, ?, ?, ?, 'viaje', ?, ?)",
    [nombreLimpio, f.mime, f.buffer.length, f.buffer, viajeId, req.usuario]);
  registrarLog(req.usuario, 'crear', 'foto_web', r.insertId,
    `${req.usuario} subió la foto ${nombreLimpio} para la página web del viaje #${viajeId}`).catch(() => {});
  res.status(201).json({ id: r.insertId, url: `${basePublica(req)}/api/public/archivos/${r.insertId}`, nombre: nombreLimpio });
});

export default router;
