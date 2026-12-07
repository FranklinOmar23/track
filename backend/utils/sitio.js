// Todo lo que publica sadojtours.com, administrado desde el sistema (ver migrations/016).
// - Contenido (permiso 'sitio_web'): datos generales, Nosotros, galería, rutas de vuelo, preguntas frecuentes, páginas.
// - Solicitudes de la página (permiso 'reservas_web'): cotizaciones de vuelo y mensajes de contacto.
// Cada cambio del panel queda en Actividad y se puede deshacer (op 'sitio.fila', ver deshacer.js).
import crypto from 'node:crypto';
import pool from '../db.js';
import { registrarLogEn } from './log.js';
import { anotarCambio, enTransaccion } from './reservasWeb.js';
import { normalizarFecha } from './pago.js';
import { tienePermiso } from './permisos.js';
import { ErrorApi, listar } from './listado.js';
import { optimizarFoto } from './foto.js';
import { avisarContacto, avisarCotizacion } from './correo/avisos.js';

// ── Utilidades ──

const texto = (v, max) => String(v ?? '').trim().replace(/[ \t]+/g, ' ').slice(0, max);
const textoLargo = (v, max) => String(v ?? '').trim().replace(/\r\n/g, '\n').slice(0, max);
const nulo = (v) => (v === '' || v === undefined ? null : v);
const bool = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
const entero = (v, porDefecto = 0) => (Number.isInteger(Number(v)) ? Number(v) : porDefecto);
const leerJson = (valor, porDefecto) => {
  if (valor === null || valor === undefined || valor === '') return porDefecto;
  if (typeof valor === 'object') return valor;
  try { return JSON.parse(valor); } catch { return porDefecto; }
};
const digitos = (v) => String(v ?? '').replace(/\D/g, '');
const RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RE_URL_ARCHIVO = /^(https?:\/\/[^\s/]+)?\/api\/public\/archivos\/\d+$/;
const RE_HTTPS = /^https:\/\/[^\s]+$/;

/** Foto: subida al sistema (/api/public/archivos/:id) o una url https. '' → null. */
const urlImagen = (v, campo) => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (RE_URL_ARCHIVO.test(s) || RE_HTTPS.test(s)) return s.slice(0, 500);
  throw new ErrorApi(400, `La foto de ${campo} debe subirse al sistema o ser un enlace https.`);
};
const urlHttps = (v, campo) => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (RE_HTTPS.test(s)) return s.slice(0, 500);
  throw new ErrorApi(400, `El enlace de ${campo} debe empezar con https://`);
};
const correoOpcional = (v) => {
  const s = texto(v, 150);
  if (s && !RE_CORREO.test(s)) throw new ErrorApi(400, 'El correo no es válido.');
  return s || null;
};
const whatsappValido = (v) => {
  const s = texto(v, 40);
  const n = digitos(s).length;
  if (n < 7 || n > 15) throw new ErrorApi(400, 'El WhatsApp no es válido.');
  return s;
};
const lista = (v, max, campo) => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new ErrorApi(400, `${campo} debe ser una lista.`);
  if (v.length > max) throw new ErrorApi(400, `${campo}: máximo ${max} elementos.`);
  return v;
};

// ── Filas con "deshacer" ──
// Solo estas tablas y columnas se pueden restaurar desde Actividad.
// (validar: validadores compartidos con otros módulos de contenido, ej. utils/destinos.js)
export const validar = { texto, textoLargo, nulo, bool, entero, leerJson, lista, urlImagen, correoOpcional, whatsappValido };

export const TABLAS = {
  configuracion: { clave: 'clave', columnas: ['valor'] },
  sitio_about_content: {
    clave: 'id',
    columnas: ['historia_titulo', 'historia_parrafo1', 'historia_parrafo2', 'foto_placeholder', 'stats', 'equipo', 'actualizado_por'],
  },
  sitio_faq: { clave: 'id', columnas: ['pregunta', 'respuesta', 'categoria', 'orden', 'publicado', 'actualizado_por'] },
  sitio_paginas: { clave: 'id', columnas: ['slug', 'titulo', 'contenido', 'orden', 'publicado', 'actualizado_por'] },
  sitio_gallery_albums: {
    clave: 'id', columnas: ['nombre', 'fecha', 'publicado', 'fotos', 'descripcion', 'orden', 'viaje_id', 'actualizado_por'],
  },
  sitio_flight_routes: { clave: 'id', columnas: ['origen', 'destino', 'precio_usd', 'orden', 'activo', 'actualizado_por'] },
  sitio_destinos: {
    clave: 'id',
    columnas: ['slug', 'nombre', 'tipo', 'provincia', 'resumen', 'descripcion', 'que_hacer', 'fotos', 'palabras', 'mejor_epoca',
      'distancia', 'orden', 'destacado', 'publicado', 'actualizado_por'],
  },
  sitio_proximos: {
    clave: 'id',
    columnas: ['slug', 'nombre', 'tipo', 'destino', 'anio', 'cuando', 'resumen', 'descripcion', 'precio_estimado', 'fotos',
      'viaje_id', 'fecha_inicio', 'fecha_fin', 'orden', 'publicado', 'actualizado_por'],
  },
  sitio_flight_quotes: { clave: 'id', columnas: ['estado', 'precio_cotizado', 'divisa', 'nota_interna', 'atendida_por', 'estado_at'] },
  sitio_contact_messages: { clave: 'id', columnas: ['estado', 'nota_interna', 'atendida_por', 'estado_at'] },
};

const RE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const aGuardable = (v) => (typeof v === 'string' && RE_ISO.test(v) ? new Date(v) : v);
const aFoto = (v) => (v instanceof Date ? v.toISOString() : v);

