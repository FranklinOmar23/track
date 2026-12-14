// Reseñas en el panel (permiso 'sitio_web').
//   GET   /api/resenas                         → listado paginado { data: { data, isThereNextPage, page, limit } }
//         Filtros: id, viajeId, nombre, texto, calificacion, estado, destacada, verificada, origen, moderadaPor,
//         createdAt, fechaDesde / fechaHasta (sobre created_at), page, limit
//   GET   /api/resenas/contadores              → { pendiente, aprobada, rechazada, destacada, promedio }
//   PATCH /api/resenas/:id                     → { estado?, destacada? } → { id, estado, destacada, logId } (se puede deshacer)
//   PATCH /api/resenas/invitaciones/:id        → { accion: enviada | recordada | agradecida }
// Y en el viaje (montado en /api/viajes):
//   GET   /api/viajes/:id/resenas              → pasajeros adultos con enlace, estado y reseña + resumen
//   POST  /api/viajes/:id/resenas/invitaciones → genera los enlaces que faltan (solo viajes cerrados)
//   POST  /api/viajes/:id/resenas/correos      → { reenviar? } manda el enlace por correo a quien tenga correo en su ficha
//   POST  /api/viajes/:id/resenas/invitaciones/:invId/correo → { correo? } manda el enlace de una persona
//   POST  /api/viajes/:id/resenas/grupo        → cambia el enlace del grupo de WhatsApp (el anterior deja de servir)
import { asyncRouter } from '../utils/asyncRouter.js';
import { tienePermiso, MENSAJES } from '../utils/permisos.js';
import {
  ErrorResena, listarResenas, contadoresResenas, moderarResena, marcarInvitacion, estadoResenasViaje, generarInvitaciones,
  regenerarEnlaceGrupo,
} from '../utils/resenas.js';
import { enviarInvitacionesResena } from '../utils/correo/avisos.js';
import { correoConfigurado, ultimoErrorCorreo } from '../utils/correo/enviar.js';

const SIN_SMTP = 'El servidor no tiene configurado el correo (faltan las variables SMTP). Comparte el enlace por WhatsApp mientras tanto.';
const exigirCorreo = (req, res, next) => (correoConfigurado() ? next() : res.status(503).json({ error: SIN_SMTP }));

const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const basePublica = (req) => (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

const manejar = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error instanceof ErrorResena) return res.status(error.status).json({ error: error.message });
    throw error;
  }
};

const router = asyncRouter();

router.get('/', manejar(async (req, res) => {
  res.json(await listarResenas(req.query, { base: basePublica(req), auth: req.auth }));
}));

router.get('/contadores', manejar(async (req, res) => {
  res.json(await contadoresResenas(req.query, req.auth));
}));

router.patch('/invitaciones/:id', manejar(async (req, res) => {
  res.json(await marcarInvitacion(Number(req.params.id), req.body?.accion, req.auth));
}));

router.patch('/:id', manejar(async (req, res) => {
  res.json(await moderarResena(Number(req.params.id), req.body || {}, { usuario: req.usuario, auth: req.auth }));
}));

export default router;

/** Rutas dentro del viaje (requieren además el permiso 'sitio_web'). */
export const resenasViajeRouter = asyncRouter();

const conPermiso = (req, res, next) =>
  (tienePermiso(req.auth, 'sitio_web') ? next() : res.status(403).json({ error: MENSAJES.sitio_web }));

resenasViajeRouter.get('/:id/resenas', conPermiso, manejar(async (req, res) => {
  res.json(await estadoResenasViaje(Number(req.params.id), req.auth));
}));

resenasViajeRouter.post('/:id/resenas/invitaciones', conPermiso, manejar(async (req, res) => {
  const resultado = await generarInvitaciones(Number(req.params.id), { usuario: req.usuario, auth: req.auth });
  res.status(201).json({ ...resultado, ...(await estadoResenasViaje(Number(req.params.id), req.auth)) });
}));

resenasViajeRouter.post('/:id/resenas/grupo', conPermiso, manejar(async (req, res) => {
  const viajeId = Number(req.params.id);
  await regenerarEnlaceGrupo(viajeId, { usuario: req.usuario, auth: req.auth });
  res.json(await estadoResenasViaje(viajeId, req.auth));
}));

resenasViajeRouter.post('/:id/resenas/correos', conPermiso, exigirCorreo, manejar(async (req, res) => {
  const viajeId = Number(req.params.id);
  await estadoResenasViaje(viajeId, req.auth); // valida que exista y que el usuario lo vea
  const r = await enviarInvitacionesResena(viajeId, { reenviar: !!req.body?.reenviar });
  res.json({ ...r, ...(await estadoResenasViaje(viajeId, req.auth)) });
}));

resenasViajeRouter.post('/:id/resenas/invitaciones/:invId/correo', conPermiso, exigirCorreo, manejar(async (req, res) => {
  const viajeId = Number(req.params.id);
  const correo = String(req.body?.correo || '').trim().toLowerCase().slice(0, 150) || null;
  if (correo && !CORREO_VALIDO.test(correo)) return res.status(400).json({ error: 'Ese correo no es válido.' });
  await estadoResenasViaje(viajeId, req.auth);
  const r = await enviarInvitacionesResena(viajeId, { invitacionId: Number(req.params.invId), correo });
  if (!r.enviados) {
    return res.status(r.fallidos ? 502 : 400).json({
      error: r.fallidos
        ? `No se pudo enviar el correo. El servidor de correo respondió: ${ultimoErrorCorreo() || 'sin detalle'}`
        : 'Esta persona no tiene correo o su enlace ya se usó o venció.',
    });
  }
  res.json({ ...r, ...(await estadoResenasViaje(viajeId, req.auth)) });
}));
