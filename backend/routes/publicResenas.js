// API pública de reseñas para sadojtours.com (sin login).
//   GET  /api/public/resenas                    → aprobadas, paginadas (destacadas primero)
//        Filtros: id, viajeId, nombre, texto, calificacion, destacada, verificada, createdAt, fechaDesde / fechaHasta, page, limit
//   GET  /api/public/resenas/resumen?viajeId=   → { total, promedio, porViaje: [{ viajeId, nombre, total, promedio }] }
//   GET  /api/public/resenas/invitacion/:token  → { nombre, viaje, estado: disponible | usada | vencida }
//   POST /api/public/resenas/invitacion/:token  → { calificacion, texto, foto?, captcha, website (campo trampa) }
import { asyncRouter } from '../utils/asyncRouter.js';
import { verificarCaptcha } from '../utils/turnstile.js';
import {
  ErrorResena, listarResenas, resumenAprobadas, consultarInvitacion, enviarResena,
} from '../utils/resenas.js';
import { basePublica } from './resenas.js';

const router = asyncRouter();

const manejar = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof ErrorResena) return res.status(error.status).json({ error: error.message });
    throw error;
  }
};

router.get('/', manejar(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(await listarResenas(req.query, { base: basePublica(req), soloAprobadas: true }));
}));

router.get('/resumen', manejar(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(await resumenAprobadas(Number(req.query.viajeId) || null));
}));

router.get('/invitacion/:token', manejar(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await consultarInvitacion(req.params.token));
}));

router.post('/invitacion/:token', manejar(async (req, res) => {
  const body = req.body || {};
  if (String(body.website ?? '').trim()) return res.status(400).json({ error: 'No se pudo enviar la reseña.' });
  const captcha = await verificarCaptcha(body.captcha, req.ip);
  if (!captcha.ok) return res.status(400).json({ error: captcha.error });
  res.status(201).json(await enviarResena(req.params.token, body, { ip: req.ip }));
}));

export default router;