/** Foto de la fila (clave + columnas restaurables), comparable y serializable. null si no existe. */
export const leerFila = async (conn, tabla, id, { bloquear = false } = {}) => {
  const t = TABLAS[tabla];
  const [rows] = await conn.query(
    `SELECT ${[t.clave, ...t.columnas].join(', ')} FROM ${tabla} WHERE ${t.clave} = ?${bloquear ? ' FOR UPDATE' : ''}`, [id]);
  if (!rows[0]) return null;
  return Object.fromEntries(Object.entries(rows[0]).map(([k, v]) => [k, aFoto(v)]));
};

export const mismaFila = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Escribe la fila tal como estaba en la foto (insertar, actualizar o borrar). */
export const restaurarFila = async (conn, tabla, id, foto) => {
  const t = TABLAS[tabla];
  if (!foto) {
    await conn.query(`DELETE FROM ${tabla} WHERE ${t.clave} = ?`, [id]);
    return;
  }
  const [existe] = await conn.query(`SELECT ${t.clave} FROM ${tabla} WHERE ${t.clave} = ?`, [id]);
  const valores = t.columnas.map((c) => aGuardable(foto[c] ?? null));
  if (existe[0]) {
    await conn.query(`UPDATE ${tabla} SET ${t.columnas.map((c) => `${c} = ?`).join(', ')} WHERE ${t.clave} = ?`, [...valores, id]);
  } else {
    await conn.query(`INSERT INTO ${tabla} (${[t.clave, ...t.columnas].join(', ')}) VALUES (${[t.clave, ...t.columnas].map(() => '?').join(', ')})`,
      [id, ...valores]);
  }
};

const registrar = async (conn, usuario, { accion, entidad, tabla, id, antes, despues, descripcion }) => {
  if (mismaFila(antes, despues)) return null;
  await anotarCambio(conn, usuario, `/api/sitio/${entidad}/${id}`, accion === 'eliminar' ? 'DELETE' : 'PUT');
  return registrarLogEn(conn, usuario, accion, entidad, Number.isInteger(Number(id)) ? Number(id) : null, descripcion,
    { op: 'sitio.fila', tabla, id, antes, despues });
};

// ── CRUD genérico de contenido ──

/**
 * spec = { tabla, entidad, nombre (para Actividad), uuid?, normalizar(body, antes) → { columna: valor },
 *          aDto(fila), etiqueta(fila) → texto corto }
 */
export const crud = (spec) => {
  const t = TABLAS[spec.tabla];
  const leerCompleta = async (conn, id) => {
    const [rows] = await conn.query(`SELECT * FROM ${spec.tabla} WHERE ${t.clave} = ?`, [id]);
    return rows[0] || null;
  };
  const conDuplicado = async (fn) => {
    try { return await fn(); } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new ErrorApi(409, spec.duplicado || 'Ya existe un registro igual.');
      throw error;
    }
  };

  return {
    obtener: async (id) => {
      const fila = await leerCompleta(pool, id);
      if (!fila) throw new ErrorApi(404, `${spec.nombre} no encontrado.`);
      return spec.aDto(fila);
    },

    crear: (body, usuario) => enTransaccion((conn) => conDuplicado(async () => {
      const valores = { ...(await spec.normalizar(body, null, conn)), actualizado_por: usuario };
      const id = spec.uuid ? crypto.randomUUID() : null;
      const cols = Object.keys(valores);
      const [r] = await conn.query(
        `INSERT INTO ${spec.tabla} (${spec.uuid ? `${t.clave}, ` : ''}${cols.join(', ')}) VALUES (${spec.uuid ? '?, ' : ''}${cols.map(() => '?').join(', ')})`,
        [...(spec.uuid ? [id] : []), ...cols.map((c) => valores[c])]);
      const nuevoId = spec.uuid ? id : r.insertId;
      const despues = await leerFila(conn, spec.tabla, nuevoId);
      const logId = await registrar(conn, usuario, {
        accion: 'crear', entidad: spec.entidad, tabla: spec.tabla, id: nuevoId, antes: null, despues,
        descripcion: `${usuario} creó ${spec.articulo} ${spec.nombre.toLowerCase()} "${spec.etiqueta(despues)}" de la página web`,
      });
      return { ...spec.aDto(await leerCompleta(conn, nuevoId)), logId };
    })),

    actualizar: (id, body, usuario) => enTransaccion((conn) => conDuplicado(async () => {
      const antes = await leerFila(conn, spec.tabla, id, { bloquear: true });
      if (!antes) throw new ErrorApi(404, `${spec.nombre} no encontrado.`);
      const valores = { ...(await spec.normalizar(body, antes, conn)), actualizado_por: usuario };
      const cols = Object.keys(valores);
      await conn.query(`UPDATE ${spec.tabla} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE ${t.clave} = ?`,
        [...cols.map((c) => valores[c]), id]);
      const despues = await leerFila(conn, spec.tabla, id);
      // Si solo cambió "actualizado_por" no se registra nada
      const sinAutor = (f) => ({ ...f, actualizado_por: null });
      const logId = mismaFila(sinAutor(antes), sinAutor(despues)) ? null : await registrar(conn, usuario, {
        accion: 'editar', entidad: spec.entidad, tabla: spec.tabla, id, antes, despues,
        descripcion: `${usuario} editó ${spec.articulo} ${spec.nombre.toLowerCase()} "${spec.etiqueta(despues)}" de la página web`,
      });
      return { ...spec.aDto(await leerCompleta(conn, id)), logId };
    })),

    eliminar: (id, usuario) => enTransaccion(async (conn) => {
      const antes = await leerFila(conn, spec.tabla, id, { bloquear: true });
      if (!antes) throw new ErrorApi(404, `${spec.nombre} no encontrado.`);
      await conn.query(`DELETE FROM ${spec.tabla} WHERE ${t.clave} = ?`, [id]);
      const logId = await registrar(conn, usuario, {
        accion: 'eliminar', entidad: spec.entidad, tabla: spec.tabla, id, antes, despues: null,
        descripcion: `${usuario} eliminó ${spec.articulo} ${spec.nombre.toLowerCase()} "${spec.etiqueta(antes)}" de la página web`,
      });
      return { id, eliminado: true, logId };
    }),
  };
};

