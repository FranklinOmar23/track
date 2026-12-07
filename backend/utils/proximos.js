// Próximos viajes: salidas que vienen pero aún no tienen fecha (sección "Próximos viajes" de la página).
// - El panel los crea y edita (Página web → Próximos viajes). Cada cambio queda en Actividad y se puede deshacer.
// - En la página, el cliente marca "Me interesa" con su correo y teléfono (sitio_interesados).
// - Cuando el viaje tiene fecha (fecha_inicio, o un viaje del sistema con fecha) se avisa por correo a los
//   interesados que faltan: solo al guardar el cambio que le pone la fecha, o con el botón "Avisar ahora".
import pool from '../db.js';
import { ErrorApi, listar } from './listado.js';
import { crud, validar } from './sitio.js';
import { normalizarFecha } from './pago.js';
import { aSlug } from './destinos.js';
import { urlPublicaViaje } from './paginaWeb.js';
import { enTransaccion } from './reservasWeb.js';
import { registrarLogEn } from './log.js';

const { texto, textoLargo, bool, entero, leerJson, lista, urlImagen, correoOpcional, whatsappValido } = validar;

export const TIPOS_PROXIMO = ['playa', 'montana', 'rio', 'resort', 'internacional'];
const RE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LIMITE_INTERES_POR_HORA = 8;

const fechaIso = (v) => (v ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10) : null);

/** Fecha efectiva: la escrita en el próximo viaje o, si está enlazado, la del viaje del sistema. */
const fechasDe = (r) => ({
  inicio: fechaIso(r.fecha_inicio) || fechaIso(r.viaje_fecha_inicio),
  fin: fechaIso(r.fecha_fin) || fechaIso(r.viaje_fecha_fin),
});

const aProximo = (r) => {
  const f = fechasDe(r);
  return {
    id: r.id,
    slug: r.slug,
    nombre: r.nombre,
    tipo: r.tipo,
    destino: r.destino || '',
    anio: Number(r.anio),
    cuando: r.cuando || '',
    resumen: r.resumen || '',
    descripcion: r.descripcion || '',
    precioEstimado: r.precio_estimado || '',
    fotos: leerJson(r.fotos, []),
    viajeId: r.viaje_id ?? null,
    fechaInicio: fechaIso(r.fecha_inicio),
    fechaFin: fechaIso(r.fecha_fin),
    conFecha: !!f.inicio,
    avisadoAt: r.avisado_at ?? null,
    interesados: Number(r.interesados || 0),
    pendientes: Number(r.pendientes || 0),
    orden: Number(r.orden || 0),
    publicado: !!r.publicado,
    actualizadoPor: r.actualizado_por ?? null,
    createdAt: r.created_at ?? null,
    updatedAt: r.updated_at ?? null,
  };
};

/** Lo que ve la página: sin conteos ni datos internos. Con fecha, el enlace a la ficha del viaje si está publicado. */
const aPublico = (r) => {
  const f = fechasDe(r);
  return {
    id: r.id, slug: r.slug, nombre: r.nombre, tipo: r.tipo, destino: r.destino || '', anio: Number(r.anio),
    cuando: r.cuando || '', resumen: r.resumen || '', descripcion: r.descripcion || '', precioEstimado: r.precio_estimado || '',
    fotos: leerJson(r.fotos, []), fechaInicio: f.inicio, fechaFin: f.fin,
    viajeRef: r.viaje_id && Number(r.viaje_web_publicado) ? (r.viaje_slug || String(r.viaje_id)) : null,
  };
};

const SQL_BASE = `
  SELECT p.*, v.fecha_inicio AS viaje_fecha_inicio, v.fecha_fin AS viaje_fecha_fin, v.slug AS viaje_slug,
         v.web_publicado AS viaje_web_publicado,
         (SELECT COUNT(*) FROM sitio_interesados i WHERE i.proximo_id = p.id) AS interesados,
         (SELECT COUNT(*) FROM sitio_interesados i WHERE i.proximo_id = p.id AND i.avisado_at IS NULL) AS pendientes
  FROM sitio_proximos p LEFT JOIN viajes v ON v.id = p.viaje_id`;

