import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import { crearReservaPublica, consultarReservaPublica, convertirReserva } from '../utils/reservasWeb.js';
import { prepararBase, cerrarBase, crearViajePublicado, solicitud, ADMIN } from './helpers.js';

before(prepararBase);
after(cerrarBase);

const CTX = { usuario: 'PRUEBA', auth: ADMIN };
const FAMILIA = [
  { nombre: 'Yolanda Pérez', edad: 38 },
  { nombre: 'Manuel Ortiz', edad: 40 },
  { nombre: 'Sebastián Ortiz', edad: 8 },
];

test('consulta con código + correo (sin importar mayúsculas) y rechazo con correo equivocado', async () => {
  const viaje = await crearViajePublicado();
  const reserva = await crearReservaPublica(solicitud(viaje.id, 1));

  const porCorreo = await consultarReservaPublica(reserva.codigo.toLowerCase(), { correo: '  PRUEBA@Correo.com ' });
  assert.equal(porCorreo.codigo, reserva.codigo);
  assert.equal(porCorreo.cuenta, null); // aún no convertida: sin estado de cuenta

  const porToken = await consultarReservaPublica(reserva.codigo, reserva.token);
  assert.equal(porToken.codigo, reserva.codigo);

  await assert.rejects(consultarReservaPublica(reserva.codigo, { correo: 'otro@correo.com' }), { status: 404 });
  await assert.rejects(consultarReservaPublica(reserva.codigo, { correo: '' }), { status: 404 });
  await assert.rejects(consultarReservaPublica(reserva.codigo, {}), { status: 404 });
});

test('reserva convertida: estado de cuenta por persona y por mes', async () => {
  const viaje = await crearViajePublicado({ cupo: 10, edadMinimaPago: 5, precioAdulto: 15000, precioNino: 8000 });
  const reserva = await crearReservaPublica(solicitud(viaje.id, FAMILIA));
  const { personaIds } = await convertirReserva(reserva.id, {
    cliente: { modo: 'ninguno' },
    habitacion: { modo: 'nueva', numero: 'C1' },
    abono: { monto: 5000, mes: 'Mar', anio: 2026 },
  }, CTX);
  await pool.query('INSERT INTO pagos (persona_id, mes, monto, anio) VALUES (?, ?, ?, ?), (?, ?, ?, ?), (?, ?, ?, ?)', [
    personaIds[0], 'Ene', 2000, 2026,
    personaIds[1], 'Mar', 1000, 2026,
    personaIds[2], 'Dic', 500, 2025,
  ]);

  const { cuenta } = await consultarReservaPublica(reserva.codigo, { correo: 'prueba@correo.com' });
  assert.ok(cuenta);
  assert.deepEqual(cuenta.habitaciones, ['C1']);
  assert.equal(cuenta.total, 38000); // 2 adultos × 15000 + niño 8000
  assert.equal(cuenta.pagado, 8500);
  assert.equal(cuenta.pendiente, 29500);

  assert.deepEqual(cuenta.porPersona.map((p) => [p.nombre, p.cuota, p.pagado, p.pendiente]), [
    ['Yolanda Pérez', 15000, 7000, 8000],
    ['Manuel Ortiz', 15000, 1000, 14000],
    ['Sebastián Ortiz (8 años)', 8000, 500, 7500],
  ]);

  // Por mes, en orden cronológico
  assert.deepEqual(cuenta.porMes, [
    { mes: 'Dic', anio: 2025, monto: 500 },
    { mes: 'Ene', anio: 2026, monto: 2000 },
    { mes: 'Mar', anio: 2026, monto: 6000 },
  ]);
  assert.equal(cuenta.pagos.length, 4);
});
