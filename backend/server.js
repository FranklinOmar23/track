import express from 'express';
import cors from 'cors';
import compression from 'compression';
import { medirPeticion } from './utils/tiempos.js';
import dotenv from 'dotenv';
import { initDb } from './db-init.js';
import { requireAuth } from './middleware/auth.js';
import authRoutes from './routes/auth.js';
import logsRoutes from './routes/logs.js';
import usuariosRoutes from './routes/usuarios.js';
import transferenciasRoutes from './routes/transferencias.js';
import penalidadesRoutes from './routes/penalidades.js';
import cambiosRoutes from './routes/cambios.js';
import { anotarCambios, programarLimpiezaCambios } from './utils/cambios.js';
import comprobantesRoutes from './routes/comprobantes.js';
import clientesRoutes from './routes/clientes.js';
import { requierePermiso, requiereAdmin } from './utils/permisos.js';
import { registrarError, registrarLog } from './utils/log.js';
import { programarLimpiezaLogs } from './utils/logRetencion.js';
import habitacionesRoutes from './routes/habitaciones.js';
import personasRoutes from './routes/personas.js';
import movimientosRoutes from './routes/movimientos.js';
import viajesRoutes from './routes/viajes.js';
import viajesPublicoRoutes from './routes/viajesPublico.js';
import statsRoutes from './routes/stats.js'; // 👈 NUEVA
import publicReservasRoutes from './routes/publicReservas.js';
import reservasWebRoutes from './routes/reservasWeb.js';
import viajesPaginaRoutes from './routes/viajesPagina.js';
import publicViajesRoutes from './routes/publicViajes.js';
import publicArchivosRoutes from './routes/publicArchivos.js';
import resenasRoutes, { resenasViajeRouter } from './routes/resenas.js';
import publicResenasRoutes from './routes/publicResenas.js';
import { programarExpiracionReservas } from './utils/reservasWeb.js';
import { montarSwagger } from './utils/swagger.js';
import sitioRoutes from './routes/sitio.js';
import publicSitioRoutes from './routes/publicSitio.js';
import { cotizacionesRouter, mensajesRouter, pendientesRouter } from './routes/solicitudesWeb.js';

dotenv.config();

const allowedOrigins = [
  'https://pagos.sadojtours.com',
  'https://www.pagos.sadojtours.com',
  // La página pública usa /api/public/*
  'https://sadojtours.com',
  'https://www.sadojtours.com',
  ...(process.env.CORS_ORIGINS || '').split(',').map((o) => o.trim()).filter(Boolean),
];
// En desarrollo se permite el frontend local (Vite en cualquier puerto)
const esLocalhost = (origin) =>
  process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin) || esLocalhost(origin)) {
      callback(null, true);
      return;
    }
    callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Cliente'],
  credentials: true,
  optionsSuccessStatus: 204,
};

const app = express();
// Detrás del proxy de Hostinger: usar la IP real del cliente (para el límite de intentos de login)
app.set('trust proxy', 1);
app.use(medirPeticion);
// Comprime las respuestas (las habitaciones de un viaje pasan de ~20-100 KB a una fracción)
app.use(compression());
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
// Comprobantes (fotos/PDF en base64): límite mayor solo en esa ruta; el resto conserva el límite normal
app.use('/api/comprobantes', express.json({ limit: '8mb' }));
// Comprobante que sube el cliente desde la página: hasta 10 MB (≈13.4 MB en base64)
app.use(/^\/api\/public\/reservas\/[^/]+\/comprobante$/, express.json({ limit: '14mb' }));
// Fotos de la ficha web del viaje y de las reseñas: hasta 10 MB
app.use(/^\/api\/public\/resenas\/invitacion\/[^/]+$/, express.json({ limit: '14mb' }));
app.use(/^\/api\/viajes\/\d+\/pagina\/fotos$/, express.json({ limit: '14mb' }));
app.use('/api/sitio/fotos', express.json({ limit: '14mb' }));
app.use(express.json());
// También aceptar bodies form-urlencoded para compatibilidad con proxies
// que puedan transformar la petición (Hostinger, formularios, etc.).
app.use(express.urlencoded({ extended: true }));