// ── Datos generales del sitio (configuracion 'sitio_general') ──

const CLAVE_GENERAL = 'sitio_general';
const REDES = ['instagram', 'facebook', 'tiktok', 'youtube', 'x'];

const generalVacio = () => ({
  nombre: '', eslogan: '', whatsapp: '', telefono: '', correo: '', direccion: '', horario: '', mapaUrl: null,
  redes: Object.fromEntries(REDES.map((r) => [r, null])),
  inicio: { titulo: '', subtitulo: '', imagen: null, botonTexto: '', botonEnlace: '' },
  aviso: { activo: false, texto: '' },
});

const leerGeneral = async (conn = pool) => {
  const [rows] = await conn.query('SELECT valor FROM configuracion WHERE clave = ?', [CLAVE_GENERAL]);
  const guardado = leerJson(rows[0]?.valor, {});
  const base = generalVacio();
  return {
    ...base, ...guardado,
    redes: { ...base.redes, ...(guardado.redes || {}) },
    inicio: { ...base.inicio, ...(guardado.inicio || {}) },
    aviso: { ...base.aviso, ...(guardado.aviso || {}) },
  };
};

const normalizarGeneral = (b = {}) => {
  const inicio = b.inicio || {};
  const aviso = b.aviso || {};
  const redes = b.redes || {};
  const whatsapp = texto(b.whatsapp, 40);
  if (whatsapp) whatsappValido(whatsapp);
  return {
    nombre: texto(b.nombre, 120),
    eslogan: texto(b.eslogan, 200),
    whatsapp,
    telefono: texto(b.telefono, 40),
    correo: correoOpcional(b.correo) || '',
    direccion: texto(b.direccion, 300),
    horario: texto(b.horario, 200),
    mapaUrl: urlHttps(b.mapaUrl, 'el mapa'),
    redes: Object.fromEntries(REDES.map((r) => [r, urlHttps(redes[r], r)])),
    inicio: {
      titulo: texto(inicio.titulo, 150),
      subtitulo: texto(inicio.subtitulo, 300),
      imagen: urlImagen(inicio.imagen, 'la portada'),
      botonTexto: texto(inicio.botonTexto, 40),
      botonEnlace: texto(inicio.botonEnlace, 300),
    },
    aviso: { activo: !!bool(aviso.activo), texto: texto(aviso.texto, 300) },
  };
};

export const obtenerGeneral = () => leerGeneral();

export const guardarGeneral = (body, usuario) => enTransaccion(async (conn) => {
  const datos = normalizarGeneral(body);
  const antes = await leerFila(conn, 'configuracion', CLAVE_GENERAL, { bloquear: true });
  await conn.query(
    'INSERT INTO configuracion (clave, valor) VALUES (?, ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)',
    [CLAVE_GENERAL, JSON.stringify(datos)]);
  const despues = await leerFila(conn, 'configuracion', CLAVE_GENERAL);
  const logId = await registrar(conn, usuario, {
    accion: 'editar', entidad: 'sitio_general', tabla: 'configuracion', id: CLAVE_GENERAL, antes, despues,
    descripcion: `${usuario} cambió los datos generales de la página web`,
  });
  return { ...(await leerGeneral(conn)), logId };
});

// ── Nosotros (sitio_about_content, id = 1) ──

const aNosotros = (r) => ({
  historiaTitulo: r?.historia_titulo || '',
  historiaParrafo1: r?.historia_parrafo1 || '',
  historiaParrafo2: r?.historia_parrafo2 || '',
  foto: r?.foto_placeholder || null,
  stats: leerJson(r?.stats, []),
  equipo: leerJson(r?.equipo, []),
  actualizadoPor: r?.actualizado_por || null,
  actualizadoAt: r?.updated_at || null,
});

export const obtenerNosotros = async (conn = pool) => {
  const [rows] = await conn.query('SELECT * FROM sitio_about_content WHERE id = 1');
  return aNosotros(rows[0]);
};

export const guardarNosotros = (b = {}, usuario) => enTransaccion(async (conn) => {
  const stats = lista(b.stats, 8, 'Las cifras').map((s, i) => {
    const valor = texto(s?.valor, 20);
    const etiqueta = texto(s?.etiqueta, 60);
    if (!valor || !etiqueta) throw new ErrorApi(400, `La cifra ${i + 1} necesita valor y etiqueta.`);
    return { valor, etiqueta };
  });
  const equipo = lista(b.equipo, 30, 'El equipo').map((p, i) => {
    const nombre = texto(p?.nombre, 100);
    if (!nombre) throw new ErrorApi(400, `La persona ${i + 1} del equipo necesita nombre.`);
    return { nombre, cargo: texto(p?.cargo, 100), bio: texto(p?.bio, 500), foto: urlImagen(p?.foto, nombre) };
  });
  const antes = await leerFila(conn, 'sitio_about_content', 1, { bloquear: true });
  const valores = [
    texto(b.historiaTitulo, 255), textoLargo(b.historiaParrafo1, 5000), textoLargo(b.historiaParrafo2, 5000),
    urlImagen(b.foto, 'Nosotros'), JSON.stringify(stats), JSON.stringify(equipo), usuario,
  ];
  await conn.query(
    `INSERT INTO sitio_about_content (id, historia_titulo, historia_parrafo1, historia_parrafo2, foto_placeholder, stats, equipo, actualizado_por)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE historia_titulo = VALUES(historia_titulo), historia_parrafo1 = VALUES(historia_parrafo1),
       historia_parrafo2 = VALUES(historia_parrafo2), foto_placeholder = VALUES(foto_placeholder), stats = VALUES(stats),
       equipo = VALUES(equipo), actualizado_por = VALUES(actualizado_por)`, valores);
  const despues = await leerFila(conn, 'sitio_about_content', 1);
  const logId = await registrar(conn, usuario, {
    accion: 'editar', entidad: 'sitio_nosotros', tabla: 'sitio_about_content', id: 1, antes, despues,
    descripcion: `${usuario} cambió la sección Nosotros de la página web`,
  });
  return { ...(await obtenerNosotros(conn)), logId };
});

