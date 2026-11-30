import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import { crearReservaPublica, disponibilidad, ErrorReserva } from '../utils/reservasWeb.js';
import { prepararBase, cerrarBase, crearViajePublicado, solicitud } from './helpers.js';

before(prepararBase);
after(cerrarBase);

test('de 8 reservas simultáneas por el último cupo, solo una lo consigue', async () => {
  const viaje = await crearViajePublicado({ cupo: 3 });
  await crearReservaPublica(solicitud(viaje.id, 2)); // quedan 1 cupo

  const intentos = await Promise.allSettled(
    Array.from({ length: 8 }, () => crearReservaPublica(solicitud(viaje.id, 1))));

  const exitosas = intentos.filter((r) => r.status === 'fulfilled');
  const rechazadas = intentos.filter((r) => r.status === 'rejected');
  assert.equal(exitosas.length, 1, 'exactamente una reserva debe tomar el último cupo');
  for (const r of rechazadas) {
    assert.ok(r.reason instanceof ErrorReserva, `error inesperado: ${r.reason?.message}`);
    assert.equal(r.reason.status, 409);
  }

  const disp = await disponibilidad(pool, { id: viaje.id, web_cupo: viaje.cupo });
  assert.deepEqual(disp, { cupo: 3, usados: 3, libres: 0 });
});

test('una reserva de 2 no entra si solo queda 1 cupo, aunque compitan varias', async () => {
  const viaje = await crearViajePublicado({ cupo: 5 });
  // 5 cupos y 4 solicitudes de 2 a la vez: entran 2 (4 cupos) y sobra 1 que no alcanza para nadie
  const intentos = await Promise.allSettled(
    Array.from({ length: 4 }, () => crearReservaPublica(solicitud(viaje.id, 2))));
  assert.equal(intentos.filter((r) => r.status === 'fulfilled').length, 2);
  const [[{ n }]] = await pool.query('SELECT SUM(adultos + ninos) AS n FROM reservas_web WHERE viaje_id = ?', [viaje.id]);
  assert.equal(Number(n), 4);
});

test('los códigos son únicos y siguen el formato SDJ-AA-00000 aunque se reserve en varios viajes a la vez', async () => {
  const viajes = await Promise.all([1, 2, 3].map(() => crearViajePublicado({ cupo: 20 })));
  const reservas = await Promise.all(viajes.flatMap((v) => [1, 2, 3].map(() => crearReservaPublica(solicitud(v.id, 1)))));
  const codigos = reservas.map((r) => r.codigo);
  assert.equal(new Set(codigos).size, codigos.length);
  const aa = String(new Date().getFullYear()).slice(-2);
  for (const c of codigos) assert.match(c, new RegExp(`^SDJ-${aa}-\\d{5}$`));
  for (const r of reservas) assert.ok(r.token.length >= 32);
});

test('rechaza viajes no publicados, capacidad excedida y reservas sin adultos', async () => {
  const viaje = await crearViajePublicado({ cupo: 10 });

  await assert.rejects(crearReservaPublica(solicitud(viaje.id, [
    { nombre: 'Ana Uno', edad: 30 }, { nombre: 'Ana Dos', edad: 30 }, { nombre: 'Ana Tres', edad: 30 },
  ])), (e) => e.status === 400 && /admite hasta 2 adulto/.test(e.message));

  await assert.rejects(crearReservaPublica(solicitud(viaje.id, [{ nombre: 'Niño Solo', edad: 8 }])),
    (e) => e.status === 400 && /al menos un adulto/.test(e.message));

  await pool.query('UPDATE viajes SET web_publicado = 0 WHERE id = ?', [viaje.id]);
  await assert.rejects(crearReservaPublica(solicitud(viaje.id, 1)), (e) => e.status === 404);

  await pool.query("UPDATE viajes SET web_publicado = 1, web_reservas_hasta = CURDATE() - INTERVAL 1 DAY WHERE id = ?", [viaje.id]);
  await assert.rejects(crearReservaPublica(solicitud(viaje.id, 1)), (e) => e.status === 409 && /cerraron/.test(e.message));
});
