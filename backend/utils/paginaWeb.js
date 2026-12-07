// Ficha del viaje en sadojtours.com (pestaña "Página web").
// Se guarda en dos lugares, siempre juntos y en una transacción:
// - viajes (web_publicado, web_cupo, web_reservas_hasta) + viaje_tarifas → lo que usan las reservas web;
// - sitio_trip_content (id_sistema = id del viaje) → lo que muestra la página, con los mismos formatos que ya lee:
//   itinerario [{ titulo, descripcion }], incluye / no_incluye / amenidades [texto], fotos [url portada], galeria [url].
import { fotoViajeWeb, normalizarViajeWeb, restaurarViajeWeb } from './viajeWeb.js';
import { normalizarFecha } from './pago.js';

export const LIMITES = {
  resumenCorto: 140, descripcionLarga: 5000, destino: 255, categoria: 32, etiqueta: 255,
  itinerarioDias: 30, itinerarioTitulo: 150, itinerarioDescripcion: 2000,
  items: 60, item: 150, galeria: 30, planDescripcion: 1000, seoTitulo: 70, seoDescripcion: 170,
};

export const TIPOS_FOTO = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_FOTO = 10 * 1024 * 1024; // 10 MB

/** URL de una foto subida: /api/public/archivos/<id> (absoluta o relativa). */
const RE_URL_ARCHIVO = /^(https?:\/\/[^\s/]+)?\/api\/public\/archivos\/\d+$/;

// Las filas que creó el sitio viejo traen "TODO…" como relleno: se muestran vacías
const limpio = (v) => {
  const s = String(v ?? '').trim();
  return /^TODO\b/i.test(s) ? '' : s;
};
const leerJson = (valor, porDefecto) => {
  if (valor === null || valor === undefined || valor === '') return porDefecto;
  try {
    const v = typeof valor === 'string' ? JSON.parse(valor) : valor;
    return v ?? porDefecto;
  } catch {
    return porDefecto;
  }
};
const lista = (valor) => (Array.isArray(valor) ? valor : []);

/**
 * Estado completo de la ficha. Siempre con las mismas claves y en el mismo orden:
 * se compara con JSON.stringify para el "deshacer".
 */
export const fotoPagina = async (conn, viajeId) => {
  const web = await fotoViajeWeb(conn, viajeId);
  if (!web) return null;
  const [rows] = await conn.query('SELECT * FROM sitio_trip_content WHERE id_sistema = ?', [String(viajeId)]);
  const t = rows[0] || {};
  const plan = leerJson(t.plan_pago, {}) || {};
  return {
    publicado: web.publicado,
    destacado: !!t.destacado,
    contenido: {
      resumenCorto: limpio(t.resumen_corto),
      descripcionLarga: limpio(t.descripcion_larga),
      destino: limpio(t.destino),
      categoria: limpio(t.categoria),
      etiqueta: limpio(t.etiqueta),
    },
    fotos: {
      portada: lista(leerJson(t.fotos, []))[0] || null,
      galeria: lista(leerJson(t.galeria, [])).map(String),
    },
    itinerario: lista(leerJson(t.itinerario, [])).map((d) => ({ titulo: String(d?.titulo ?? ''), descripcion: String(d?.descripcion ?? '') })),
    incluye: lista(leerJson(t.incluye, [])).map(String),
    noIncluye: lista(leerJson(t.no_incluye, [])).map(String),
    amenidades: lista(leerJson(t.amenidades, [])).map(String),
    tarifas: web.tarifas,
    cupo: web.cupo,
    reservasHasta: web.reservasHasta,
    planPago: {
      inicial: plan.inicial === null || plan.inicial === undefined ? null : Number(plan.inicial),
      fechaLimite: plan.fechaLimite || null,
      descripcion: String(plan.descripcion || ''),
    },
    seo: { titulo: t.seo_titulo || '', descripcion: t.seo_descripcion || '' },
  };
};

/** Lo que falta para poder publicar (lista vacía = se puede). */
export const requisitosPublicar = (d) => [
  !d.contenido.resumenCorto && 'el resumen corto',
  !d.fotos.portada && 'la foto de portada',
  !d.tarifas.some((t) => t.activa && t.precioAdulto > 0) && 'una tarifa activa con precio',
  !(d.cupo > 0) && 'los cupos para la web',
].filter(Boolean);