// ── Preguntas frecuentes ──

const aFaq = (r) => ({
  id: r.id, pregunta: r.pregunta, respuesta: r.respuesta, categoria: r.categoria, orden: Number(r.orden),
  publicado: !!r.publicado, actualizadoPor: r.actualizado_por ?? null, updatedAt: r.updated_at ?? null,
});

export const faq = crud({
  tabla: 'sitio_faq', entidad: 'sitio_faq', nombre: 'Pregunta', articulo: 'la',
  etiqueta: (f) => String(f.pregunta).slice(0, 60),
  aDto: aFaq,
  normalizar: (b) => {
    const pregunta = texto(b.pregunta, 300);
    const respuesta = textoLargo(b.respuesta, 5000);
    if (pregunta.length < 5) throw new ErrorApi(400, 'Escribe la pregunta.');
    if (!respuesta) throw new ErrorApi(400, 'Escribe la respuesta.');
    return { pregunta, respuesta, categoria: texto(b.categoria, 60) || null, orden: entero(b.orden), publicado: b.publicado === undefined ? 1 : bool(b.publicado) };
  },
});

const FILTROS_FAQ = {
  id: ['id', 'num'], pregunta: ['pregunta', 'contains'], respuesta: ['respuesta', 'contains'], categoria: ['categoria', 'contains'],
  orden: ['orden', 'num'], publicado: ['publicado', 'bool'], actualizadoPor: ['actualizado_por', 'contains'], createdAt: ['created_at', 'date'],
};

export const listarFaq = (query, { publico = false } = {}) => listar({
  sql: 'SELECT * FROM sitio_faq', query, fechaColumna: 'created_at',
  filtros: publico ? { id: FILTROS_FAQ.id, pregunta: FILTROS_FAQ.pregunta, respuesta: FILTROS_FAQ.respuesta, categoria: FILTROS_FAQ.categoria } : FILTROS_FAQ,
  fijos: publico ? ['publicado = 1'] : [],
  orden: 'orden ASC, id ASC',
  mapear: publico ? (r) => ({ id: r.id, pregunta: r.pregunta, respuesta: r.respuesta, categoria: r.categoria }) : aFaq,
});

// ── Páginas (políticas, términos…) ──

const aPagina = (r) => ({
  id: r.id, slug: r.slug, titulo: r.titulo, contenido: r.contenido || '', orden: Number(r.orden), publicado: !!r.publicado,
  actualizadoPor: r.actualizado_por ?? null, updatedAt: r.updated_at ?? null,
});

export const paginas = crud({
  tabla: 'sitio_paginas', entidad: 'sitio_pagina', nombre: 'Página', articulo: 'la', duplicado: 'Ya existe una página con esa dirección (slug).',
  etiqueta: (p) => p.titulo,
  aDto: aPagina,
  normalizar: (b, antes) => {
    const titulo = texto(b.titulo ?? antes?.titulo, 150);
    const slug = String(b.slug ?? antes?.slug ?? '').trim().toLowerCase();
    if (titulo.length < 3) throw new ErrorApi(400, 'Escribe el título.');
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) {
      throw new ErrorApi(400, 'La dirección (slug) solo lleva minúsculas, números y guiones. Ej: politica-cancelacion');
    }
    const publicado = b.publicado === undefined ? Number(antes?.publicado ?? 0) : bool(b.publicado);
    const contenido = textoLargo(b.contenido ?? antes?.contenido, 100000);
    if (publicado && !contenido) throw new ErrorApi(400, 'Escribe el contenido antes de publicar la página.');
    return { slug, titulo, contenido, orden: entero(b.orden ?? antes?.orden), publicado };
  },
});

const FILTROS_PAGINA = {
  id: ['id', 'num'], slug: ['slug', 'contains'], titulo: ['titulo', 'contains'], contenido: ['contenido', 'contains'],
  orden: ['orden', 'num'], publicado: ['publicado', 'bool'], actualizadoPor: ['actualizado_por', 'contains'], createdAt: ['created_at', 'date'],
};

export const listarPaginas = (query, { publico = false } = {}) => listar({
  sql: 'SELECT * FROM sitio_paginas', query, fechaColumna: 'created_at',
  filtros: publico ? { id: FILTROS_PAGINA.id, slug: FILTROS_PAGINA.slug, titulo: FILTROS_PAGINA.titulo } : FILTROS_PAGINA,
  fijos: publico ? ['publicado = 1'] : [],
  orden: 'orden ASC, id ASC',
  // En el listado público va sin contenido (se pide por slug)
  mapear: publico ? (r) => ({ slug: r.slug, titulo: r.titulo, updatedAt: r.updated_at }) : aPagina,
});

export const paginaPublica = async (slug) => {
  const [rows] = await pool.query('SELECT * FROM sitio_paginas WHERE slug = ? AND publicado = 1', [String(slug || '').toLowerCase()]);
  if (!rows[0]) throw new ErrorApi(404, 'Página no encontrada.');
  const p = rows[0];
  return { slug: p.slug, titulo: p.titulo, contenido: p.contenido || '', updatedAt: p.updated_at };
};

// ── Galería ──

const aAlbum = (r) => ({
  id: r.id, nombre: r.nombre, descripcion: r.descripcion || '', fecha: r.fecha || null, viajeId: r.viaje_id ?? null,
  orden: Number(r.orden || 0), publicado: !!r.publicado, fotos: leerJson(r.fotos, []),
  actualizadoPor: r.actualizado_por ?? null, createdAt: r.created_at ?? null, updatedAt: r.updated_at ?? null,
});

