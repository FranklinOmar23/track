// Destinos de la página: lugares de RD (y fuera) donde se hacen tours o hay resorts, aunque no haya una salida programada.
// Sirven de inspiración: la ficha muestra los viajes publicados que coinciden y, si no hay, el cliente pide que se lo armen.
// Se editan desde el panel (Sitio web → Destinos). Cada cambio queda en Actividad y se puede deshacer (op 'sitio.fila').
import pool from '../db.js';
import { ErrorApi, listar } from './listado.js';
import { crud, validar } from './sitio.js';

const { texto, textoLargo, bool, entero, leerJson, lista, urlImagen } = validar;

export const TIPOS_DESTINO = ['playa', 'montana', 'rio', 'resort', 'ciudad', 'internacional'];
const RE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** "Bahía de las Águilas" → "bahia-de-las-aguilas" */
export const aSlug = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);

const aDestino = (r) => ({
  id: r.id,
  slug: r.slug,
  nombre: r.nombre,
  tipo: r.tipo,
  provincia: r.provincia || '',
  resumen: r.resumen || '',
  descripcion: r.descripcion || '',
  queHacer: leerJson(r.que_hacer, []),
  fotos: leerJson(r.fotos, []),
  palabras: r.palabras || '',
  mejorEpoca: r.mejor_epoca || '',
  distancia: r.distancia || '',
  orden: Number(r.orden || 0),
  destacado: !!r.destacado,
  publicado: !!r.publicado,
  actualizadoPor: r.actualizado_por ?? null,
  createdAt: r.created_at ?? null,
  updatedAt: r.updated_at ?? null,
});

const aPublico = (r) => {
  const { orden, publicado, actualizadoPor, createdAt, ...d } = aDestino(r);
  return d;
};

export const destinos = crud({
  tabla: 'sitio_destinos', entidad: 'sitio_destino', nombre: 'Destino', articulo: 'el',
  duplicado: 'Ya hay un destino con esa dirección (slug). Cámbiala.',
  etiqueta: (d) => d.nombre,
  aDto: aDestino,
  normalizar: (b, antes) => {
    const nombre = texto(b.nombre ?? antes?.nombre, 150);
    if (nombre.length < 2) throw new ErrorApi(400, 'Escribe el nombre del destino.');

    const slug = texto(b.slug ?? antes?.slug, 100).toLowerCase() || aSlug(nombre);
    if (!RE_SLUG.test(slug)) throw new ErrorApi(400, 'La dirección (slug) solo puede tener minúsculas, números y guiones.');

    const tipo = String(b.tipo ?? antes?.tipo ?? '');
    if (!TIPOS_DESTINO.includes(tipo)) throw new ErrorApi(400, `Elige el tipo de destino: ${TIPOS_DESTINO.join(', ')}.`);

    const fotos = (b.fotos === undefined ? leerJson(antes?.fotos, []) : lista(b.fotos, 30, 'Las fotos')).map((f, i) => {
      const url = urlImagen(f?.url, `la foto ${i + 1}`);
      if (!url) throw new ErrorApi(400, `La foto ${i + 1} no tiene dirección. Vuelve a subirla.`);
      return { url, descripcion: texto(f?.descripcion, 200) };
    });

    const queHacer = (b.queHacer === undefined ? leerJson(antes?.que_hacer, []) : lista(b.queHacer, 20, 'Qué hacer'))
      .map((x) => texto(x, 150)).filter(Boolean);

    const resumen = texto(b.resumen ?? antes?.resumen, 300);
    const publicado = b.publicado === undefined ? Number(antes?.publicado ?? 0) : bool(b.publicado);
    if (publicado && !fotos.length) throw new ErrorApi(400, 'Sube al menos una foto antes de publicar el destino.');
    if (publicado && !resumen) throw new ErrorApi(400, 'Escribe el resumen antes de publicar el destino.');

    return {
      nombre,
      slug,
      tipo,
      provincia: texto(b.provincia ?? antes?.provincia, 80) || null,
      resumen: resumen || null,
      descripcion: textoLargo(b.descripcion ?? antes?.descripcion, 5000) || null,
      que_hacer: JSON.stringify(queHacer),
      fotos: JSON.stringify(fotos),
      palabras: texto(b.palabras ?? antes?.palabras, 255) || null,
      mejor_epoca: texto(b.mejorEpoca ?? antes?.mejor_epoca, 120) || null,
      distancia: texto(b.distancia ?? antes?.distancia, 80) || null,
      orden: entero(b.orden ?? antes?.orden),
      destacado: b.destacado === undefined ? Number(antes?.destacado ?? 0) : bool(b.destacado),
      publicado,
    };
  },
});

const FILTROS = {
  id: ['id', 'num'], slug: ['slug', 'eq'], nombre: ['nombre', 'contains'], tipo: ['tipo', 'eq'], provincia: ['provincia', 'contains'],
  resumen: ['resumen', 'contains'], descripcion: ['descripcion', 'contains'], palabras: ['palabras', 'contains'],
  mejorEpoca: ['mejor_epoca', 'contains'], distancia: ['distancia', 'contains'], orden: ['orden', 'num'],
  destacado: ['destacado', 'bool'], publicado: ['publicado', 'bool'], actualizadoPor: ['actualizado_por', 'contains'],
  createdAt: ['created_at', 'date'],
};
const PUBLICOS = ['id', 'slug', 'nombre', 'tipo', 'provincia', 'destacado'];

/** Listado paginado. Público: solo publicados y sin datos internos. Orden: destacados, orden y nombre. */
export const listarDestinos = (query, { publico = false } = {}) => listar({
  sql: 'SELECT * FROM sitio_destinos', query, fechaColumna: 'created_at',
  filtros: publico ? Object.fromEntries(PUBLICOS.map((k) => [k, FILTROS[k]])) : FILTROS,
  fijos: publico ? ['publicado = 1'] : [],
  orden: 'destacado DESC, orden ASC, nombre ASC, id ASC',
  mapear: publico ? aPublico : aDestino,
});

export const destinoPublico = async (slug) => {
  const [rows] = await pool.query('SELECT * FROM sitio_destinos WHERE slug = ? AND publicado = 1', [String(slug || '').slice(0, 100)]);
  if (!rows[0]) throw new ErrorApi(404, 'Destino no encontrado.');
  return aPublico(rows[0]);
};
