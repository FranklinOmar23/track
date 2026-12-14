// Reseñas verificadas.
// - En un viaje cerrado se genera un enlace personal de un solo uso por cada pasajero adulto (vence a los 30 días).
// - La reseña que entra por ese enlace queda pendiente, marcada como "Viajero verificado".
// - Moderación: aprobar / rechazar / destacar; cada acción queda en Actividad y se puede deshacer.
// - La página solo ve reseñas aprobadas.
import crypto from 'node:crypto';
import pool from '../db.js';
import { registrarLogEn } from './log.js';
import { anotarCambio, enTransaccion } from './reservasWeb.js';
import { puedeVerViaje, MENSAJES } from './permisos.js';
import { normalizarFecha } from './pago.js';
import { TIPOS_FOTO, MAX_FOTO } from './paginaWeb.js';
import { optimizarFoto } from './foto.js';

export class ErrorResena extends Error {
  constructor(status, mensaje) {
    super(mensaje);
    this.status = status;
  }
}

export const ESTADOS_RESENA = ['pendiente', 'aprobada', 'rechazada'];
export const DIAS_VIGENCIA = 30;
const LARGO_TOKEN = 10;
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'; // sin 0/O/1/l/I para dictarlo sin errores

export const generarTokenResena = () =>
  Array.from({ length: LARGO_TOKEN }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');

/** Enlace que recibe el pasajero. Plantilla en SITIO_URL_RESENA con {token}; si no, SITIO_URL + /r/{token}. */
export const urlInvitacion = (token) =>
  (process.env.SITIO_URL_RESENA || `${(process.env.SITIO_URL || 'https://sadojtours.com').replace(/\/+$/, '')}/r/{token}`).replace('{token}', token);

/** "Wendy Urena" → { corto: 'Wendy U.', iniciales: 'WU' } (en la página no se muestra el apellido completo). */
export const nombrePublico = (nombre) => {
  const partes = String(nombre || '').replace(/\(\s*\d+\s*años?\s*\)/gi, '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return { corto: 'Viajero', iniciales: 'V' };
  const [primero, ...resto] = partes;
  const ultimo = resto.length ? resto[0] : '';
  return {
    corto: ultimo ? `${primero} ${ultimo.charAt(0).toUpperCase()}.` : primero,
    iniciales: `${primero.charAt(0)}${ultimo.charAt(0)}`.toUpperCase(),
  };
};

/** Mínimo de letras de una reseña (igual que en la página). */
export const MIN_TEXTO = 15;

/**
 * Firma de la foto de una reseña sin aprobar: el panel la recibe en la URL (?k=) para poder verla al moderar.
 * Sin la firma, /api/public/archivos/:id no sirve fotos de reseñas pendientes ni rechazadas.
 */
export const firmaFoto = (archivoId) =>
  crypto.createHmac('sha256', process.env.JWT_SECRET || 'sin-secreto').update(`foto-resena:${archivoId}`).digest('base64url').slice(0, 22);

const urlFoto = (base, archivoId, { firmada = false } = {}) =>
  (archivoId ? `${base}/api/public/archivos/${archivoId}${firmada ? `?k=${firmaFoto(archivoId)}` : ''}` : null);

// ── Pasajeros adultos e invitaciones ──

// Adultos con nombre: ni marcados como niño ni con "(N años)" en el nombre (misma regla que el resto del sistema)
const SQL_ADULTOS = `
  SELECT p.id AS persona_id, p.nombre, h.numero AS habitacion,
         NULLIF(COALESCE(NULLIF(c.whatsapp, ''), c.telefono), '') AS telefono,
         NULLIF(TRIM(c.correo), '') AS correo
  FROM personas p
  JOIN habitaciones h ON h.id = p.habitacion_id
  LEFT JOIN clientes c ON c.id = p.cliente_id
  WHERE h.viaje_id = ? AND TRIM(p.nombre) <> '' AND COALESCE(p.es_nino, 0) = 0
    AND p.nombre NOT LIKE '%(%año)%' AND p.nombre NOT LIKE '%(%años)%'
  ORDER BY h.numero + 0, h.numero, p.posicion`;

const viajeAccesible = async (conn, viajeId, auth) => {
  const [vs] = await conn.query("SELECT id, nombre, COALESCE(estado, 'activo') AS estado FROM viajes WHERE id = ?", [viajeId]);
  if (!vs[0]) throw new ErrorResena(404, 'Viaje no encontrado.');
  if (auth && !puedeVerViaje(auth, viajeId)) throw new ErrorResena(403, MENSAJES.viaje);
  return vs[0];
};

/**
 * Crea las invitaciones que faltan (solo adultos, solo viajes cerrados) y renueva las vencidas sin usar.
 * Se puede llamar las veces que sea: no duplica.
 */
export const generarInvitaciones = async (viajeId, { usuario, auth }) => enTransaccion(async (conn) => {
  const viaje = await viajeAccesible(conn, viajeId, auth);
  if (viaje.estado !== 'cerrado') throw new ErrorResena(409, 'Las reseñas se piden cuando el viaje ya está cerrado.');
  await conn.query('SELECT id FROM viajes WHERE id = ? FOR UPDATE', [viajeId]);

  const [adultos] = await conn.query(SQL_ADULTOS, [viajeId]);
  const [existentes] = await conn.query(
    'SELECT id, persona_id, usada_at, (expira_at < NOW()) AS vencida FROM resenas_invitaciones WHERE viaje_id = ?', [viajeId]);
  const porPersona = new Map(existentes.map((e) => [e.persona_id, e]));

  let creadas = 0;
  let renovadas = 0;
  for (const a of adultos) {
    const e = porPersona.get(a.persona_id);
    if (!e) {
      await conn.query(
        `INSERT INTO resenas_invitaciones (viaje_id, persona_id, nombre, telefono, habitacion, token, expira_at, creado_por)
         VALUES (?, ?, ?, ?, ?, ?, NOW() + INTERVAL ? DAY, ?)`,
        [viajeId, a.persona_id, a.nombre, a.telefono, a.habitacion, generarTokenResena(), DIAS_VIGENCIA, usuario]);
      creadas += 1;
    } else if (!e.usada_at) {
      // Sin usar: se actualizan nombre/teléfono/habitación y, si venció, se emite un enlace nuevo
      const vencida = !!Number(e.vencida);
      await conn.query(
        `UPDATE resenas_invitaciones SET nombre = ?, telefono = ?, habitacion = ?
           ${vencida ? ', token = ?, expira_at = NOW() + INTERVAL ? DAY, enviada_at = NULL, recordada_at = NULL' : ''}
         WHERE id = ?`,
        vencida ? [a.nombre, a.telefono, a.habitacion, generarTokenResena(), DIAS_VIGENCIA, e.id]
          : [a.nombre, a.telefono, a.habitacion, e.id]);
      if (vencida) renovadas += 1;
    }
  }
  if (creadas || renovadas) {
    await registrarLogEn(conn, usuario, 'crear', 'resena_invitacion', viajeId,
      `${usuario} generó enlaces de reseña para ${viaje.nombre}: ${creadas} nuevo(s)${renovadas ? `, ${renovadas} renovado(s)` : ''}`);
  }
  return { creadas, renovadas };
});

// ── Enlace de grupo: uno por viaje, para pegarlo en el grupo de WhatsApp ──
// Cualquiera del grupo lo abre, escribe su nombre y deja su opinión (queda pendiente de aprobar, sin "verificado").
// El token vive en `configuracion` (clave resenas_grupo_<viajeId>) y es más largo que los personales para distinguirlos.
const LARGO_TOKEN_GRUPO = 12;
const claveGrupo = (viajeId) => `resenas_grupo_${Number(viajeId)}`;
const MAX_RESENAS_GRUPO_POR_IP = 3; // por viaje y por hora: una familia desde el mismo wifi puede dejar varias

/** Devuelve (y si hace falta crea) el token del enlace de grupo del viaje. */
export const enlaceGrupo = async (conn, viajeId) => {
  const [rows] = await conn.query('SELECT valor FROM configuracion WHERE clave = ?', [claveGrupo(viajeId)]);
  if (rows[0]?.valor) return rows[0].valor;
  const token = nuevoTokenGrupo();
  await conn.query('INSERT IGNORE INTO configuracion (clave, valor) VALUES (?, ?)', [claveGrupo(viajeId), token]);
  const [otra] = await conn.query('SELECT valor FROM configuracion WHERE clave = ?', [claveGrupo(viajeId)]);
  return otra[0].valor; // si dos lo crearon a la vez, gana el primero
};

const nuevoTokenGrupo = () => Array.from({ length: LARGO_TOKEN_GRUPO }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');

/**
 * Cambia el enlace de grupo del viaje (por ejemplo, si se compartió fuera del grupo): el anterior deja de servir.
 * Las reseñas que ya llegaron por el enlace viejo se conservan.
 */
export const regenerarEnlaceGrupo = async (viajeId, { usuario, auth }) => enTransaccion(async (conn) => {
  const viaje = await viajeAccesible(conn, viajeId, auth);
  if (viaje.estado !== 'cerrado') throw new ErrorResena(409, 'Las reseñas se piden cuando el viaje ya está cerrado.');
  await conn.query(
    'INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)',
    [claveGrupo(viajeId), nuevoTokenGrupo()]);
  await registrarLogEn(conn, usuario, 'editar', 'resena_invitacion', viajeId,
    `${usuario} cambió el enlace de reseñas del grupo de ${viaje.nombre} (el anterior ya no sirve)`);
  return { ok: true };
});

const buscarGrupo = async (conn, token) => {
  const t = String(token || '');
  if (t.length !== LARGO_TOKEN_GRUPO) return null;
  const [rows] = await conn.query(`
    SELECT v.id AS viaje_id, v.nombre AS viaje_nombre, v.fecha_inicio, v.fecha_fin, COALESCE(v.estado, 'activo') AS estado
    FROM configuracion c JOIN viajes v ON c.clave = CONCAT('resenas_grupo_', v.id)
    WHERE c.clave LIKE 'resenas\\_grupo\\_%' AND c.valor = ?`, [t]);
  return rows[0] || null;
};

/** Pestaña "Reseñas" del viaje: pasajeros adultos con su enlace, estado y reseña. */
export const estadoResenasViaje = async (viajeId, auth) => {
  const viaje = await viajeAccesible(pool, viajeId, auth);
  const [adultos] = await pool.query(SQL_ADULTOS, [viajeId]);
  const [invitaciones] = await pool.query(
    `SELECT i.*, (i.expira_at < NOW()) AS vencida, r.id AS resena_id, r.calificacion, r.estado AS resena_estado, r.created_at AS resena_at
     FROM resenas_invitaciones i LEFT JOIN resenas r ON r.invitacion_id = i.id
     WHERE i.viaje_id = ?`, [viajeId]);
  const porPersona = new Map(invitaciones.map((i) => [i.persona_id, i]));

  // Pasajeros actuales + invitaciones de personas que ya no están (se borraron después de invitarlas)
  const filas = adultos.map((a) => ({ ...a, inv: porPersona.get(a.persona_id) || null }));
  const grupo = viaje.estado === 'cerrado' ? urlInvitacion(await enlaceGrupo(pool, viajeId)) : null;
  // Opiniones del enlace de grupo (sin las rechazadas, igual que las personales)
  const [[deGrupo]] = await pool.query(
    "SELECT COUNT(*) AS n, COALESCE(SUM(calificacion), 0) AS suma FROM resenas WHERE viaje_id = ? AND origen = 'grupo' AND estado <> 'rechazada'",
    [viajeId]);
  const actuales = new Set(adultos.map((a) => a.persona_id));
  for (const i of invitaciones) {
    if (!actuales.has(i.persona_id)) filas.push({ persona_id: i.persona_id, nombre: i.nombre, habitacion: i.habitacion, telefono: i.telefono, inv: i });
  }

  const pasajeros = filas.map((f) => {
    const i = f.inv;
    return {
      personaId: f.persona_id,
      nombre: f.nombre,
      telefono: i?.telefono || f.telefono || '',
      correo: f.correo || '',
      habitacion: f.habitacion,
      invitacion: i ? {
        id: i.id,
        url: urlInvitacion(i.token),
        expiraAt: i.expira_at,
        vencida: !!Number(i.vencida) && !i.usada_at,
        enviadaAt: i.enviada_at,
        recordadaAt: i.recordada_at,
        agradecidaAt: i.agradecida_at,
        usadaAt: i.usada_at,
      } : null,
      resena: i?.resena_id ? { id: i.resena_id, calificacion: Number(i.calificacion), estado: i.resena_estado, createdAt: i.resena_at } : null,
    };
  });

  // Respondieron y promedio cuentan lo mismo: personales + grupo, sin las rechazadas
  const respuestas = pasajeros.filter((p) => p.resena && p.resena.estado !== 'rechazada');
  const cuantas = respuestas.length + Number(deGrupo.n);
  const suma = respuestas.reduce((s, p) => s + p.resena.calificacion, 0) + Number(deGrupo.suma);
  const promedio = cuantas ? Math.round((suma / cuantas) * 10) / 10 : null;
  return {
    viaje: { id: viaje.id, nombre: viaje.nombre, cerrado: viaje.estado === 'cerrado' },
    diasVigencia: DIAS_VIGENCIA,
    grupo: grupo ? { url: grupo, resenas: Number(deGrupo.n) } : null,
    resumen: {
      pasajeros: adultos.length,
      invitados: pasajeros.filter((p) => p.invitacion?.enviadaAt || p.invitacion?.usadaAt).length,
      respondieron: cuantas,
      porCorreo: pasajeros.filter((p) => p.correo && p.invitacion && !p.invitacion.usadaAt && !p.invitacion.vencida).length,
      promedio,
    },
    pasajeros,
  };
};

const ACCIONES_INVITACION = { enviada: 'enviada_at', recordada: 'recordada_at', agradecida: 'agradecida_at' };

/** El panel avisa que abrió WhatsApp para enviar / recordar / agradecer. */
export const marcarInvitacion = async (invitacionId, accion, auth) => {
  const columna = ACCIONES_INVITACION[accion];
  if (!columna) throw new ErrorResena(400, 'Acción inválida.');
  const [rows] = await pool.query('SELECT viaje_id FROM resenas_invitaciones WHERE id = ?', [invitacionId]);
  if (!rows[0]) throw new ErrorResena(404, 'Invitación no encontrada.');
  if (!puedeVerViaje(auth, rows[0].viaje_id)) throw new ErrorResena(403, MENSAJES.viaje);
  // "enviada" se conserva la primera vez; recordar/agradecer guardan la última
  await pool.query(
    `UPDATE resenas_invitaciones SET ${columna} = ${columna === 'enviada_at' ? 'COALESCE(enviada_at, NOW())' : 'NOW()'},
       enviada_at = COALESCE(enviada_at, NOW()) WHERE id = ?`, [invitacionId]);
  return { ok: true };
};

// ── Público ──

const buscarInvitacion = async (conn, token, { bloquear = false } = {}) => {
  const [rows] = await conn.query(`
    SELECT i.*, (i.expira_at < NOW()) AS vencida, v.nombre AS viaje_nombre, v.fecha_inicio, v.fecha_fin
    FROM resenas_invitaciones i JOIN viajes v ON v.id = i.viaje_id
    WHERE i.token = ?${bloquear ? ' FOR UPDATE' : ''}`, [String(token || '').slice(0, 16)]);
  if (!rows[0]) throw new ErrorResena(404, 'Este enlace no existe.');
  return rows[0];
};

const estadoInvitacion = (i) => (i.usada_at ? 'usada' : Number(i.vencida) ? 'vencida' : 'disponible');

// Fotos para la página de la reseña: ficha web del viaje, álbumes de la galería y fotos de reseñas aprobadas.
// Solo las que sirve el sistema (/api/public/archivos/N): las viejas de /uploads ya no existen.
const MAX_FOTOS_RESENA = 8;
const aUrlArchivo = (v) => {
  const u = typeof v === 'string' ? v : v?.url;
  const m = String(u || '').match(/\/api\/public\/archivos\/(\d+)/);
  return m ? `/api/public/archivos/${m[1]}` : null;
};
const jsonLista = (v) => { try { const x = typeof v === 'string' ? JSON.parse(v) : v; return Array.isArray(x) ? x : []; } catch { return []; } };

const fotosDelViaje = async (viajeId) => {
  const [[ficha]] = await pool.query('SELECT destino, fotos, galeria FROM sitio_trip_content WHERE id_sistema = ?', [String(viajeId)]);
  const [albumes] = await pool.query('SELECT fotos FROM sitio_gallery_albums WHERE viaje_id = ? AND publicado = 1 ORDER BY fecha DESC', [viajeId]).catch(() => [[]]);
  const [deResenas] = await pool.query(
    "SELECT foto_archivo_id FROM resenas WHERE viaje_id = ? AND estado = 'aprobada' AND foto_archivo_id IS NOT NULL ORDER BY destacada DESC, id DESC", [viajeId]);
  const urls = [
    ...jsonLista(ficha?.fotos), ...jsonLista(ficha?.galeria),
    ...albumes.flatMap((a) => jsonLista(a.fotos)),
    ...deResenas.map((r) => `/api/public/archivos/${r.foto_archivo_id}`),
  ].map(aUrlArchivo).filter(Boolean);
  const destino = ficha?.destino && ficha.destino !== 'TODO' ? ficha.destino : null;
  return { fotos: [...new Set(urls)].slice(0, MAX_FOTOS_RESENA), destino };
};

/** GET /api/public/resenas/invitacion/:token */
export const consultarInvitacion = async (token) => {
  const g = await buscarGrupo(pool, token);
  if (g) {
    const { fotos, destino } = await fotosDelViaje(g.viaje_id);
    return {
      tipo: 'grupo', nombre: null,
      viaje: { nombre: g.viaje_nombre, fechaInicio: g.fecha_inicio, fechaFin: g.fecha_fin, destino },
      fotos,
      // Si el viaje se reabrió, el enlace del grupo deja de recibir opiniones hasta que se cierre de nuevo
      estado: g.estado === 'cerrado' ? 'disponible' : 'vencida',
    };
  }
  const i = await buscarInvitacion(pool, token);
  const { fotos, destino } = await fotosDelViaje(i.viaje_id);
  return {
    nombre: nombrePublico(i.nombre).corto.split(' ')[0],
    viaje: { nombre: i.viaje_nombre, fechaInicio: i.fecha_inicio, fechaFin: i.fecha_fin, destino },
    fotos,
    estado: estadoInvitacion(i),
  };
};

/** POST /api/public/resenas/invitacion/:token — { calificacion 1-5, texto, foto? { nombre, mime, datos } }. */
export const enviarResena = async (token, body = {}, { ip = null } = {}) => {
  const calificacion = Number(body.calificacion);
  if (!Number.isInteger(calificacion) || calificacion < 1 || calificacion > 5) throw new ErrorResena(400, 'Elige de 1 a 5 estrellas.');
  const texto = String(body.texto ?? '').trim().replace(/\s+\n/g, '\n').slice(0, 2000);
  if (texto.length < MIN_TEXTO) throw new ErrorResena(400, `Cuéntanos un poco más (al menos ${MIN_TEXTO} letras).`);

  let foto = null;
  if (body.foto && body.foto.datos) {
    if (!TIPOS_FOTO.includes(body.foto.mime)) throw new ErrorResena(400, 'La foto debe ser JPG, PNG o WEBP.');
    const buffer = Buffer.from(String(body.foto.datos).replace(/^data:[^,]*,/, ''), 'base64');
    if (!buffer.length) throw new ErrorResena(400, 'La foto está vacía.');
    if (buffer.length > MAX_FOTO) throw new ErrorResena(413, 'La foto pesa más de 10 MB.');
    foto = await optimizarFoto({ nombre: String(body.foto.nombre || 'foto').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 195), mime: body.foto.mime, buffer });
  }

  return enTransaccion(async (conn) => {
    // Enlace de grupo: cada quien escribe su nombre; límite por IP para que no lo llenen de reseñas
    const g = await buscarGrupo(conn, token);
    if (g) {
      const nombre = String(body.nombre ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (g.estado !== 'cerrado') throw new ErrorResena(410, 'Este enlace ya no recibe opiniones.');
      if (nombre.length < 3) throw new ErrorResena(400, 'Escribe tu nombre.');
      await conn.query('SELECT id FROM viajes WHERE id = ? FOR UPDATE', [g.viaje_id]);
      if (ip) {
        const [[{ n }]] = await conn.query(
          "SELECT COUNT(*) AS n FROM resenas WHERE viaje_id = ? AND origen = 'grupo' AND ip = ? AND created_at > NOW() - INTERVAL 1 HOUR",
          [g.viaje_id, String(ip).slice(0, 45)]);
        if (Number(n) >= MAX_RESENAS_GRUPO_POR_IP) throw new ErrorResena(429, 'Ya recibimos varias opiniones desde aquí. Intenta más tarde.');
      }
      let fotoGrupo = null;
      if (foto) {
        const [f] = await conn.query(
          "INSERT INTO sitio_archivos (nombre, mime, tamano, datos, uso, viaje_id, subido_por) VALUES (?, ?, ?, ?, 'resena', ?, 'web')",
          [foto.nombre, foto.mime, foto.buffer.length, foto.buffer, g.viaje_id]);
        fotoGrupo = f.insertId;
      }
      const { corto, iniciales } = nombrePublico(nombre);
      const [r] = await conn.query(
        `INSERT INTO resenas (viaje_id, viaje_nombre, invitacion_id, nombre, iniciales, calificacion, texto, foto_archivo_id,
           estado, verificada, origen, ip)
         VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 'pendiente', 0, 'grupo', ?)`,
        [g.viaje_id, g.viaje_nombre, corto, iniciales, calificacion, texto, fotoGrupo, ip ? String(ip).slice(0, 45) : null]);
      await anotarCambio(conn, 'web', `/api/resenas/nueva/${r.insertId}`);
      await registrarLogEn(conn, 'web', 'crear', 'resena', r.insertId,
        `${nombre} dejó una reseña de ${calificacion} estrella(s) para ${g.viaje_nombre} desde el enlace del grupo (pendiente de revisar)`);
      return { id: r.insertId, estado: 'pendiente' };
    }

    // Bloquear la invitación: el mismo enlace no puede usarse dos veces aunque lleguen dos envíos a la vez
    const i = await buscarInvitacion(conn, token, { bloquear: true });
    const estado = estadoInvitacion(i);
    if (estado === 'usada') throw new ErrorResena(409, 'Este enlace ya se usó. ¡Gracias por tu reseña!');
    if (estado === 'vencida') throw new ErrorResena(410, 'Este enlace venció. Escríbenos y te enviamos uno nuevo.');

    let fotoId = null;
    if (foto) {
      const [f] = await conn.query(
        "INSERT INTO sitio_archivos (nombre, mime, tamano, datos, uso, viaje_id, subido_por) VALUES (?, ?, ?, ?, 'resena', ?, 'web')",
        [foto.nombre, foto.mime, foto.buffer.length, foto.buffer, i.viaje_id]);
      fotoId = f.insertId;
    }
    const { corto, iniciales } = nombrePublico(i.nombre);
    const [r] = await conn.query(
      `INSERT INTO resenas (viaje_id, viaje_nombre, invitacion_id, nombre, iniciales, calificacion, texto, foto_archivo_id,
         estado, verificada, origen, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', 1, 'invitacion', ?)`,
      [i.viaje_id, i.viaje_nombre, i.id, corto, iniciales, calificacion, texto, fotoId, ip ? String(ip).slice(0, 45) : null]);
    await conn.query('UPDATE resenas_invitaciones SET usada_at = NOW() WHERE id = ?', [i.id]);
    await anotarCambio(conn, 'web', `/api/resenas/nueva/${r.insertId}`);
    await registrarLogEn(conn, 'web', 'crear', 'resena', r.insertId,
      `${i.nombre} dejó una reseña de ${calificacion} estrella(s) para ${i.viaje_nombre} (pendiente de revisar)`);
    return { id: r.insertId, estado: 'pendiente' };
  });
};

// ── Listados ──

const SELECT_RESENA = `
  SELECT r.*, v.nombre AS viaje_actual, v.fecha_inicio AS viaje_fecha
  FROM resenas r LEFT JOIN viajes v ON v.id = r.viaje_id`;

export const aResena = (r, base, { panel = false } = {}) => ({
  id: r.id,
  // Las migradas del sitio viejo pueden traer el nombre completo: en la página se recorta igual que las nuevas
  nombre: !panel && r.origen === 'migrada' ? nombrePublico(r.nombre).corto : r.nombre,
  iniciales: r.iniciales || nombrePublico(r.nombre).iniciales,
  calificacion: Number(r.calificacion),
  texto: r.texto,
  foto: urlFoto(base, r.foto_archivo_id, { firmada: panel && r.estado !== 'aprobada' }),
  verificada: !!r.verificada,
  destacada: !!r.destacada,
  viaje: r.viaje_id || r.viaje_nombre
    ? { id: r.viaje_id, nombre: r.viaje_actual || r.viaje_nombre, fechaInicio: r.viaje_fecha || null } : null,
  createdAt: r.created_at,
  ...(panel ? {
    estado: r.estado,
    moderadaPor: r.moderada_por,
    moderadaAt: r.moderada_at,
    origen: r.origen,
  } : {}),
});

/** Filtros por todas las propiedades de la reseña + rango de fechas (created_at). */
const FILTROS = {
  id: ['r.id', 'num'],
  viajeId: ['r.viaje_id', 'num'],
  nombre: ['r.nombre', 'contains'],
  texto: ['r.texto', 'contains'],
  calificacion: ['r.calificacion', 'num'],
  estado: ['r.estado', 'eq'],
  destacada: ['r.destacada', 'bool'],
  verificada: ['r.verificada', 'bool'],
  origen: ['r.origen', 'eq'],
  moderadaPor: ['r.moderada_por', 'contains'],
  createdAt: ['r.created_at', 'date'],
};

export const construirFiltros = (query, { soloAprobadas = false, auth = null } = {}) => {
  const where = [];
  const params = [];
  if (soloAprobadas) where.push("r.estado = 'aprobada'");
  if (auth && !(auth.esAdmin || auth.todosViajes)) {
    // Alcance: reseñas de los viajes asignados (las sin viaje solo las ve quien ve todos los viajes)
    where.push('r.viaje_id IN (?)'); params.push(auth.viajes.length ? auth.viajes : [0]);
  }
  for (const [prop, [col, modo]] of Object.entries(FILTROS)) {
    if (soloAprobadas && ['estado', 'moderadaPor', 'origen'].includes(prop)) continue;
    const v = query[prop];
    if (v === undefined || v === null || v === '') continue;
    if (modo === 'contains') { where.push(`${col} LIKE ?`); params.push(`%${v}%`); continue; }
    if (modo === 'bool') { where.push(`${col} = ?`); params.push(['1', 'true'].includes(String(v)) ? 1 : 0); continue; }
    if (modo === 'num') {
      if (!Number.isFinite(Number(v))) throw new ErrorResena(400, `Valor inválido en el filtro ${prop}.`);
      where.push(`${col} = ?`); params.push(Number(v)); continue;
    }
    if (modo === 'date') {
      const dia = normalizarFecha(v);
      if (!dia) throw new ErrorResena(400, `Fecha inválida en el filtro ${prop}.`);
      where.push(`${col} >= ? AND ${col} < ? + INTERVAL 1 DAY`); params.push(dia, dia); continue;
    }
    if (prop === 'estado' && !ESTADOS_RESENA.includes(String(v))) throw new ErrorResena(400, 'Estado inválido.');
    where.push(`${col} = ?`); params.push(String(v));
  }
  const desde = normalizarFecha(query.fechaDesde);
  const hasta = normalizarFecha(query.fechaHasta);
  if (desde === false || hasta === false) throw new ErrorResena(400, 'fechaDesde / fechaHasta inválidas (AAAA-MM-DD).');
  if (desde && hasta && desde > hasta) throw new ErrorResena(400, 'fechaDesde no puede ser posterior a fechaHasta.');
  if (desde) { where.push('r.created_at >= ?'); params.push(desde); }
  if (hasta) { where.push('r.created_at < ? + INTERVAL 1 DAY'); params.push(hasta); }
  return { where: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
};

/** Listado paginado → { data: { data, isThereNextPage, page, limit } }. */
export const listarResenas = async (query, { base, soloAprobadas = false, auth = null }) => {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(1000, Math.max(1, parseInt(query.limit, 10) || 100));
  const { where, params } = construirFiltros(query, { soloAprobadas, auth });
  // Público: destacadas primero
  const orden = soloAprobadas ? 'r.destacada DESC, r.created_at DESC, r.id DESC' : 'r.created_at DESC, r.id DESC';
  const [rows] = await pool.query(`${SELECT_RESENA} ${where} ORDER BY ${orden} LIMIT ? OFFSET ?`,
    [...params, limit + 1, (page - 1) * limit]);
  return {
    data: {
      data: rows.slice(0, limit).map((r) => aResena(r, base, { panel: !soloAprobadas })),
      isThereNextPage: rows.length > limit,
      page,
      limit,
    },
  };
};

/** Promedio general y por viaje de las aprobadas. */
export const resumenAprobadas = async (viajeId = null) => {
  const filtro = viajeId ? 'AND r.viaje_id = ?' : '';
  const params = viajeId ? [viajeId] : [];
  const [[total]] = await pool.query(
    `SELECT COUNT(*) AS n, AVG(r.calificacion) AS promedio FROM resenas r WHERE r.estado = 'aprobada' ${filtro}`, params);
  const [porViaje] = await pool.query(
    `SELECT r.viaje_id, COALESCE(v.nombre, MAX(r.viaje_nombre)) AS nombre, COUNT(*) AS n, AVG(r.calificacion) AS promedio
     FROM resenas r LEFT JOIN viajes v ON v.id = r.viaje_id
     WHERE r.estado = 'aprobada' AND r.viaje_id IS NOT NULL ${filtro}
     GROUP BY r.viaje_id, v.nombre ORDER BY n DESC`, params);
  const redondo = (x) => (x === null ? null : Math.round(Number(x) * 10) / 10);
  return {
    total: Number(total.n),
    promedio: redondo(total.promedio),
    porViaje: porViaje.map((p) => ({ viajeId: p.viaje_id, nombre: p.nombre, total: Number(p.n), promedio: redondo(p.promedio) })),
  };
};

/** Contadores de las pestañas del panel. */
export const contadoresResenas = async (query, auth) => {
  const { estado, destacada, ...resto } = query;
  const { where, params } = construirFiltros(resto, { auth });
  const [[c]] = await pool.query(`
    SELECT SUM(r.estado = 'pendiente') AS pendiente, SUM(r.estado = 'aprobada') AS aprobada,
           SUM(r.estado = 'rechazada') AS rechazada, SUM(r.estado = 'aprobada' AND r.destacada = 1) AS destacada,
           AVG(CASE WHEN r.estado = 'aprobada' THEN r.calificacion END) AS promedio
    FROM resenas r ${where}`, params);
  return {
    pendiente: Number(c.pendiente) || 0,
    aprobada: Number(c.aprobada) || 0,
    rechazada: Number(c.rechazada) || 0,
    destacada: Number(c.destacada) || 0,
    promedio: c.promedio === null ? null : Math.round(Number(c.promedio) * 10) / 10,
  };
};

// ── Moderación ──

/** PATCH /api/resenas/:id — { estado?: aprobada | rechazada | pendiente, destacada?: bool }. Devuelve { logId }. */
export const moderarResena = async (resenaId, cambios = {}, { usuario, auth }) => enTransaccion(async (conn) => {
  const [rows] = await conn.query('SELECT * FROM resenas WHERE id = ? FOR UPDATE', [resenaId]);
  const r = rows[0];
  if (!r) throw new ErrorResena(404, 'Reseña no encontrada.');
  // Igual que en el listado: las reseñas sin viaje solo las toca quien ve todos los viajes
  if (r.viaje_id ? !puedeVerViaje(auth, r.viaje_id) : !(auth?.esAdmin || auth?.todosViajes)) {
    throw new ErrorResena(403, MENSAJES.viaje);
  }

  const nuevoEstado = cambios.estado === undefined ? r.estado : String(cambios.estado);
  if (!ESTADOS_RESENA.includes(nuevoEstado)) throw new ErrorResena(400, 'Estado inválido.');
  const nuevaDestacada = cambios.destacada === undefined ? Number(r.destacada) : (cambios.destacada ? 1 : 0);
  if (nuevoEstado === r.estado && nuevaDestacada === Number(r.destacada)) {
    return { id: r.id, estado: r.estado, destacada: !!r.destacada, logId: null };
  }

  await conn.query('UPDATE resenas SET estado = ?, destacada = ?, moderada_por = ?, moderada_at = NOW() WHERE id = ?',
    [nuevoEstado, nuevaDestacada, usuario, r.id]);
  const verbos = [];
  if (nuevoEstado !== r.estado) verbos.push({ aprobada: 'aprobó', rechazada: 'rechazó', pendiente: 'devolvió a pendiente' }[nuevoEstado]);
  if (nuevaDestacada !== Number(r.destacada)) verbos.push(nuevaDestacada ? 'destacó' : 'quitó de destacadas');
  const logId = await registrarLogEn(conn, usuario, 'editar', 'resena', r.id,
    `${usuario} ${verbos.join(' y ')} la reseña de ${r.nombre} (${r.calificacion}★${r.viaje_nombre ? ` · ${r.viaje_nombre}` : ''})`,
    {
      op: 'resena.moderar',
      resenaId: r.id,
      antes: { estado: r.estado, destacada: Number(r.destacada), moderada_por: r.moderada_por, moderada_at: r.moderada_at },
      despues: { estado: nuevoEstado, destacada: nuevaDestacada },
    });
  return { id: r.id, estado: nuevoEstado, destacada: !!nuevaDestacada, logId };
});