const texto = (v, max) => String(v ?? '').trim().replace(/[ \t]+/g, ' ').slice(0, max);
const listaTextos = (valor, max) => {
  const vistos = new Set();
  const salida = [];
  for (const item of lista(valor)) {
    const t = texto(item, LIMITES.item);
    if (!t || vistos.has(t.toLowerCase())) continue;
    vistos.add(t.toLowerCase());
    salida.push(t);
    if (salida.length >= max) break;
  }
  return salida;
};
const urlFoto = (v) => {
  const s = String(v ?? '').trim();
  return RE_URL_ARCHIVO.test(s) ? s : null;
};

/**
 * Valida el cuerpo de PUT /api/viajes/:id/pagina (misma forma que fotoPagina).
 * Los requisitos para publicar solo se exigen al pasar de no publicado a publicado:
 * un viaje que ya estaba publicado se puede seguir editando aunque le falte algo.
 */
export const normalizarPagina = (body = {}, antes = null) => {
  const web = normalizarViajeWeb({ cupo: body.cupo, reservasHasta: body.reservasHasta, tarifas: body.tarifas, publicado: false });
  if (web.error) return web;

  const c = body.contenido || {};
  const contenido = {
    resumenCorto: texto(c.resumenCorto, LIMITES.resumenCorto),
    descripcionLarga: String(c.descripcionLarga ?? '').trim().slice(0, LIMITES.descripcionLarga),
    destino: texto(c.destino, LIMITES.destino),
    categoria: texto(c.categoria, LIMITES.categoria),
    etiqueta: texto(c.etiqueta, LIMITES.etiqueta),
  };

  const f = body.fotos || {};
  if (f.portada && !urlFoto(f.portada)) return { error: 'La foto de portada no es válida. Vuelve a subirla.' };
  const galeria = lista(f.galeria).map(urlFoto);
  if (galeria.some((u) => !u)) return { error: 'Una de las fotos de la galería no es válida. Vuelve a subirla.' };
  if (galeria.length > LIMITES.galeria) return { error: `Máximo ${LIMITES.galeria} fotos en la galería.` };
  const fotos = { portada: urlFoto(f.portada), galeria: [...new Set(galeria)] };

  const itinerario = lista(body.itinerario)
    .map((d) => ({ titulo: texto(d?.titulo, LIMITES.itinerarioTitulo), descripcion: String(d?.descripcion ?? '').trim().slice(0, LIMITES.itinerarioDescripcion) }))
    .filter((d) => d.titulo || d.descripcion);
  if (itinerario.length > LIMITES.itinerarioDias) return { error: `Máximo ${LIMITES.itinerarioDias} días de itinerario.` };
  if (itinerario.some((d) => !d.titulo)) return { error: 'Cada día del itinerario necesita un título.' };

  const p = body.planPago || {};
  let inicial = null;
  if (p.inicial !== null && p.inicial !== undefined && p.inicial !== '') {
    inicial = Number(p.inicial);
    if (!Number.isFinite(inicial) || inicial < 0) return { error: 'El monto inicial del plan de pago no es válido.' };
    inicial = Math.round(inicial * 100) / 100;
  }
  const fechaLimite = normalizarFecha(p.fechaLimite);
  if (fechaLimite === false) return { error: 'La fecha límite de pago no es válida.' };

  const s = body.seo || {};
  const datos = {
    publicado: !!body.publicado,
    destacado: !!body.destacado,
    contenido,
    fotos,
    itinerario,
    incluye: listaTextos(body.incluye, LIMITES.items),
    noIncluye: listaTextos(body.noIncluye, LIMITES.items),
    amenidades: listaTextos(body.amenidades, LIMITES.items),
    tarifas: web.datos.tarifas,
    cupo: web.datos.cupo,
    reservasHasta: web.datos.reservasHasta,
    planPago: { inicial, fechaLimite, descripcion: String(p.descripcion ?? '').trim().slice(0, LIMITES.planDescripcion) },
    seo: { titulo: texto(s.titulo, LIMITES.seoTitulo), descripcion: texto(s.descripcion, LIMITES.seoDescripcion) },
  };

  if (datos.publicado && !antes?.publicado) {
    const faltan = requisitosPublicar(datos);
    if (faltan.length) return { error: `Para publicar falta ${faltan.join(', ')}.` };
  }
  return { datos };
};

