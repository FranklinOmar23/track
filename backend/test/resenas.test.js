import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import express from 'express';
import {
  generarInvitaciones, estadoResenasViaje, consultarInvitacion, enviarResena, listarResenas, resumenAprobadas, moderarResena,
  enlaceGrupo, regenerarEnlaceGrupo,
} from '../utils/resenas.js';
import publicArchivos from '../routes/publicArchivos.js';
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

test('el enlace del grupo: pide nombre, no sale verificado, se puede cambiar y se apaga si el viaje se reabre', async () => {
  const viajeId = await crearViajeCerrado();
  const token = await enlaceGrupo(pool, viajeId);
  assert.equal(token.length, 12);
  const consulta = await consultarInvitacion(token);
  assert.equal(consulta.tipo, 'grupo');
  assert.equal(consulta.estado, 'disponible');

  await assert.rejects(enviarResena(token, { calificacion: 5, texto: 'Un viaje inolvidable, gracias.' }), (e) => e.status === 400, 'sin nombre');
  const { id } = await enviarResena(token, { nombre: 'Rosa María Peña', calificacion: 3, texto: 'Bien, pero el bus llegó tarde.' }, { ip: '10.0.0.1' });
  const [[r]] = await pool.query('SELECT nombre, verificada, origen, estado FROM resenas WHERE id = ?', [id]);
  assert.deepEqual({ ...r }, { nombre: 'Rosa M.', verificada: 0, origen: 'grupo', estado: 'pendiente' });

  // Límite por IP: 3 por hora
  await enviarResena(token, { nombre: 'Ana Pérez', calificacion: 5, texto: 'Todo excelente, repetiría.' }, { ip: '10.0.0.1' });
  await enviarResena(token, { nombre: 'Luis Pérez', calificacion: 5, texto: 'Muy buena organización.' }, { ip: '10.0.0.1' });
  await assert.rejects(enviarResena(token, { nombre: 'Otro Más', calificacion: 5, texto: 'Una opinión más desde aquí.' }, { ip: '10.0.0.1' }),
    (e) => e.status === 429);

  // Respondieron y promedio cuentan las del grupo; las rechazadas no
  await moderarResena(id, { estado: 'rechazada' }, CTX);
  const estado = await estadoResenasViaje(viajeId, ADMIN);
  assert.equal(estado.resumen.respondieron, 2);
  assert.equal(estado.resumen.promedio, 5);
  assert.equal(estado.grupo.resenas, 2);

  // Cambiar el enlace: el viejo deja de existir
  await regenerarEnlaceGrupo(viajeId, CTX);
  const nuevo = await enlaceGrupo(pool, viajeId);
  assert.notEqual(nuevo, token);
  await assert.rejects(consultarInvitacion(token), (e) => e.status === 404);

  // Viaje reabierto: el enlace del grupo no recibe opiniones
  await pool.query("UPDATE viajes SET estado = 'activo' WHERE id = ?", [viajeId]);
  assert.equal((await consultarInvitacion(nuevo)).estado, 'vencida');
  await assert.rejects(enviarResena(nuevo, { nombre: 'Ana Pérez', calificacion: 5, texto: 'Todo excelente, repetiría.' }), (e) => e.status === 410);
});

test('la reseña pide al menos 15 letras', async () => {
  const viajeId = await crearViajeCerrado();
  await generarInvitaciones(viajeId, CTX);
  await assert.rejects(enviarResena(await tokenDe(viajeId, 'Wendy Urena'), { calificacion: 5, texto: 'Muy bueno!!' }), (e) => e.status === 400);
});

test('quien no ve todos los viajes no modera reseñas sin viaje', async () => {
  const [r] = await pool.query(
    "INSERT INTO resenas (nombre, calificacion, texto, estado, origen) VALUES ('María Fernández López', 5, 'Reseña vieja del sitio anterior.', 'aprobada', 'migrada')");
  const limitado = { ...ADMIN, esAdmin: false, todosViajes: false, viajes: [] };
  await assert.rejects(moderarResena(r.insertId, { estado: 'rechazada' }, { usuario: 'LIMITADO', auth: limitado }), (e) => e.status === 403);
  // En la página la migrada sale con el nombre recortado; en el panel, completo
  const publica = (await listarResenas({ id: r.insertId }, { base: 'http://x', soloAprobadas: true })).data.data[0];
  assert.equal(publica.nombre, 'María F.');
  const panel = (await listarResenas({ id: r.insertId }, { base: 'http://x', auth: ADMIN })).data.data[0];
  assert.equal(panel.nombre, 'María Fernández López');
});

test('la foto de una reseña sin aprobar no es pública; el panel la ve con su firma', async () => {
  const viajeId = await crearViajeCerrado();
  await generarInvitaciones(viajeId, CTX);
  const { id } = await enviarResena(await tokenDe(viajeId, 'Wendy Urena'), {
    calificacion: 5, texto: 'Todo salió perfecto, gracias.', foto: { nombre: 'foto.png', mime: 'image/png', datos: PNG_1X1 },
  });
  const app = express();
  app.use('/api/public/archivos', publicArchivos);
  const servidor = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  const base = `http://127.0.0.1:${servidor.address().port}`;
  try {
    const enPanel = async () => (await listarResenas({ id }, { base, auth: ADMIN })).data.data[0].foto;
    const firmada = await enPanel();
    assert.match(firmada, /\?k=/);
    const sinFirma = firmada.replace(/\?k=.*$/, '');

    assert.equal((await fetch(sinFirma)).status, 404, 'pendiente: sin firma no se ve');
    assert.equal((await fetch(`${sinFirma}?k=falsa`)).status, 404);
    const conFirma = await fetch(firmada);
    assert.equal(conFirma.status, 200);
    assert.match(conFirma.headers.get('cache-control'), /no-store/);

    await moderarResena(id, { estado: 'aprobada' }, CTX);
    assert.doesNotMatch(await enPanel(), /\?k=/, 'aprobada: URL normal');
    assert.equal((await fetch(sinFirma)).status, 200);

    await moderarResena(id, { estado: 'rechazada' }, CTX);
    assert.equal((await fetch(sinFirma)).status, 404, 'rechazada: deja de verse');
  } finally {
    servidor.closeAllConnections(); // fetch deja la conexión abierta (keep-alive) y close() esperaría para siempre
    await new Promise((ok) => servidor.close(ok));
  }
});
