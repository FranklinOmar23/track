// API pública de reservas (la usa sadojtours.com, sin login).
//   GET  /api/public/reservas/viaje/:ref             → tarifas y cupos libres de un viaje publicado (id o slug)
//   POST /api/public/reservas                        → crea la pre-reserva (aparta el cupo)
//   GET  /api/public/reservas/:codigo?t=token        → el cliente consulta su reserva
//   POST /api/public/reservas/:codigo/comprobante?t= → el cliente sube su comprobante { nombre, mime, datos (base64) }
//
// Cuerpo de POST /:
// { viajeId | viajeSlug, tipoHabitacion: 'Single'|'Doble'|'Triple',
//   titular: { nombre, telefono, documento?, correo? },
//   pasajeros: [{ nombre, edad }],   // incluye al titular si viaja
//   nota?, captcha (token de Turnstile), website (campo trampa: siempre vacío) }
import { asyncRouter } from '../utils/asyncRouter.js';
import pool from '../db.js';
import { verificarCaptcha } from '../utils/turnstile.js';
import {
  ErrorReserva, crearReservaPublica, consultarReservaPublica, subirComprobantePublico, disponibilidadPublica,
} from '../utils/reservasWeb.js';

const router = asyncRouter();

// Reservas creadas por la misma IP en una hora (se cuenta en la base: sirve aunque haya varios procesos)
const LIMITE_POR_HORA = Number(process.env.RESERVAS_WEB_LIMITE_IP) || 5;

/** Responde los ErrorReserva con su código; el resto va al manejador general. */
const manejar = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof ErrorReserva) return res.status(error.status).json({ error: error.message, ...error.extra });
    throw error;
  }
};

router.get('/viaje/:ref', manejar(async (req, res) => {
  res.set('Cache-Control', 'public, max-age=30');
  res.json(await disponibilidadPublica(req.params.ref));
}));

router.post('/', manejar(async (req, res) => {
  const body = req.body || {};
  // Campo trampa: está oculto en la página, una persona nunca lo llena
  if (String(body.website ?? '').trim()) return res.status(400).json({ error: 'No se pudo enviar la reserva.' });

  const ip = req.ip || null;
  const [[{ n }]] = await pool.query(
    'SELECT COUNT(*) AS n FROM reservas_web WHERE ip = ? AND created_at > NOW() - INTERVAL 1 HOUR', [ip]);
  if (Number(n) >= LIMITE_POR_HORA) {
    return res.status(429).json({ error: 'Ya recibimos varias reservas desde tu conexión. Escríbenos por WhatsApp y te ayudamos.' });
  }

  const captcha = await verificarCaptcha(body.captcha, ip);
  if (!captcha.ok) return res.status(400).json({ error: captcha.error });

  res.status(201).json(await crearReservaPublica(body, { ip }));
}));

router.get('/:codigo', manejar(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json(await consultarReservaPublica(req.params.codigo, req.query.t));
}));

router.post('/:codigo/comprobante', manejar(async (req, res) => {
  res.status(201).json(await subirComprobantePublico(req.params.codigo, req.query.t, req.body || {}));
}));

export default router;
