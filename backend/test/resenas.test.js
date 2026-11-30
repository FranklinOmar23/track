import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import {
  generarInvitaciones, estadoResenasViaje, consultarInvitacion, enviarResena, listarResenas, resumenAprobadas, moderarResena,
} from '../utils/resenas.js';
import { prepararBase, cerrarBase, deshacer, ADMIN, PNG_1X1 } from './helpers.js';

before(prepararBase);
after(cerrarBase);

const CTX = { usuario: 'PRUEBA', auth: ADMIN };

/** Viaje cerrado con 2 habitaciones: 3 adultos y 1 niño. */
const crearViajeCerrado = async () => {
  const [v] = await pool.query(
    "INSERT INTO viajes (nombre, slug, estado, fecha_inicio) VALUES (?, ?, 'cerrado', '2026-10-09')",
    [`Riu Makao ${Date.now()}`, `riu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`]);
  const [h1] = await pool.query("INSERT INTO habitaciones (numero, tipo, total, viaje_id) VALUES ('1', 'Doble', 0, ?)", [v.insertId]);
  const [h2] = await pool.query("INSERT INTO habitaciones (numero, tipo, total, viaje_id) VALUES ('2', 'Doble', 0, ?)", [v.insertId]);
  const [c] = await pool.query("INSERT INTO clientes (nombre, telefono) VALUES ('Wendy Urena', '809-555-0111')");
  await pool.query(
    `INSERT INTO personas (habitacion_id, nombre, posicion, es_nino, cliente_id) VALUES
     (?, 'Wendy Urena', 1, 0, ?), (?, 'Leydi Sena', 2, 0, NULL),
     (?, 'Germania Muñoz', 1, 0, NULL), (?, 'Sebastián Muñoz (8 años)', 2, 1, NULL)`,
    [h1.insertId, c.insertId, h1.insertId, h2.insertId, h2.insertId]);
  return v.insertId;
};

const tokenDe = async (viajeId, nombre) => {
  const [[i]] = await pool.query('SELECT token FROM resenas_invitaciones WHERE viaje_id = ? AND nombre = ?', [viajeId, nombre]);
  return i.token;
};

test('genera un enlace por adulto (no niños), sin duplicar, y solo en viajes cerrados', async () => {
  const viajeId = await crearViajeCerrado();
  assert.deepEqual(await generarInvitaciones(viajeId, CTX), { creadas: 3, renovadas: 0 });
  assert.deepEqual(await generarInvitaciones(viajeId, CTX), { creadas: 0, renovadas: 0 });

  const estado = await estadoResenasViaje(viajeId, ADMIN);
  assert.equal(estado.resumen.pasajeros, 3);
  assert.deepEqual(estado.pasajeros.map((p) => p.nombre), ['Wendy Urena', 'Leydi Sena', 'Germania Muñoz']);
  assert.equal(estado.pasajeros[0].telefono, '809-555-0111', 'el teléfono sale de la ficha del cliente');
  assert.match(estado.pasajeros[0].invitacion.url, /\/r\/[A-Za-z0-9]{10}$/);

  await pool.query("UPDATE viajes SET estado = 'activo' WHERE id = ?", [viajeId]);
  await assert.rejects(generarInvitaciones(viajeId, CTX), (e) => e.status === 409);
});

test('el enlace es de un solo uso, la reseña queda pendiente y verificada', async () => {
  const viajeId = await crearViajeCerrado();
  await generarInvitaciones(viajeId, CTX);
  const token = await tokenDe(viajeId, 'Wendy Urena');

  assert.equal((await consultarInvitacion(token)).estado, 'disponible');
  const { id } = await enviarResena(token, {
    calificacion: 5, texto: 'Todo salió perfecto, el guía estuvo pendiente.',
    foto: { nombre: 'foto.png', mime: 'image/png', datos: PNG_1X1 },
  });
  const [[r]] = await pool.query('SELECT * FROM resenas WHERE id = ?', [id]);
  assert.equal(r.estado, 'pendiente');
  assert.equal(r.verificada, 1);
  assert.equal(r.nombre, 'Wendy U.');
  assert.ok(r.foto_archivo_id);

  assert.equal((await consultarInvitacion(token)).estado, 'usada');
  await assert.rejects(enviarResena(token, { calificacion: 4, texto: 'Otra reseña más con el mismo enlace' }), (e) => e.status === 409);

  // Dos envíos a la vez con el mismo enlace: entra uno solo
  const otro = await tokenDe(viajeId, 'Leydi Sena');
  const intentos = await Promise.allSettled([1, 2, 3].map(() => enviarResena(otro, { calificacion: 5, texto: 'Me encantó pagar por cuotas.' })));
  assert.equal(intentos.filter((x) => x.status === 'fulfilled').length, 1);
});

test('un enlace vencido no sirve y se renueva al generar de nuevo', async () => {
  const viajeId = await crearViajeCerrado();
  await generarInvitaciones(viajeId, CTX);
  const token = await tokenDe(viajeId, 'Germania Muñoz');
  await pool.query('UPDATE resenas_invitaciones SET expira_at = NOW() - INTERVAL 1 DAY WHERE token = ?', [token]);
  await assert.rejects(enviarResena(token, { calificacion: 4, texto: 'Muy buena organización.' }), (e) => e.status === 410);
  assert.deepEqual(await generarInvitaciones(viajeId, CTX), { creadas: 0, renovadas: 1 });
  assert.notEqual(await tokenDe(viajeId, 'Germania Muñoz'), token);
});

test('la página solo ve aprobadas; promedio por viaje; moderar y deshacer', async () => {
  const viajeId = await crearViajeCerrado();
  await generarInvitaciones(viajeId, CTX);
  const a = await enviarResena(await tokenDe(viajeId, 'Wendy Urena'), { calificacion: 5, texto: 'Excelente viaje, repetiría.' });
  const b = await enviarResena(await tokenDe(viajeId, 'Leydi Sena'), { calificacion: 4, texto: 'Muy bien todo, gracias.' });
  await enviarResena(await tokenDe(viajeId, 'Germania Muñoz'), { calificacion: 1, texto: 'No me gustó para nada.' });

  const publicas = async () => (await listarResenas({ viajeId }, { base: 'http://x', soloAprobadas: true })).data.data;
  assert.equal((await publicas()).length, 0);

  await moderarResena(a.id, { estado: 'aprobada' }, CTX);
  const { logId } = await moderarResena(b.id, { estado: 'aprobada', destacada: true }, CTX);
  const lista = await publicas();
  assert.deepEqual(lista.map((r) => r.id), [b.id, a.id], 'destacadas primero');
  assert.equal(lista[0].verificada, true);

  const resumen = await resumenAprobadas(viajeId);
  assert.equal(resumen.total, 2);
  assert.equal(resumen.promedio, 4.5);

  await deshacer(logId);
  const [[r]] = await pool.query('SELECT estado, destacada FROM resenas WHERE id = ?', [b.id]);
  assert.deepEqual({ ...r }, { estado: 'pendiente', destacada: 0 });
});