export const galeria = crud({
  tabla: 'sitio_gallery_albums', entidad: 'sitio_album', nombre: 'Álbum', articulo: 'el', uuid: true,
  etiqueta: (a) => a.nombre,
  aDto: aAlbum,
  normalizar: async (b, antes, conn) => {
    const nombre = texto(b.nombre ?? antes?.nombre, 255);
    if (nombre.length < 2) throw new ErrorApi(400, 'Escribe el nombre del álbum.');
    const fecha = normalizarFecha(b.fecha ?? antes?.fecha);
    if (fecha === false) throw new ErrorApi(400, 'La fecha del álbum no es válida (AAAA-MM-DD).');
    const fotos = b.fotos === undefined ? leerJson(antes?.fotos, []) : lista(b.fotos, 300, 'Las fotos').map((f, i) => {
      const url = String(f?.url ?? '').trim();
      if (!RE_URL_ARCHIVO.test(url)) throw new ErrorApi(400, `La foto ${i + 1} debe subirse al sistema (POST /api/sitio/fotos).`);
      return { url, descripcion: texto(f?.descripcion, 200) };
    });
    const publicado = b.publicado === undefined ? Number(antes?.publicado ?? 0) : bool(b.publicado);
    if (publicado && !fotos.length) throw new ErrorApi(400, 'Agrega al menos una foto antes de publicar el álbum.');
    const viajeId = nulo(b.viajeId === undefined ? antes?.viaje_id : b.viajeId);
    if (viajeId !== null) {
      const [v] = await conn.query('SELECT id FROM viajes WHERE id = ?', [Number(viajeId)]);
      if (!v[0]) throw new ErrorApi(400, 'El viaje del álbum no existe.');
    }
    return {
      nombre, fecha: fecha || null, publicado, fotos: JSON.stringify(fotos),
      descripcion: textoLargo(b.descripcion ?? antes?.descripcion, 2000) || null,
      orden: entero(b.orden ?? antes?.orden), viaje_id: viajeId === null ? null : Number(viajeId),
    };
  },
});

const FILTROS_ALBUM = {
  id: ['id', 'eq'], nombre: ['nombre', 'contains'], descripcion: ['descripcion', 'contains'], fecha: ['fecha', 'eq'],
  viajeId: ['viaje_id', 'num'], orden: ['orden', 'num'], publicado: ['publicado', 'bool'],
  actualizadoPor: ['actualizado_por', 'contains'], createdAt: ['created_at', 'date'],
};

export const listarGaleria = (query, { publico = false } = {}) => listar({
  sql: 'SELECT * FROM sitio_gallery_albums', query, fechaColumna: 'created_at',
  filtros: publico ? { id: FILTROS_ALBUM.id, nombre: FILTROS_ALBUM.nombre, fecha: FILTROS_ALBUM.fecha, viajeId: FILTROS_ALBUM.viajeId } : FILTROS_ALBUM,
  fijos: publico ? ['publicado = 1'] : [],
  orden: 'orden ASC, created_at DESC, id ASC',
  mapear: publico ? (r) => {
    const a = aAlbum(r);
    return { id: a.id, nombre: a.nombre, descripcion: a.descripcion, fecha: a.fecha, viajeId: a.viajeId, fotos: a.fotos };
  } : aAlbum,
});

export const albumPublico = async (id) => {
  const [rows] = await pool.query('SELECT * FROM sitio_gallery_albums WHERE id = ? AND publicado = 1', [String(id)]);
  if (!rows[0]) throw new ErrorApi(404, 'Álbum no encontrado.');
  const a = aAlbum(rows[0]);
  return { id: a.id, nombre: a.nombre, descripcion: a.descripcion, fecha: a.fecha, viajeId: a.viajeId, fotos: a.fotos };
};

// ── Rutas de vuelo (precio de referencia) ──

const aRuta = (r) => ({
  id: r.id, origen: r.origen, destino: r.destino, precioUsd: Number(r.precio_usd), orden: Number(r.orden || 0),
  activo: !!r.activo, actualizadoPor: r.actualizado_por ?? null, updatedAt: r.updated_at ?? null,
});

export const rutas = crud({
  tabla: 'sitio_flight_routes', entidad: 'sitio_ruta', nombre: 'Ruta', articulo: 'la',
  etiqueta: (r) => `${r.origen} → ${r.destino}`,
  aDto: aRuta,
  normalizar: (b, antes) => {
    const origen = texto(b.origen ?? antes?.origen, 64);
    const destino = texto(b.destino ?? antes?.destino, 64);
    if (!origen || !destino) throw new ErrorApi(400, 'Escribe el origen y el destino.');
    const precio = Number(b.precioUsd ?? antes?.precio_usd);
    if (!Number.isFinite(precio) || precio <= 0) throw new ErrorApi(400, 'El precio debe ser mayor que cero.');
    return {
      origen, destino, precio_usd: Math.round(precio * 100) / 100, orden: entero(b.orden ?? antes?.orden),
      activo: b.activo === undefined ? Number(antes?.activo ?? 1) : bool(b.activo),
    };
  },
});

const FILTROS_RUTA = {
  id: ['id', 'num'], origen: ['origen', 'contains'], destino: ['destino', 'contains'], precioUsd: ['precio_usd', 'num'],
  orden: ['orden', 'num'], activo: ['activo', 'bool'], actualizadoPor: ['actualizado_por', 'contains'], updatedAt: ['updated_at', 'date'],
};

export const listarRutas = (query, { publico = false } = {}) => listar({
  sql: 'SELECT * FROM sitio_flight_routes', query, fechaColumna: 'updated_at',
  filtros: publico ? { id: FILTROS_RUTA.id, origen: FILTROS_RUTA.origen, destino: FILTROS_RUTA.destino } : FILTROS_RUTA,
  fijos: publico ? ['activo = 1'] : [],
  orden: 'orden ASC, id ASC',
  mapear: publico ? (r) => ({ id: r.id, origen: r.origen, destino: r.destino, precioUsd: Number(r.precio_usd) }) : aRuta,
});