const port = process.env.PORT || 4000;

app.use((req, res, next) => {
  res.on('finish', () => {
    // Solo errores reales del servidor. Los 4xx (sesión vencida, enlace viejo, datos inválidos)
    // son respuestas esperadas y llenaban el registro de ruido. Los logins fallidos se registran en auth.
    if (res.statusCode >= 500 && !res.locals.errorRegistrado) {
      registrarError(new Error(`HTTP ${res.statusCode}`), {
        usuario: req.usuario || 'sistema',
        descripcion: `${req.method} ${req.originalUrl} -> ${res.statusCode}`,
        entidad: 'request',
      }).catch(() => {});
    }
  });

  next();
});

// Anota cada escritura exitosa para que las demás pantallas se actualicen solas (ver utils/cambios.js)
app.use(anotarCambios);

app.get('/api/health', (req, res) => {
  res.json({ ok: true, message: 'Backend en funcionamiento' });
});

app.get('/', (req, res) => {
  res.type('html').send(`<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Backend en línea</title>
    <style>
      :root {
        color-scheme: dark;
        font-family: Inter, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      }
      body {
        margin: 0;
        min-height: 100vh;
        display: grid;
        place-items: center;
        background: radial-gradient(circle at top, #1f3c88 0%, #111827 45%, #030712 100%);
        color: #f9fafb;
      }
      .card {
        width: min(92vw, 560px);
        padding: 2rem;
        border-radius: 24px;
        background: rgba(17, 24, 39, 0.82);
        backdrop-filter: blur(14px);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
        border: 1px solid rgba(255, 255, 255, 0.12);
        text-align: center;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        padding: 0.45rem 0.8rem;
        border-radius: 999px;
        background: rgba(34, 197, 94, 0.18);
        color: #bbf7d0;
        font-weight: 700;
        margin-bottom: 1rem;
      }
      .badge::before {
        content: '';
        width: 0.65rem;
        height: 0.65rem;
        border-radius: 50%;
        background: #4ade80;
        box-shadow: 0 0 10px #4ade80;
      }
      h1 {
        margin: 0 0 0.7rem;
        font-size: 2rem;
      }
      p {
        margin: 0 0 1.2rem;
        color: #d1d5db;
        line-height: 1.6;
      }
      .links {
        display: flex;
        justify-content: center;
        gap: 0.75rem;
        flex-wrap: wrap;
      }
      a {
        text-decoration: none;
        color: #f9fafb;
        padding: 0.7rem 1rem;
        border-radius: 999px;
        background: linear-gradient(135deg, #3b82f6, #6366f1);
        font-weight: 600;
      }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="badge">Backend en línea</div>
      <h1>Backend corriendo</h1>
      <p>Tu servidor ya está respondiendo y listo para recibir solicitudes con un diseño más agradable.</p>
      <div class="links">
        <a href="/api/health">Ver estado de la API</a>
        <a href="/api/docs">Documentación (Swagger)</a>
      </div>
    </main>
  </body>
</html>`);
});

app.use('/api/auth', authRoutes);
app.use('/api/viajes/publico', viajesPublicoRoutes); // vista pública, sin login
app.use('/api/public/reservas', publicReservasRoutes); // reservas desde sadojtours.com, sin login
app.use('/api/public/viajes', publicViajesRoutes); // viajes publicados y su ficha, sin login
app.use('/api/public/archivos', publicArchivosRoutes); // fotos del sitio, sin login
app.use('/api/public/resenas', publicResenasRoutes); // reseñas aprobadas y enlaces de reseña, sin login
app.use('/api/public', publicSitioRoutes); // contenido del sitio, galería, rutas de vuelo, cotización y contacto, sin login