const crudBase = crud({
  tabla: 'sitio_proximos', entidad: 'sitio_proximo', nombre: 'Próximo viaje', articulo: 'el',
  duplicado: 'Ya hay un próximo viaje con esa dirección (slug). Cámbiala.',
  etiqueta: (d) => d.nombre,
  aDto: aProximo,
  normalizar: async (b, antes, conn) => {
    const nombre = texto(b.nombre ?? antes?.nombre, 150);
    if (nombre.length < 2) throw new ErrorApi(400, 'Escribe el nombre del viaje.');
    const slug = texto(b.slug ?? antes?.slug, 100).toLowerCase() || aSlug(nombre);
    if (!RE_SLUG.test(slug)) throw new ErrorApi(400, 'La dirección (slug) solo puede tener minúsculas, números y guiones.');
    const tipo = String(b.tipo ?? antes?.tipo ?? '');
    if (!TIPOS_PROXIMO.includes(tipo)) throw new ErrorApi(400, 'Elige el tipo de viaje.');
    const anio = entero(b.anio ?? antes?.anio);
    const esteAnio = new Date().getFullYear();
    if (anio < esteAnio || anio > esteAnio + 5) throw new ErrorApi(400, `El año debe estar entre ${esteAnio} y ${esteAnio + 5}.`);

    const fotos = (b.fotos === undefined ? leerJson(antes?.fotos, []) : lista(b.fotos, 20, 'Las fotos')).map((f, i) => {
      const url = urlImagen(f?.url, `la foto ${i + 1}`);
      if (!url) throw new ErrorApi(400, `La foto ${i + 1} no tiene dirección. Vuelve a subirla.`);
      return { url, descripcion: texto(f?.descripcion, 200) };
    });

    const inicio = normalizarFecha(b.fechaInicio === undefined ? fechaIso(antes?.fecha_inicio) : b.fechaInicio);
    const fin = normalizarFecha(b.fechaFin === undefined ? fechaIso(antes?.fecha_fin) : b.fechaFin);
    if (inicio === false || fin === false) throw new ErrorApi(400, 'La fecha no es válida.');
    if (inicio && fin && fin < inicio) throw new ErrorApi(400, 'El regreso no puede ser antes de la salida.');
    if (fin && !inicio) throw new ErrorApi(400, 'Pon primero la fecha de salida.');

    let viajeId = b.viajeId === undefined ? (antes?.viaje_id ?? null) : (b.viajeId ? Number(b.viajeId) : null);
    if (viajeId) {
      const [vs] = await conn.query('SELECT id FROM viajes WHERE id = ?', [viajeId]);
      if (!vs[0]) viajeId = null;
    }

    const resumen = texto(b.resumen ?? antes?.resumen, 300);
    const publicado = b.publicado === undefined ? Number(antes?.publicado ?? 0) : bool(b.publicado);
    if (publicado && !fotos.length) throw new ErrorApi(400, 'Sube al menos una foto antes de publicarlo.');
    if (publicado && !resumen) throw new ErrorApi(400, 'Escribe el resumen antes de publicarlo.');

    return {
      nombre, slug, tipo, anio,
      destino: texto(b.destino ?? antes?.destino, 150) || null,
      cuando: texto(b.cuando ?? antes?.cuando, 80) || null,
      resumen: resumen || null,
      descripcion: textoLargo(b.descripcion ?? antes?.descripcion, 5000) || null,
      precio_estimado: texto(b.precioEstimado ?? antes?.precio_estimado, 80) || null,
      fotos: JSON.stringify(fotos),
      viaje_id: viajeId,
      fecha_inicio: inicio || null,
      fecha_fin: fin || null,
      orden: entero(b.orden ?? antes?.orden),
      publicado,
    };
  },
});

const obtenerConConteos = async (id) => {
  const [rows] = await pool.query(`${SQL_BASE} WHERE p.id = ?`, [id]);
  if (!rows[0]) throw new ErrorApi(404, 'Próximo viaje no encontrado.');
  return aProximo(rows[0]);
};

