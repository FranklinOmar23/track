import swaggerUi from 'swagger-ui-express';
import { requireAuth } from '../middleware/auth.js';

/*
 * Swagger / OpenAPI generado a partir de las rutas registradas en Express.
 * No hace falta documentar cada endpoint a mano: al arrancar se recorren los routers montados
 * en `app` y se arma el spec (rutas, métodos, parámetros de ruta y si piden login).
 * Para detallar un endpoint concreto, agrega una entrada en DETALLES más abajo.
 *
 * UI:   GET /api/docs
 * JSON: GET /api/docs.json
 * Se desactiva con SWAGGER_ENABLED=false.
 */

const METODOS = ['get', 'post', 'put', 'patch', 'delete'];
const OCULTAS = new Set(['/', '/api/docs.json']);

const TAGS = {
  '/api/auth': 'Auth',
  '/api/viajes/publico': 'Público · Vista de viaje',
  '/api/public/reservas': 'Público · Reservas',
  '/api/public/viajes': 'Público · Viajes',
  '/api/public/archivos': 'Público · Archivos',
  '/api/public/resenas': 'Público · Reseñas',
  '/api/habitaciones': 'Habitaciones',
  '/api/personas': 'Personas',
  '/api/movimientos': 'Movimientos',
  '/api/viajes': 'Viajes',
  '/api/stats': 'Estadísticas',
  '/api/logs': 'Logs',
  '/api/usuarios': 'Usuarios (admin)',
  '/api/transferencias': 'Transferencias',
  '/api/penalidades': 'Penalidades',
  '/api/cambios': 'Cambios',
  '/api/comprobantes': 'Comprobantes',
  '/api/clientes': 'Clientes',
  '/api/reservas-web': 'Reservas web',
  '/api/resenas': 'Reseñas',
  '/api/public': 'Público · Sitio (contenido, galería, vuelos, contacto)',
  '/api/sitio': 'Sitio web (contenido)',
  '/api/cotizaciones-vuelo': 'Cotizaciones de vuelo',
  '/api/mensajes-contacto': 'Mensajes de contacto',
  '/api/web': 'Avisos del panel',
};

// Detalles opcionales por "METODO /ruta/openapi"
const DETALLES = {
  'POST /api/auth/login': {
    summary: 'Iniciar sesión (devuelve JWT)',
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['username', 'password'],
            properties: { username: { type: 'string' }, password: { type: 'string', format: 'password' } },
          },
        },
      },
    },
  },
  'GET /api/auth/me': { summary: 'Perfil del usuario autenticado' },
  'PUT /api/auth/password': {
    summary: 'Cambiar contraseña',
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['actual', 'nueva'],
            properties: { actual: { type: 'string', format: 'password' }, nueva: { type: 'string', format: 'password' } },
          },
        },
      },
    },
  },
  'GET /api/health': { summary: 'Estado del backend' },
  'POST /api/public/vuelos/cotizacion': {
    summary: 'El cliente pide una cotización de vuelo (queda pendiente en el panel)',
    requestBody: {
      required: true,
      content: {
        'application/json': {
          example: {
            tipoViaje: 'ida_vuelta', origen: 'Santo Domingo (SDQ)', destino: 'Miami (MIA)',
            fechaSalida: '2027-02-01', fechaRegreso: '2027-02-10', adultos: 2, ninos: 1, clase: 'economica',
            nombre: 'Ana Pérez', whatsapp: '809-555-0142', correo: 'ana@correo.com', nota: 'Flexible ±2 días',
            captcha: '', website: '',
          },
        },
      },
    },
  },
  'POST /api/public/contacto': {
    summary: 'Mensaje del formulario de contacto (queda pendiente en el panel)',
    requestBody: {
      required: true,
      content: {
        'application/json': {
          example: {
            nombre: 'Luis Gómez', whatsapp: '809-555-0000', correo: 'luis@correo.com', motivo: 'Grupos',
            mensaje: 'Somos 20 personas y queremos ir a Samaná.', captcha: '', website: '',
          },
        },
      },
    },
  },
  'GET /api/public/reservas/{codigo}': {
    summary: 'El cliente consulta su reserva (código + correo o token)',
    description:
      'Se identifica con `correo` (el usado al reservar) o con `t` (token del enlace). '
      + 'Si la reserva ya fue convertida en habitación, `cuenta` trae total, pagado, pendiente, '
      + 'detalle por persona (`porPersona`), lo abonado por mes (`porMes`) y la lista de `pagos`. '
      + 'Tras 8 intentos fallidos por IP responde 429 durante 15 minutos.',
    parameters: [
      { name: 'codigo', in: 'path', required: true, schema: { type: 'string', example: 'SDJ-26-00001' } },
      { name: 'correo', in: 'query', schema: { type: 'string', format: 'email' } },
      { name: 't', in: 'query', schema: { type: 'string' } },
    ],
  },
};

