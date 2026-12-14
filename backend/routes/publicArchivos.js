// GET /api/public/archivos/:id — fotos del sitio (ficha de viajes, galería y reseñas). Sin login.
// Una foto nunca cambia después de subida (si se reemplaza, se sube otra con otro id): caché de un año.
// Fotos de reseñas: solo se sirven si la reseña está aprobada, o con la firma ?k= que el panel recibe para moderar
// (un <img> del panel no puede mandar el token de sesión). Sin eso, 404: los ids son consecutivos y se podrían recorrer.
import { asyncRouter } from '../utils/asyncRouter.js';
import pool from '../db.js';
import { firmaFoto } from '../utils/resenas.js';

const router = asyncRouter();

router.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(404).end();
  const [rows] = await pool.query(
    `SELECT a.nombre, a.mime, a.datos, a.uso,
            (SELECT COUNT(*) FROM resenas r WHERE r.foto_archivo_id = a.id AND r.estado = 'aprobada') AS aprobada
     FROM sitio_archivos a WHERE a.id = ?`, [id]);
  const a = rows[0];
  if (!a) return res.status(404).json({ error: 'Archivo no encontrado.' });

  const deResena = a.uso === 'resena';
  const publica = !deResena || Number(a.aprobada) > 0;
  if (!publica && req.query.k !== firmaFoto(id)) return res.status(404).json({ error: 'Archivo no encontrado.' });

  const etag = `"archivo-${id}"`;
  // Foto de reseña: caché corta, para que al rechazarla deje de verse pronto. Sin aprobar: no se guarda en ningún caché.
  const cache = !publica ? 'private, no-store' : deResena ? 'public, max-age=3600' : 'public, max-age=31536000, immutable';
  if (publica && req.get('if-none-match') === etag) return res.status(304).end();
  res.set({
    'Content-Type': a.mime,
    'Content-Length': a.datos.length,
    'Content-Disposition': `inline; filename="${encodeURIComponent(a.nombre)}"`,
    'Cache-Control': cache,
    ...(publica ? { ETag: etag } : {}),
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  res.send(a.datos);
});

export default router;