/** El CRUD normal, pero al guardar el cambio que le pone fecha se avisa a los interesados (sin esperar). */
export const proximos = {
  ...crudBase,
  obtener: obtenerConConteos,
  crear: async (body, usuario) => {
    const r = await crudBase.crear(body, usuario);
    return { ...(await obtenerConConteos(r.id)), logId: r.logId };
  },
  actualizar: async (id, body, usuario) => {
    const antes = await obtenerConConteos(id);
    const r = await crudBase.actualizar(id, body, usuario);
    const despues = await obtenerConConteos(id);
    if (!antes.conFecha && despues.conFecha && despues.pendientes > 0) {
      avisarInteresados(id, usuario).catch(() => {});
    }
    return { ...despues, logId: r.logId };
  },
};

const FILTROS = {
  id: ['p.id', 'num'], slug: ['p.slug', 'eq'], nombre: ['p.nombre', 'contains'], tipo: ['p.tipo', 'eq'],
  destino: ['p.destino', 'contains'], anio: ['p.anio', 'num'], cuando: ['p.cuando', 'contains'],
  publicado: ['p.publicado', 'bool'], viajeId: ['p.viaje_id', 'num'], createdAt: ['p.created_at', 'date'],
};
const PUBLICOS = ['id', 'slug', 'nombre', 'tipo', 'anio'];

/** Listado paginado. Público: solo publicados y sin datos internos. Orden: año, orden y nombre. */
export const listarProximos = (query, { publico = false } = {}) => listar({
  sql: SQL_BASE, query, fechaColumna: 'p.created_at',
  filtros: publico ? Object.fromEntries(PUBLICOS.map((k) => [k, FILTROS[k]])) : FILTROS,
  fijos: publico ? ['p.publicado = 1'] : [],
  orden: 'p.anio ASC, p.orden ASC, p.nombre ASC, p.id ASC',
  mapear: publico ? aPublico : aProximo,
});

// ── Interesados ──

/** POST /api/public/proximos/:id/interes — { nombre?, correo, telefono }. Si ya estaba, no duplica. */
export const registrarInteres = async (proximoId, b = {}, { ip = null } = {}) => {
  const correo = correoOpcional(b.correo);
  if (!correo) throw new ErrorApi(400, 'Escribe tu correo para avisarte.');
  const telefono = whatsappValido(b.telefono);
  const nombre = texto(b.nombre, 150) || null;

  return enTransaccion(async (conn) => {
    const [ps] = await conn.query('SELECT id, nombre FROM sitio_proximos WHERE id = ? AND publicado = 1', [Number(proximoId)]);
    const p = ps[0];
    if (!p) throw new ErrorApi(404, 'Este viaje ya no está disponible.');
    if (ip) {
      const [[{ n }]] = await conn.query(
        'SELECT COUNT(*) AS n FROM sitio_interesados WHERE ip = ? AND created_at > NOW() - INTERVAL 1 HOUR', [String(ip).slice(0, 45)]);
      if (Number(n) >= LIMITE_INTERES_POR_HORA) throw new ErrorApi(429, 'Ya recibimos varias solicitudes desde tu conexión. Intenta más tarde.');
    }
    // Si ya estaba anotado solo se actualizan teléfono/nombre (sin otro correo de confirmación)
    const [ya] = await conn.query('SELECT id FROM sitio_interesados WHERE proximo_id = ? AND correo = ? FOR UPDATE', [p.id, correo.toLowerCase()]);
    await conn.query(
      `INSERT INTO sitio_interesados (proximo_id, nombre, correo, telefono, ip) VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE telefono = VALUES(telefono), nombre = COALESCE(VALUES(nombre), nombre)`,
      [p.id, nombre, correo.toLowerCase(), telefono, ip ? String(ip).slice(0, 45) : null]);
    const nuevo = !ya.length;
    if (nuevo) {
      await registrarLogEn(conn, 'web', 'crear', 'interesado', p.id,
        `${nombre || correo} pidió que le avisen cuando "${p.nombre}" tenga fecha`);
    }
    return { ok: true, nuevo, proximo: p.nombre };
  }).then(async (res) => {
    if (res.nuevo) {
      const { avisarInteresRegistrado } = await import('./correo/avisos.js');
      avisarInteresRegistrado(Number(proximoId), correo.toLowerCase());
    }
    return res;
  });
};

