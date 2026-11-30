import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import {
  crearReservaPublica, consultarReservaPublica, expirarReservasVencidas, cambiarEstadoReserva,
} from '../utils/reservasWeb.js';
import { prepararBase, cerrarBase, crearViajePublicado, solicitud, ADMIN } from './helpers.js';

before(prepararBase);
after(cerrarBase);

const vencer = (id) => pool.query('UPDATE reservas_web SET hold_hasta = NOW() - INTERVAL 1 MINUTE WHERE id = ?', [id]);

test('la pre-reserva aparta el cupo por las horas configuradas', async () => {
  await pool.query("UPDATE configuracion SET valor = '24' WHERE clave = 'reservas_web_hold_horas'");
  const viaje = await crearViajePublicado({ cupo: 5 });
  const r = await crearReservaPublica(solicitud(viaje.id, 1));
  assert.ok(r.minutosRestantes > 23 * 60 && r.minutosRestantes <= 24 * 60, `minutos: ${r.minutosRestantes}`);
  await pool.query("UPDATE configuracion SET valor = '48' WHERE clave = 'reservas_web_hold_horas'");
});

test('una reserva vencida libera su cupo aunque la tarea todavía no haya pasado', async () => {
  const viaje = await crearViajePublicado({ cupo: 1 });
  const r = await crearReservaPublica(solicitud(viaje.id, 1));
  await assert.rejects(crearReservaPublica(solicitud(viaje.id, 1)), (e) => e.status === 409);

  await vencer(r.id);
  const publica = await consultarReservaPublica(r.codigo, r.token);
  assert.equal(publica.estado, 'expirada');
  assert.equal(publica.puedeSubirComprobante, false);

  const nueva = await crearReservaPublica(solicitud(viaje.id, 1));
  assert.ok(nueva.codigo);
});

test('la tarea programada pasa a expirada solo las pendientes/contactadas vencidas', async () => {
  const viaje = await crearViajePublicado({ cupo: 10 });
  const vencida = await crearReservaPublica(solicitud(viaje.id, 1));
  const contactadaVencida = await crearReservaPublica(solicitud(viaje.id, 1));
  const vigente = await crearReservaPublica(solicitud(viaje.id, 1));
  const rechazada = await crearReservaPublica(solicitud(viaje.id, 1));

  await cambiarEstadoReserva(contactadaVencida.id, { estado: 'contactado' }, { usuario: 'PRUEBA', auth: ADMIN });
  await cambiarEstadoReserva(rechazada.id, { estado: 'rechazada', motivo: 'Sin salida' }, { usuario: 'PRUEBA', auth: ADMIN });
  await Promise.all([vencida.id, contactadaVencida.id, rechazada.id].map(vencer));

  const [[{ antes }]] = await pool.query('SELECT COALESCE(MAX(id), 0) AS antes FROM cambios');
  const codigos = await expirarReservasVencidas();
  assert.deepEqual(new Set(codigos), new Set([vencida.codigo, contactadaVencida.codigo]));

  const [filas] = await pool.query('SELECT id, estado, estado_por FROM reservas_web WHERE id IN (?)',
    [[vencida.id, contactadaVencida.id, vigente.id, rechazada.id]]);
  const estado = Object.fromEntries(filas.map((f) => [f.id, f]));
  assert.equal(estado[vencida.id].estado, 'expirada');
  assert.equal(estado[vencida.id].estado_por, 'sistema');
  assert.equal(estado[contactadaVencida.id].estado, 'expirada');
  assert.equal(estado[vigente.id].estado, 'pendiente');
  assert.equal(estado[rechazada.id].estado, 'rechazada');

  // Avisa a las pantallas abiertas
  const [cambios] = await pool.query('SELECT ruta FROM cambios WHERE id > ?', [antes]);
  assert.ok(cambios.some((c) => c.ruta === '/api/reservas-web/expiradas'));

  // Correrla de nuevo no hace nada
  assert.deepEqual(await expirarReservasVencidas(), []);
});

test('no se puede marcar como contactada una reserva vencida', async () => {
  const viaje = await crearViajePublicado({ cupo: 10 });
  const r = await crearReservaPublica(solicitud(viaje.id, 1));
  await vencer(r.id);
  await assert.rejects(
    cambiarEstadoReserva(r.id, { estado: 'contactado' }, { usuario: 'PRUEBA', auth: ADMIN }),
    (e) => e.status === 409 && /expirada/.test(e.message));
});
