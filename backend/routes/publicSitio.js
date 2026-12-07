// API pública del contenido de sadojtours.com (sin login). Todo lo que se ve aquí se edita en el panel (/api/sitio).
//   GET  /api/public/sitio                 → { general (contacto, redes, portada, aviso), nosotros }
//   GET  /api/public/sitio/faq             → preguntas frecuentes publicadas (paginado; filtros id, pregunta, respuesta, categoria)
//   GET  /api/public/sitio/paginas         → páginas publicadas, sin contenido (paginado)
//   GET  /api/public/sitio/paginas/:slug   → { slug, titulo, contenido (Markdown), updatedAt }
//   GET  /api/public/galeria               → álbumes publicados (paginado; filtros id, nombre, fecha, viajeId)
//   GET  /api/public/galeria/:id
//   GET  /api/public/destinos              → lugares publicados (paginado; filtros id, slug, nombre, tipo, provincia, destacado)
//   GET  /api/public/destinos/:slug        → ficha del lugar (fotos, qué hacer, palabras para enlazar viajes)
//   GET  /api/public/proximos              → próximos viajes sin fecha (paginado; filtros id, slug, nombre, tipo, anio)
//   POST /api/public/proximos/:id/interes  → { nombre?, correo, telefono, captcha, website } "Me interesa"
//   GET  /api/public/vuelos/rutas         → rutas activas con precio "desde" (paginado; filtros id, origen, destino)
//   POST /api/public/vuelos/cotizacion     → { tipoViaje: ida | ida_vuelta | multidestino, origen, destino, fechaSalida,
//                                             fechaRegreso?, adultos, ninos, clase: economica | premium | ejecutiva | primera,
//                                             nombre, whatsapp, correo?, nota?, captcha, website (campo trampa) }
//   POST /api/public/contacto              → { nombre, whatsapp, correo?, motivo?, mensaje, captcha, website }
import { asyncRouter } from '../utils/asyncRouter.js';
import { manejar } from '../utils/listado.js';
import { verificarCaptcha } from '../utils/turnstile.js';
import {
  sitioPublico, listarFaq, listarPaginas, paginaPublica, listarGaleria, albumPublico, listarRutas,
  crearCotizacion, crearMensaje,
} from '../utils/sitio.js';
import { listarDestinos, destinoPublico } from '../utils/destinos.js';
import { listarProximos, registrarInteres } from '../utils/proximos.js';

const router = asyncRouter();

const cache = (segundos) => (req, res, next) => {
  res.set('Cache-Control', `public, max-age=${segundos}`);
  next();
};

router.get('/sitio', cache(60), manejar(async (req, res) => res.json(await sitioPublico())));
router.get('/sitio/faq', cache(60), manejar(async (req, res) => res.json(await listarFaq(req.query, { publico: true }))));
router.get('/sitio/paginas', cache(60), manejar(async (req, res) => res.json(await listarPaginas(req.query, { publico: true }))));
router.get('/sitio/paginas/:slug', cache(60), manejar(async (req, res) => res.json(await paginaPublica(req.params.slug))));
router.get('/galeria', cache(60), manejar(async (req, res) => res.json(await listarGaleria(req.query, { publico: true }))));
router.get('/galeria/:id', cache(60), manejar(async (req, res) => res.json(await albumPublico(req.params.id))));
router.get('/destinos', cache(60), manejar(async (req, res) => res.json(await listarDestinos(req.query, { publico: true }))));
router.get('/destinos/:slug', cache(60), manejar(async (req, res) => res.json(await destinoPublico(req.params.slug))));
router.get('/proximos', cache(60), manejar(async (req, res) => res.json(await listarProximos(req.query, { publico: true }))));
router.get('/vuelos/rutas',cache(60), manejar(async (req, res) => res.json(await listarRutas(req.query, { publico: true }))));

/** Formularios: campo trampa + captcha antes de guardar. */
const formulario = (crear) => manejar(async (req, res) => {
  const body = req.body || {};
  if (String(body.website ?? '').trim()) return res.status(400).json({ error: 'No se pudo enviar el formulario.' });
  const captcha = await verificarCaptcha(body.captcha, req.ip);
  if (!captcha.ok) return res.status(400).json({ error: captcha.error });
  res.status(201).json(await crear(body, { ip: req.ip }));
});

router.post('/vuelos/cotizacion', formulario(crearCotizacion));
router.post('/contacto', formulario(crearMensaje));
router.post('/proximos/:id/interes', manejar(async (req, res) => {
  const crear = (body, opciones) => registrarInteres(req.params.id, body, opciones);
  return formulario(crear)(req, res);
}));

export default router;