/** Interesados de un próximo viaje (panel). */
export const listarInteresados = async (proximoId) => {
  const [rows] = await pool.query(
    'SELECT id, nombre, correo, telefono, avisado_at, created_at FROM sitio_interesados WHERE proximo_id = ? ORDER BY created_at DESC, id DESC',
    [Number(proximoId)]);
  return rows.map((r) => ({ id: r.id, nombre: r.nombre || '', correo: r.correo, telefono: r.telefono, avisadoAt: r.avisado_at, createdAt: r.created_at }));
};

export const eliminarInteresado = async (proximoId, interesadoId, usuario) => {
  const [r] = await pool.query('DELETE FROM sitio_interesados WHERE id = ? AND proximo_id = ?', [Number(interesadoId), Number(proximoId)]);
  if (!r.affectedRows) throw new ErrorApi(404, 'Interesado no encontrado.');
  await registrarLogEn(pool, usuario, 'eliminar', 'interesado', Number(proximoId), `${usuario} quitó un interesado del próximo viaje #${proximoId}`);
  return { ok: true };
};

/**
 * Avisa por correo que el viaje ya tiene fecha a los interesados que faltan (o a todos con `todos`).
 * Devuelve { enviados, fallidos }. Necesita fecha (propia o del viaje enlazado).
 */
export const avisarInteresados = async (proximoId, usuario = 'sistema', { todos = false } = {}) => {
  const [rows] = await pool.query(`${SQL_BASE} WHERE p.id = ?`, [Number(proximoId)]);
  const p = rows[0];
  if (!p) throw new ErrorApi(404, 'Próximo viaje no encontrado.');
  const f = fechasDe(p);
  if (!f.inicio) throw new ErrorApi(400, 'Ponle fecha (o enlázalo a un viaje con fecha) antes de avisar.');
  const [interesados] = await pool.query(
    `SELECT id, nombre, correo FROM sitio_interesados WHERE proximo_id = ? ${todos ? '' : 'AND avisado_at IS NULL'}`, [p.id]);
  if (!interesados.length) return { enviados: 0, fallidos: 0 };

  const { enviarCorreo, sitioUrl } = await import('./correo/enviar.js');
  const { datosEmpresa } = await import('./correo/avisos.js');
  const { proximoConFecha } = await import('./correo/plantillas.js');
  const empresa = await datosEmpresa();
  const enlace = p.viaje_id && Number(p.viaje_web_publicado)
    ? urlPublicaViaje({ id: p.viaje_id, slug: p.viaje_slug })
    : `${sitioUrl()}/reservar`;

  let enviados = 0;
  let fallidos = 0;
  for (const i of interesados) {
    const ok = await enviarCorreo({
      para: i.correo,
      ...proximoConFecha({ nombre: i.nombre, viaje: p.nombre, destino: p.destino, fechaInicio: f.inicio, fechaFin: f.fin, enlace, tieneFicha: enlace !== `${sitioUrl()}/reservar` }, empresa),
    });
    if (ok) {
      enviados += 1;
      await pool.query('UPDATE sitio_interesados SET avisado_at = NOW() WHERE id = ?', [i.id]);
    } else fallidos += 1;
  }
  if (enviados) {
    await pool.query('UPDATE sitio_proximos SET avisado_at = NOW() WHERE id = ?', [p.id]);
    await registrarLogEn(pool, usuario, 'editar', 'sitio_proximo', p.id,
      `Se avisó por correo a ${enviados} interesado(s) que "${p.nombre}" ya tiene fecha`);
  }
  return { enviados, fallidos };
};

/** El viaje del sistema acaba de recibir fecha: avisa en los próximos viajes enlazados que tengan interesados pendientes. */
export const avisarProximosDelViaje = (viajeId, usuario) => {
  pool.query(`SELECT p.id FROM sitio_proximos p
      WHERE p.viaje_id = ? AND p.fecha_inicio IS NULL
        AND EXISTS (SELECT 1 FROM sitio_interesados i WHERE i.proximo_id = p.id AND i.avisado_at IS NULL)`, [Number(viajeId)])
    .then(([rows]) => Promise.all(rows.map((r) => avisarInteresados(r.id, usuario).catch(() => {}))))
    .catch(() => {});
};
