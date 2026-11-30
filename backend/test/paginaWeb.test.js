import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import { fotoPagina, normalizarPagina, guardarPagina } from '../utils/paginaWeb.js';
import { OPERACIONES } from '../utils/deshacer.js';
import { prepararBase, cerrarBase } from './helpers.js';

before(prepararBase);
after(cerrarBase);

const crearViaje = async (divisa = 'DOP') => {
  const [r] = await pool.query(
    "INSERT INTO viajes (nombre, slug, divisa, estado) VALUES (?, ?, ?, 'activo')",
    [`Bayahíbe ${Date.now()}`, `bayahibe-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, divisa]);
  return r.insertId;
};

const FICHA = {
  publicado: true,
  destacado: true,
  contenido: { resumenCorto: '4 días y 3 noches todo incluido', descripcionLarga: 'Hotel frente a la playa.', destino: 'Bayahíbe, La Romana', categoria: 'Nacional', etiqueta: 'Últimos cupos' },
  fotos: { portada: '/api/public/archivos/1', galeria: ['/api/public/archivos/2', '/api/public/archivos/3'] },
  itinerario: [{ titulo: 'Día 1', descripcion: 'Salida desde Santo Domingo' }],
  incluye: ['Transporte', 'Hotel todo incluido'],
  noIncluye: ['Propinas'],
  amenidades: ['Piscina'],
  tarifas: [{ tipoHabitacion: 'Doble', precioAdulto: 15000, precioNino: 8000, maxAdultos: 2, maxNinos: 2 },
    { tipoHabitacion: 'Single', precioAdulto: 21000 }],
  cupo: 15,
  reservasHasta: '2027-03-15',
  planPago: { inicial: 3000, fechaLimite: '2027-03-20', descripcion: 'Pagos mensuales' },
  seo: { titulo: 'Bayahíbe Semana Santa', descripcion: 'Todo incluido' },
};

test('guarda la ficha en sitio_trip_content con los formatos que lee la página, y se lee igual', async () => {
  const viajeId = await crearViaje('DOP');
  const { datos, error } = normalizarPagina(FICHA, await fotoPagina(pool, viajeId));
  assert.equal(error, undefined);
  await guardarPagina(pool, viajeId, datos, 'PRUEBA');

  const [[fila]] = await pool.query('SELECT * FROM sitio_trip_content WHERE id_sistema = ?', [String(viajeId)]);
  assert.equal(fila.publicado, 1);
  assert.equal(fila.destacado, 1);
  assert.deepEqual(JSON.parse(fila.fotos), ['/api/public/archivos/1']);
  assert.deepEqual(JSON.parse(fila.itinerario), [{ titulo: 'Día 1', descripcion: 'Salida desde Santo Domingo' }]);
  assert.deepEqual(JSON.parse(fila.incluye), ['Transporte', 'Hotel todo incluido']);
  assert.equal(Number(fila.precio_rd), 15000, 'precio "desde" = tarifa activa más barata, en la divisa del viaje');
  assert.equal(fila.actualizado_por, 'PRUEBA');

  const [[viaje]] = await pool.query('SELECT web_publicado, web_cupo, web_reservas_hasta FROM viajes WHERE id = ?', [viajeId]);
  assert.deepEqual({ ...viaje }, { web_publicado: 1, web_cupo: 15, web_reservas_hasta: '2027-03-15' });

  const leida = await fotoPagina(pool, viajeId);
  assert.equal(leida.contenido.destino, 'Bayahíbe, La Romana');
  assert.equal(leida.tarifas.length, 2);
  assert.deepEqual(leida.planPago, { inicial: 3000, fechaLimite: '2027-03-20', descripcion: 'Pagos mensuales' });
});

test('para publicar por primera vez exige portada, resumen, tarifa y cupo', async () => {
  const viajeId = await crearViaje();
  const antes = await fotoPagina(pool, viajeId);
  const { error } = normalizarPagina({ ...FICHA, fotos: { galeria: [] }, cupo: null }, antes);
  assert.match(error, /foto de portada/);
  assert.match(error, /cupos para la web/);
});

test('los "TODO" que dejó el sitio viejo se muestran vacíos', async () => {
  const viajeId = await crearViaje();
  await pool.query(
    "INSERT INTO sitio_trip_content (id_sistema, categoria, destino, etiqueta, itinerario) VALUES (?, 'TODO: Nacional o Internacional', 'TODO', 'TODO', '[]')",
    [String(viajeId)]);
  const f = await fotoPagina(pool, viajeId);
  assert.deepEqual([f.contenido.categoria, f.contenido.destino, f.contenido.etiqueta], ['', '', '']);
});

test('deshacer devuelve la ficha anterior, y no si alguien la cambió después', async () => {
  const viajeId = await crearViaje();
  const conn = await pool.getConnection();
  try {
    const antes = await fotoPagina(conn, viajeId);
    await guardarPagina(conn, viajeId, normalizarPagina(FICHA, antes).datos);
    const despues = await fotoPagina(conn, viajeId);

    // Otro cambio posterior: no se puede deshacer el primero
    await guardarPagina(conn, viajeId, normalizarPagina({ ...FICHA, cupo: 20 }, despues).datos);
    await assert.rejects(OPERACIONES['viaje.pagina'](conn, { viajeId, antes, despues }), /cambió después/);

    // Sin cambios posteriores sí
    await guardarPagina(conn, viajeId, despues);
    await OPERACIONES['viaje.pagina'](conn, { viajeId, antes, despues });
    assert.deepEqual(await fotoPagina(conn, viajeId), antes);
  } finally {
    conn.release();
  }
});