app.use('/api/habitaciones', requireAuth, habitacionesRoutes);
app.use('/api/personas', requireAuth, personasRoutes);
app.use('/api/movimientos', requireAuth, movimientosRoutes);
app.use('/api/viajes', requireAuth, viajesPaginaRoutes); // /:id/pagina (ficha en la página web)
app.use('/api/viajes', requireAuth, resenasViajeRouter); // /:id/resenas (pedir reseñas)
app.use('/api/viajes', requireAuth, viajesRoutes);
app.use('/api/stats', requireAuth, statsRoutes); // 👈 NUEVA
app.use('/api/logs', requireAuth, requierePermiso('actividad'), logsRoutes);
app.use('/api/usuarios', requireAuth, requiereAdmin, usuariosRoutes);
app.use('/api/transferencias', requireAuth, transferenciasRoutes);
app.use('/api/penalidades', requireAuth, penalidadesRoutes);
app.use('/api/cambios', requireAuth, cambiosRoutes);
app.use('/api/comprobantes', requireAuth, comprobantesRoutes);
app.use('/api/clientes', requireAuth, clientesRoutes);
app.use('/api/reservas-web', requireAuth, requierePermiso('reservas_web'), reservasWebRoutes);
app.use('/api/resenas', requireAuth, requierePermiso('sitio_web'), resenasRoutes);
app.use('/api/sitio', requireAuth, requierePermiso('sitio_web'), sitioRoutes); // contenido de la página web
app.use('/api/cotizaciones-vuelo', requireAuth, requierePermiso('reservas_web'), cotizacionesRouter);
app.use('/api/mensajes-contacto', requireAuth, requierePermiso('reservas_web'), mensajesRouter);
app.use('/api/web', requireAuth, pendientesRouter); // /pendientes: avisos del panel

// Swagger: /api/docs (UI) y /api/docs.json (spec). Va después de todas las rutas porque las lee de app.
montarSwagger(app);

app.use((err, req, res, next) => {
  res.locals.errorRegistrado = true;
  registrarError(err, {
    usuario: req.usuario || 'sistema',
    descripcion: `${req.method} ${req.originalUrl}`,
    entidad: 'request',
  }).catch(() => {});

  res.status(err.status || 500).json({
    ok: false,
    message: err.message || 'Error interno del servidor',
  });
});

process.on('unhandledRejection', (reason) => {
  const error = reason instanceof Error ? reason : new Error(String(reason));
  registrarError(error, {
    descripcion: 'Unhandled Rejection',
    entidad: 'process',
  }).catch(() => {});
  console.error('Unhandled Rejection:', error);
});

process.on('uncaughtException', (error) => {
  registrarError(error, {
    descripcion: 'Uncaught Exception',
    entidad: 'process',
  }).catch(() => {});
  console.error('Uncaught Exception:', error);
});

// Escucha en el puerto. Si está ocupado (al reiniciar, el proceso anterior a veces tarda en soltarlo)
// reintenta unos segundos; si sigue ocupado, termina con un mensaje claro en vez de quedar vivo sin servir.
let servidor = null;
const escuchar = (mensaje, intento = 1) => {
  servidor = app.listen(port, () => console.log(mensaje));
  servidor.on('error', (error) => {
    if (error.code !== 'EADDRINUSE') throw error;
    if (intento >= 10) {
      console.error(`El puerto ${port} sigue ocupado por otro proceso. Ciérralo y vuelve a arrancar.`);
      process.exit(1);
    }
    setTimeout(() => escuchar(mensaje, intento + 1), 700);
  });
};

// nodemon (SIGUSR2 / SIGTERM) o Ctrl+C: cerrar de verdad para liberar el puerto
for (const senal of ['SIGINT', 'SIGTERM', 'SIGUSR2']) {
  process.once(senal, () => {
    if (servidor) servidor.close();
    process.exit(0);
  });
}

initDb()
  .then(() => {
    registrarLog('sistema', 'info', 'server', null, 'Backend iniciado correctamente').catch(() => {});
    programarLimpiezaLogs();
    programarLimpiezaCambios();
    programarExpiracionReservas();
    console.log('Base de datos lista');
    escuchar(`Backend listo en http://localhost:${port}`);
  })
  .catch((error) => {
    registrarError(error, {
      descripcion: 'Error inicializando la base de datos',
      entidad: 'database',
    }).catch(() => {});
    console.error('Error inicializando la base de datos:', error);
    console.warn('El servidor continuará y la vista de bienvenida seguirá disponible.');
    escuchar(`Backend READY en http://localhost:${port}`);
  });