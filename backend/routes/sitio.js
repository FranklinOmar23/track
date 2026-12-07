// Contenido de la página web desde el panel (permiso 'sitio_web'). Todo queda en Actividad y se puede deshacer.
//   GET/PUT  /api/sitio/general            → datos generales: contacto, redes, portada del inicio, aviso
//   GET/PUT  /api/sitio/nosotros           → historia, foto, cifras y equipo
//   POST     /api/sitio/fotos              → { nombre, mime, datos (base64), uso: galeria | sitio } → { id, url }
//   CRUD     /api/sitio/faq                → preguntas frecuentes
//   CRUD     /api/sitio/paginas            → políticas, términos, privacidad… (Markdown)
//   CRUD     /api/sitio/galeria            → álbumes de fotos (id = uuid)
//   CRUD     /api/sitio/vuelos/rutas       → rutas de vuelo con precio de referencia
//   CRUD     /api/sitio/destinos           → lugares para descubrir (tours y resorts), aunque no haya salida programada
//   CRUD     /api/sitio/proximos           → próximos viajes sin fecha (sección "Próximos viajes")
//   GET      /api/sitio/proximos/:id/interesados          → quienes pidieron aviso
//   DELETE   /api/sitio/proximos/:id/interesados/:iid
//   POST     /api/sitio/proximos/:id/avisar { todos? }    → correo "ya tiene fecha" a los que faltan
// Cada CRUD: GET / (paginado con filtros por todas las propiedades + fechaDesde/fechaHasta), GET /:id, POST /, PUT /:id, DELETE /:id
import { asyncRouter } from '../utils/asyncRouter.js';
import { manejar } from '../utils/listado.js';
import {
  obtenerGeneral, guardarGeneral, obtenerNosotros, guardarNosotros, subirFoto,
  faq, listarFaq, paginas, listarPaginas, galeria, listarGaleria, rutas, listarRutas,
} from '../utils/sitio.js';
import { destinos, listarDestinos } from '../utils/destinos.js';
import { proximos, listarProximos, listarInteresados, eliminarInteresado, avisarInteresados } from '../utils/proximos.js';

const basePublica = (req) => (process.env.PUBLIC_API_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');

const router = asyncRouter();

router.get('/general', manejar(async (req, res) => res.json(await obtenerGeneral())));
router.put('/general', manejar(async (req, res) => res.json(await guardarGeneral(req.body || {}, req.usuario))));

router.get('/nosotros', manejar(async (req, res) => res.json(await obtenerNosotros())));
router.put('/nosotros', manejar(async (req, res) => res.json(await guardarNosotros(req.body || {}, req.usuario))));

router.post('/fotos', manejar(async (req, res) => {
  res.status(201).json(await subirFoto(req.body || {}, { usuario: req.usuario, base: basePublica(req) }));
}));

/** Monta GET /, GET /:id, POST /, PUT /:id y DELETE /:id de un recurso. */
const montarCrud = (ruta, recurso, listarFn, { idTexto = false } = {}) => {
  const id = (req) => (idTexto ? String(req.params.id) : Number(req.params.id));
  router.get(ruta, manejar(async (req, res) => res.json(await listarFn(req.query))));
  router.get(`${ruta}/:id`, manejar(async (req, res) => res.json(await recurso.obtener(id(req)))));
  router.post(ruta, manejar(async (req, res) => res.status(201).json(await recurso.crear(req.body || {}, req.usuario))));
  router.put(`${ruta}/:id`, manejar(async (req, res) => res.json(await recurso.actualizar(id(req), req.body || {}, req.usuario))));
  router.delete(`${ruta}/:id`, manejar(async (req, res) => res.json(await recurso.eliminar(id(req), req.usuario))));
};

montarCrud('/faq', faq, listarFaq);
montarCrud('/paginas', paginas, listarPaginas);
montarCrud('/galeria', galeria, listarGaleria, { idTexto: true });
montarCrud('/vuelos/rutas', rutas, listarRutas);
montarCrud('/destinos', destinos, listarDestinos);
montarCrud('/proximos', proximos, listarProximos);
router.get('/proximos/:id/interesados', manejar(async (req, res) => res.json({ data: await listarInteresados(req.params.id) })));
router.delete('/proximos/:id/interesados/:iid', manejar(async (req, res) =>
  res.json(await eliminarInteresado(req.params.id, req.params.iid, req.usuario))));
router.post('/proximos/:id/avisar', manejar(async (req, res) =>
  res.json(await avisarInteresados(req.params.id, req.usuario, { todos: !!req.body?.todos }))));

export default router;