/** Convierte el regexp con el que Express 4 guarda un montaje (`app.use('/api/x', ...)`) a su ruta. */
const rutaDeMontaje = (layer) => {
  if (layer.regexp?.fast_slash) return '';
  const match = layer.regexp?.source.match(/^\^((?:\\\/[^\\?()[\]|*+]*)*)\\\/\?\(\?=\\\/\|\$\)$/);
  return match ? match[1].replace(/\\\//g, '/') : null;
};

const aOpenApi = (ruta) => ruta.replace(/:(\w+)\??/g, '{$1}');

const parametrosDeRuta = (ruta) =>
  [...ruta.matchAll(/:(\w+)(\?)?/g)].map(([, nombre]) => ({
    name: nombre,
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }));

const unirRutas = (base, ruta) => (`${base}/${ruta}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1')) || '/';

/** Recorre la pila de `app` y devuelve [{ metodo, ruta, base, protegido }]. */
const recolectarRutas = (app) => {
  const rutas = [];
  const pila = app._router?.stack || [];
  // Montajes (regexp) que llevan requireAuth antes del router
  const montajesConAuth = new Set(
    pila.filter((l) => l.handle === requireAuth).map((l) => l.regexp?.source),
  );

  const agregarRoute = (route, base, protegidoPorMontaje) => {
    const paths = Array.isArray(route.path) ? route.path : [route.path];
    const protegido = protegidoPorMontaje || route.stack.some((l) => (l.handle.original || l.handle) === requireAuth);
    for (const p of paths) {
      if (typeof p !== 'string') continue;
      for (const metodo of METODOS) {
        if (route.methods[metodo]) rutas.push({ metodo, ruta: unirRutas(base, p), base, protegido });
      }
    }
  };

  for (const layer of pila) {
    if (layer.route) {
      agregarRoute(layer.route, '', false);
    } else if (layer.name === 'router' && layer.handle?.stack) {
      const base = rutaDeMontaje(layer);
      if (base === null) continue;
      const protegido = montajesConAuth.has(layer.regexp?.source);
      for (const sub of layer.handle.stack) {
        if (sub.route) agregarRoute(sub.route, base, protegido);
      }
    }
  }
  return rutas;
};

export const construirSpec = (app) => {
  const paths = {};
  const tagsUsados = new Set();

  for (const { metodo, ruta, base, protegido } of recolectarRutas(app)) {
    if (OCULTAS.has(ruta)) continue;
    const rutaApi = aOpenApi(ruta);
    const clave = `${metodo.toUpperCase()} ${rutaApi}`;
    const tag = TAGS[base] || (base ? base.replace(/^\/api\//, '') : 'General');
    tagsUsados.add(tag);

    const operacion = {
      tags: [tag],
      summary: `${metodo.toUpperCase()} ${rutaApi}`,
      operationId: clave.replace(/[^\w]+/g, '_'),
      parameters: parametrosDeRuta(ruta),
      responses: {
        200: { description: 'OK', content: { 'application/json': { schema: { type: 'object' } } } },
        400: { description: 'Datos inválidos' },
        ...(protegido ? { 401: { description: 'No autorizado' }, 403: { description: 'Sin permiso' } } : {}),
        500: { description: 'Error interno' },
      },
      ...(protegido ? {} : { security: [] }),
    };

    if (['post', 'put', 'patch'].includes(metodo)) {
      operacion.requestBody = {
        required: false,
        content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } },
      };
    }

    Object.assign(operacion, DETALLES[clave] || {});
    paths[rutaApi] ||= {};
    paths[rutaApi][metodo] = operacion;
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'SADOJ Tours — API de pagos y habitaciones',
      version: process.env.npm_package_version || '0.1.0',
      description:
        'Documentación generada automáticamente a partir de las rutas de Express.\n\n' +
        'Para probar endpoints protegidos: haz `POST /api/auth/login`, copia el token y pulsa **Authorize**.',
    },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    },
    security: [{ bearerAuth: [] }],
    tags: [...tagsUsados].map((name) => ({ name })),
    paths,
  };
};

/** Monta /api/docs y /api/docs.json. Llamar DESPUÉS de registrar todas las rutas. */
export const montarSwagger = (app) => {
  if (process.env.SWAGGER_ENABLED === 'false') return;
  let spec;
  const obtenerSpec = () => (spec ||= construirSpec(app));

  app.get('/api/docs.json', (req, res) => res.json(obtenerSpec()));
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(null, {
      customSiteTitle: 'SADOJ API — Swagger',
      swaggerOptions: { url: '/api/docs.json', persistAuthorization: true, docExpansion: 'none', filter: true },
    }),
  );
};
