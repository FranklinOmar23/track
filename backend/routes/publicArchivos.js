// GET /api/public/archivos/:id — fotos del sitio (ficha de viajes; más adelante galería y reseñas). Sin login.
// Una foto nunca cambia después de subida (si se reemplaza, se sube otra con otro id): caché de un año.
import { asyncRouter } from '../utils/asyncRouter.js';
import pool from '../db.js';

const router = asyncRouter();

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
  const etag = `"archivo-${id}"`;
  if (req.get('if-none-match') === etag) return res.status(304).end();
  const [rows] = await pool.query('SELECT nombre, mime, datos FROM sitio_archivos WHERE id = ?', [id]);
  const a = rows[0];
  if (!a) return res.status(404).json({ error: 'Archivo no encontrado.' });
  res.set({
    'Content-Type': a.mime,
    'Content-Length': a.datos.length,
    'Content-Disposition': `inline; filename="${encodeURIComponent(a.nombre)}"`,
    'Cache-Control': 'public, max-age=31536000, immutable',
    ETag: etag,
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  res.send(a.datos);
});

export default router;