// ── Fotos subidas desde el panel (galería, Nosotros, portada) ──

export const TIPOS_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_FOTO = 10 * 1024 * 1024;
const USOS_FOTO = ['galeria', 'sitio', 'destino'];

export const subirFoto = async ({ nombre, mime, datos, uso } = {}, { usuario, base }) => {
  if (!TIPOS_FOTO.includes(mime)) throw new ErrorApi(400, 'Solo se aceptan fotos JPG, PNG o WEBP.');
  const usoFinal = USOS_FOTO.includes(uso) ? uso : 'sitio';
  const buffer = Buffer.from(String(datos || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (!buffer.length) throw new ErrorApi(400, 'El archivo está vacío.');
  if (buffer.length > MAX_FOTO) throw new ErrorApi(413, 'La foto pesa más de 10 MB.');
  const f = await optimizarFoto({ buffer, mime, nombre: String(nombre || 'foto').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 195) });
  const nombreLimpio = f.nombre;
  const [r] = await pool.query(
    'INSERT INTO sitio_archivos (nombre, mime, tamano, datos, uso, subido_por) VALUES (?, ?, ?, ?, ?, ?)',
    [nombreLimpio, f.mime, f.buffer.length, f.buffer, usoFinal, usuario]);
  return { id: r.insertId, url: `${base}/api/public/archivos/${r.insertId}`, nombre: nombreLimpio };
};

// ── Solicitudes de la página: cotizaciones de vuelo y mensajes de contacto ──

export const ESTADOS_COTIZACION = ['pendiente', 'contactado', 'cotizada', 'vendida', 'descartada'];
export const ESTADOS_MENSAJE = ['pendiente', 'leido', 'respondido', 'archivado'];
export const TIPOS_VIAJE = ['ida', 'ida_vuelta', 'multidestino'];
export const CLASES = ['economica', 'premium', 'ejecutiva', 'primera'];
const DIVISAS = ['USD', 'DOP', 'EUR'];
const LIMITE_POR_HORA = Number(process.env.SOLICITUDES_WEB_LIMITE_IP) || 5;

const limitarPorIp = async (conn, tabla, ip) => {
  if (!ip) return;
  const [[{ n }]] = await conn.query(
    `SELECT COUNT(*) AS n FROM ${tabla} WHERE ip = ? AND creado_en > NOW() - INTERVAL 1 HOUR`, [String(ip).slice(0, 45)]);
  if (Number(n) >= LIMITE_POR_HORA) {
    throw new ErrorApi(429, 'Ya recibimos varias solicitudes desde tu conexión. Escríbenos por WhatsApp y te ayudamos.');
  }
};

const hoy = () => new Date().toISOString().slice(0, 10);

/** POST /api/public/vuelos/cotizacion */
export const crearCotizacion = async (b = {}, { ip = null } = {}) => {
  const tipoViaje = String(b.tipoViaje || 'ida_vuelta');
  if (!TIPOS_VIAJE.includes(tipoViaje)) throw new ErrorApi(400, 'Elige el tipo de viaje.');
  const origen = texto(b.origen, 255);
  const destino = texto(b.destino, 255);
  if (origen.length < 2 || destino.length < 2) throw new ErrorApi(400, 'Escribe el origen y el destino.');
  const salida = normalizarFecha(b.fechaSalida);
  if (!salida) throw new ErrorApi(400, 'Elige la fecha de salida.');
  if (salida < hoy()) throw new ErrorApi(400, 'La fecha de salida ya pasó.');
  const regreso = normalizarFecha(b.fechaRegreso);
  if (regreso === false) throw new ErrorApi(400, 'La fecha de regreso no es válida.');
  if (tipoViaje === 'ida_vuelta' && !regreso) throw new ErrorApi(400, 'Elige la fecha de regreso.');
  if (regreso && regreso < salida) throw new ErrorApi(400, 'El regreso no puede ser antes de la salida.');
  const adultos = Number(b.adultos ?? 1);
  const ninos = Number(b.ninos ?? 0);
  if (!Number.isInteger(adultos) || adultos < 1 || adultos > 9) throw new ErrorApi(400, 'Adultos: de 1 a 9.');
  if (!Number.isInteger(ninos) || ninos < 0 || ninos > 9) throw new ErrorApi(400, 'Niños: de 0 a 9.');
  const clase = String(b.clase || 'economica');
  if (!CLASES.includes(clase)) throw new ErrorApi(400, 'Elige la clase.');
  const nombre = texto(b.nombre, 255);
  if (nombre.length < 3) throw new ErrorApi(400, 'Escribe tu nombre completo.');
  const whatsapp = whatsappValido(b.whatsapp);
  const correo = correoOpcional(b.correo);
  const nota = textoLargo(b.nota, 2000) || null;

  return enTransaccion(async (conn) => {
    await limitarPorIp(conn, 'sitio_flight_quotes', ip);
    const id = crypto.randomUUID();
    await conn.query(
      `INSERT INTO sitio_flight_quotes (id, tipo_viaje, origen, destino, fecha_salida, fecha_regreso, adultos, ninos, clase,
         nombre, whatsapp, correo, nota, estado, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?)`,
      [id, tipoViaje, origen, destino, salida, regreso || null, adultos, ninos, clase, nombre, whatsapp, correo, nota,
        ip ? String(ip).slice(0, 45) : null]);
    await anotarCambio(conn, 'web', `/api/cotizaciones-vuelo/nueva/${id}`);
    await registrarLogEn(conn, 'web', 'crear', 'cotizacion_vuelo', null,
      `Nueva cotización de vuelo: ${nombre} · ${origen} → ${destino} · ${salida} · ${adultos + ninos} pasajero(s)`);
    return { id, estado: 'pendiente' };
  }).then((res) => {
    avisarCotizacion({ tipoViaje, origen, destino, fechaSalida: salida, fechaRegreso: regreso || null, adultos, ninos, clase, nombre, whatsapp, correo, nota });
    return res;
  });
};

/** POST /api/public/contacto */
export const crearMensaje = async (b = {}, { ip = null } = {}) => {
  const nombre = texto(b.nombre, 255);
  if (nombre.length < 3) throw new ErrorApi(400, 'Escribe tu nombre completo.');
  const whatsapp = whatsappValido(b.whatsapp);
  const correo = correoOpcional(b.correo);
  const motivo = texto(b.motivo, 64) || null;
  const mensaje = textoLargo(b.mensaje, 3000);
  if (mensaje.length < 5) throw new ErrorApi(400, 'Escribe tu mensaje.');

  return enTransaccion(async (conn) => {
    await limitarPorIp(conn, 'sitio_contact_messages', ip);
    const id = crypto.randomUUID();
    await conn.query(
      `INSERT INTO sitio_contact_messages (id, nombre, whatsapp, correo, motivo, mensaje, estado, ip)
       VALUES (?, ?, ?, ?, ?, ?, 'pendiente', ?)`,
      [id, nombre, whatsapp, correo, motivo, mensaje, ip ? String(ip).slice(0, 45) : null]);
    await anotarCambio(conn, 'web', `/api/mensajes-contacto/nuevo/${id}`);
    await registrarLogEn(conn, 'web', 'crear', 'mensaje_contacto', null,
      `Nuevo mensaje de contacto de ${nombre}${motivo ? ` (${motivo})` : ''}`);
    return { id, estado: 'pendiente' };
  }).then((res) => { avisarContacto({ nombre, whatsapp, correo, motivo, mensaje }); return res; });
};

const aCotizacion = (r) => ({
  id: r.id, tipoViaje: r.tipo_viaje, origen: r.origen, destino: r.destino, fechaSalida: r.fecha_salida,
  fechaRegreso: r.fecha_regreso, adultos: Number(r.adultos), ninos: Number(r.ninos), clase: r.clase,
  nombre: r.nombre, whatsapp: r.whatsapp, correo: r.correo ?? null, nota: r.nota ?? null, estado: r.estado,
  precioCotizado: r.precio_cotizado === null || r.precio_cotizado === undefined ? null : Number(r.precio_cotizado),
  divisa: r.divisa ?? null, notaInterna: r.nota_interna ?? null, atendidaPor: r.atendida_por ?? null,
  estadoAt: r.estado_at ?? null, creadoEn: r.creado_en,
});

const aMensaje = (r) => ({
  id: r.id, nombre: r.nombre, whatsapp: r.whatsapp, correo: r.correo ?? null, motivo: r.motivo, mensaje: r.mensaje,
  estado: r.estado, notaInterna: r.nota_interna ?? null, atendidaPor: r.atendida_por ?? null,
  estadoAt: r.estado_at ?? null, creadoEn: r.creado_en,
});

const FILTROS_COTIZACION = {
  id: ['id', 'eq'], tipoViaje: ['tipo_viaje', 'eq'], origen: ['origen', 'contains'], destino: ['destino', 'contains'],
  fechaSalida: ['fecha_salida', 'eq'], fechaRegreso: ['fecha_regreso', 'eq'], adultos: ['adultos', 'num'], ninos: ['ninos', 'num'],
  clase: ['clase', 'eq'], nombre: ['nombre', 'contains'], whatsapp: ['whatsapp', 'contains'], correo: ['correo', 'contains'],
  nota: ['nota', 'contains'], estado: ['estado', 'eq', ESTADOS_COTIZACION], precioCotizado: ['precio_cotizado', 'num'],
  divisa: ['divisa', 'eq'], notaInterna: ['nota_interna', 'contains'], atendidaPor: ['atendida_por', 'contains'],
  estadoAt: ['estado_at', 'date'], creadoEn: ['creado_en', 'date'],
};

const FILTROS_MENSAJE = {
  id: ['id', 'eq'], nombre: ['nombre', 'contains'], whatsapp: ['whatsapp', 'contains'], correo: ['correo', 'contains'],
  motivo: ['motivo', 'contains'], mensaje: ['mensaje', 'contains'], estado: ['estado', 'eq', ESTADOS_MENSAJE],
  notaInterna: ['nota_interna', 'contains'], atendidaPor: ['atendida_por', 'contains'],
  estadoAt: ['estado_at', 'date'], creadoEn: ['creado_en', 'date'],
};

export const listarCotizaciones = (query) => listar({
  sql: 'SELECT * FROM sitio_flight_quotes', query, filtros: FILTROS_COTIZACION, fechaColumna: 'creado_en',
  orden: 'creado_en DESC, id DESC', mapear: aCotizacion,
});

export const listarMensajes = (query) => listar({
  sql: 'SELECT * FROM sitio_contact_messages', query, filtros: FILTROS_MENSAJE, fechaColumna: 'creado_en',
  orden: 'creado_en DESC, id DESC', mapear: aMensaje,
});

const contadores = async (tabla, estados) => {
  const [rows] = await pool.query(`SELECT estado, COUNT(*) AS n FROM ${tabla} GROUP BY estado`);
  const salida = Object.fromEntries(estados.map((e) => [e, 0]));
  for (const r of rows) if (r.estado in salida) salida[r.estado] = Number(r.n);
  return salida;
};
export const contadoresCotizaciones = () => contadores('sitio_flight_quotes', ESTADOS_COTIZACION);
export const contadoresMensajes = () => contadores('sitio_contact_messages', ESTADOS_MENSAJE);

const obtenerSolicitud = async (tabla, id, mapear, nombre) => {
  const [rows] = await pool.query(`SELECT * FROM ${tabla} WHERE id = ?`, [String(id)]);
  if (!rows[0]) throw new ErrorApi(404, `${nombre} no encontrada.`);
  return mapear(rows[0]);
};
export const obtenerCotizacion = (id) => obtenerSolicitud('sitio_flight_quotes', id, aCotizacion, 'Cotización');
export const obtenerMensaje = (id) => obtenerSolicitud('sitio_contact_messages', id, aMensaje, 'Solicitud');

/** PATCH de seguimiento: estado, nota interna y (cotizaciones) precio cotizado + divisa. */
const atender = ({ tabla, entidad, estados, mapear, nombre, conPrecio }) => (id, b = {}, usuario) => enTransaccion(async (conn) => {
  const antes = await leerFila(conn, tabla, String(id), { bloquear: true });
  if (!antes) throw new ErrorApi(404, `${nombre} no encontrada.`);
  const estado = b.estado === undefined ? antes.estado : String(b.estado);
  if (!estados.includes(estado)) throw new ErrorApi(400, 'Estado inválido.');
  const notaInterna = b.notaInterna === undefined ? antes.nota_interna : (textoLargo(b.notaInterna, 2000) || null);
  const sets = ['estado = ?', 'nota_interna = ?', 'atendida_por = ?'];
  const params = [estado, notaInterna, usuario];
  if (estado !== antes.estado) sets.push('estado_at = NOW()');
  const cambios = [];
  if (estado !== antes.estado) cambios.push(`estado ${antes.estado} → ${estado}`);
  if ((notaInterna ?? null) !== (antes.nota_interna ?? null)) cambios.push('nota interna');
  if (conPrecio) {
    let precio = antes.precio_cotizado === null ? null : Number(antes.precio_cotizado);
    if (b.precioCotizado !== undefined) {
      precio = b.precioCotizado === null || b.precioCotizado === '' ? null : Number(b.precioCotizado);
      if (precio !== null && (!Number.isFinite(precio) || precio < 0)) throw new ErrorApi(400, 'El precio cotizado no es válido.');
    }
    const divisa = b.divisa === undefined ? antes.divisa : (b.divisa ? String(b.divisa).toUpperCase() : null);
    if (divisa && !DIVISAS.includes(divisa)) throw new ErrorApi(400, `Divisa inválida (${DIVISAS.join(', ')}).`);
    sets.push('precio_cotizado = ?', 'divisa = ?');
    params.push(precio, precio === null ? divisa : (divisa || 'USD'));
    const antesPrecio = antes.precio_cotizado === null ? null : Number(antes.precio_cotizado);
    if (precio !== antesPrecio) cambios.push(`precio ${precio === null ? 'quitado' : `${precio} ${divisa || 'USD'}`}`);
  }
  if (!cambios.length) return { ...(await obtenerSolicitud(tabla, id, mapear, nombre)), logId: null };

  await conn.query(`UPDATE ${tabla} SET ${sets.join(', ')} WHERE id = ?`, [...params, String(id)]);
  const despues = await leerFila(conn, tabla, String(id));
  const [[fila]] = await conn.query(`SELECT * FROM ${tabla} WHERE id = ?`, [String(id)]);
  const logId = await registrar(conn, usuario, {
    accion: 'editar', entidad, tabla, id: String(id), antes, despues,
    descripcion: `${usuario} atendió la ${nombre.toLowerCase()} de ${fila.nombre}: ${cambios.join(', ')}`,
  });
  return { ...mapear(fila), logId };
});

export const atenderCotizacion = atender({
  tabla: 'sitio_flight_quotes', entidad: 'cotizacion_vuelo', estados: ESTADOS_COTIZACION, mapear: aCotizacion,
  nombre: 'Cotización', conPrecio: true,
});
export const atenderMensaje = atender({
  tabla: 'sitio_contact_messages', entidad: 'mensaje_contacto', estados: ESTADOS_MENSAJE, mapear: aMensaje,
  nombre: 'Solicitud de contacto', conPrecio: false,
});

// ── Pendientes para el panel (avisos) ──

/** GET /api/web/pendientes — lo que espera respuesta, según los permisos del usuario. */
export const pendientesWeb = async (auth) => {
  const salida = {};
  if (tienePermiso(auth, 'reservas_web')) {
    const alcance = auth.esAdmin || auth.todosViajes ? '' : 'AND viaje_id IN (?)';
    const [[r]] = await pool.query(
      `SELECT COUNT(*) AS n FROM reservas_web WHERE estado = 'pendiente' AND hold_hasta > NOW() ${alcance}`,
      alcance ? [auth.viajes?.length ? auth.viajes : [0]] : []);
    const [[c]] = await pool.query("SELECT COUNT(*) AS n FROM sitio_flight_quotes WHERE estado = 'pendiente'");
    const [[m]] = await pool.query("SELECT COUNT(*) AS n FROM sitio_contact_messages WHERE estado = 'pendiente'");
    Object.assign(salida, { reservasWeb: Number(r.n), cotizacionesVuelo: Number(c.n), mensajesContacto: Number(m.n) });
  }
  if (tienePermiso(auth, 'sitio_web')) {
    const alcance = auth.esAdmin || auth.todosViajes ? '' : 'AND viaje_id IN (?)';
    const [[r]] = await pool.query(`SELECT COUNT(*) AS n FROM resenas WHERE estado = 'pendiente' ${alcance}`,
      alcance ? [auth.viajes?.length ? auth.viajes : [0]] : []);
    salida.resenas = Number(r.n);
  }
  salida.total = Object.values(salida).reduce((s, n) => s + n, 0);
  return salida;
};

// ── Público: todo lo general en una sola llamada ──

export const sitioPublico = async () => {
  const [general, nosotros] = await Promise.all([leerGeneral(), obtenerNosotros()]);
  const { actualizadoPor, actualizadoAt, ...nosotrosPublico } = nosotros;
  return { general, nosotros: nosotrosPublico };
};
