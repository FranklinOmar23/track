// Solicitudes que llegan desde sadojtours.com, con su seguimiento en el panel (permiso 'reservas_web').
//   GET   /api/cotizaciones-vuelo              → listado paginado; filtros por todas las propiedades + fechaDesde/fechaHasta (creado_en)
//   GET   /api/cotizaciones-vuelo/contadores   → { pendiente, contactado, cotizada, vendida, descartada }
//   GET   /api/cotizaciones-vuelo/:id
//   PATCH /api/cotizaciones-vuelo/:id          → { estado?, precioCotizado?, divisa?, notaInterna? } (se puede deshacer)
//   GET   /api/mensajes-contacto (…mismas rutas) → estados: pendiente | leido | respondido | archivado
//   PATCH /api/mensajes-contacto/:id           → { estado?, notaInterna? }
// Y para todos los usuarios con sesión:
//   GET   /api/web/pendientes                  → { reservasWeb, cotizacionesVuelo, mensajesContacto, resenas, total } según permisos
import { asyncRouter } from '../utils/asyncRouter.js';
import { manejar } from '../utils/listado.js';
import {
  listarCotizaciones, contadoresCotizaciones, obtenerCotizacion, atenderCotizacion,
  listarMensajes, contadoresMensajes, obtenerMensaje, atenderMensaje, pendientesWeb,
} from '../utils/sitio.js';

const crearRouter = ({ listarFn, contadoresFn, obtenerFn, atenderFn }) => {
  const router = asyncRouter();
  router.get('/', manejar(async (req, res) => res.json(await listarFn(req.query))));
  router.get('/contadores', manejar(async (req, res) => res.json(await contadoresFn())));
  router.get('/:id', manejar(async (req, res) => res.json(await obtenerFn(req.params.id))));
  router.patch('/:id', manejar(async (req, res) => res.json(await atenderFn(req.params.id, req.body || {}, req.usuario))));
  return router;
};

export const cotizacionesRouter = crearRouter({
  listarFn: listarCotizaciones, contadoresFn: contadoresCotizaciones, obtenerFn: obtenerCotizacion, atenderFn: atenderCotizacion,
});

export const mensajesRouter = crearRouter({
  listarFn: listarMensajes, contadoresFn: contadoresMensajes, obtenerFn: obtenerMensaje, atenderFn: atenderMensaje,
});

export const pendientesRouter = asyncRouter();
pendientesRouter.get('/pendientes', manejar(async (req, res) => res.json(await pendientesWeb(req.auth))));