/** Deja la ficha exactamente como `d` (forma de fotoPagina). Sirve para guardar y para deshacer. */
export const guardarPagina = async (conn, viajeId, d, usuario = null) => {
  await restaurarViajeWeb(conn, viajeId,
    { publicado: d.publicado, cupo: d.cupo, reservasHasta: d.reservasHasta, tarifas: d.tarifas });

  const [[viaje]] = await conn.query("SELECT nombre, COALESCE(divisa, 'USD') AS divisa FROM viajes WHERE id = ?", [viajeId]);
  // Precio "desde" que muestra la página: la tarifa activa más barata, en la columna de la divisa del viaje
  const precios = d.tarifas.filter((t) => t.activa && t.precioAdulto > 0).map((t) => t.precioAdulto);
  const desde = precios.length ? Math.min(...precios) : 0;
  const colPrecio = viaje.divisa === 'DOP' ? 'precio_rd' : 'precio_usd';

  const valores = {
    nombre_sistema: viaje.nombre,
    categoria: d.contenido.categoria,
    destino: d.contenido.destino,
    etiqueta: d.contenido.etiqueta,
    descripcion_larga: d.contenido.descripcionLarga,
    resumen_corto: d.contenido.resumenCorto || null,
    destacado: d.destacado ? 1 : 0,
    publicado: d.publicado ? 1 : 0,
    fotos: JSON.stringify(d.fotos.portada ? [d.fotos.portada] : []),
    galeria: JSON.stringify(d.fotos.galeria),
    itinerario: JSON.stringify(d.itinerario),
    incluye: JSON.stringify(d.incluye),
    no_incluye: JSON.stringify(d.noIncluye),
    amenidades: JSON.stringify(d.amenidades),
    plan_pago: JSON.stringify(d.planPago),
    seo_titulo: d.seo.titulo || null,
    seo_descripcion: d.seo.descripcion || null,
    actualizado_por: usuario,
    [colPrecio]: desde,
  };
  const columnas = Object.keys(valores);
  await conn.query(
    `INSERT INTO sitio_trip_content (id_sistema, ${columnas.join(', ')}) VALUES (?, ${columnas.map(() => '?').join(', ')})
     ON DUPLICATE KEY UPDATE ${columnas.map((k) => `${k} = VALUES(${k})`).join(', ')}`,
    [String(viajeId), ...columnas.map((k) => valores[k])]);
};

/** "publicó en la web, contenido, fotos…" — qué cambió, para el registro de actividad. */
export const resumirCambios = (antes, despues) => {
  const cambios = [];
  if (antes.publicado !== despues.publicado) cambios.push(despues.publicado ? 'lo publicó en la web' : 'lo quitó de la web');
  if (antes.destacado !== despues.destacado) cambios.push(despues.destacado ? 'lo destacó en el inicio' : 'lo quitó del inicio');
  const secciones = [
    ['contenido', 'contenido'], ['fotos', 'fotos'], ['itinerario', 'itinerario'],
    ['incluye', 'incluye'], ['noIncluye', 'no incluye'], ['amenidades', 'amenidades'], ['tarifas', 'tarifas'],
    ['planPago', 'plan de pago'], ['seo', 'SEO'],
  ];
  for (const [clave, nombre] of secciones) {
    if (JSON.stringify(antes[clave]) !== JSON.stringify(despues[clave])) cambios.push(nombre);
  }
  if (antes.cupo !== despues.cupo) cambios.push(`cupo web ${antes.cupo ?? '—'} → ${despues.cupo ?? '—'}`);
  if (antes.reservasHasta !== despues.reservasHasta) cambios.push(`reservas hasta ${despues.reservasHasta || 'sin límite'}`);
  return cambios;
};

/** Enlace de la ficha en la página. Plantilla en SITIO_URL_VIAJE con {id} y {slug}; si no, SITIO_URL + /viaje/{id}. */
const baseSitio = () => (process.env.SITIO_URL || 'https://sadojtours.com').replace(/\/+$/, '');
export const urlPublicaViaje = (viaje) =>
  (process.env.SITIO_URL_VIAJE || `${baseSitio()}/viaje/{id}`)
    .replace('{id}', encodeURIComponent(viaje.id))
    .replace('{slug}', encodeURIComponent(viaje.slug || viaje.id));
