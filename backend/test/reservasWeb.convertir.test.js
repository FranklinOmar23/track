import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import {
  crearReservaPublica, subirComprobantePublico, convertirReserva, cambiarEstadoReserva,
} from '../utils/reservasWeb.js';
import { prepararBase, cerrarBase, crearViajePublicado, solicitud, deshacer, ADMIN, PNG_1X1 } from './helpers.js';

before(prepararBase);
after(cerrarBase);

const CTX = { usuario: 'PRUEBA', auth: ADMIN };
const FAMILIA = [
  { nombre: 'Yolanda Pérez', edad: 38 },
  { nombre: 'Manuel Ortiz', edad: 40 },
  { nombre: 'Sebastián Ortiz', edad: 8 },
];

test('conversión completa: cliente nuevo, habitación nueva, personas, abono con comprobante, y deshacer', async () => {
  const viaje = await crearViajePublicado({ cupo: 10, edadMinimaPago: 5, precioAdulto: 15000, precioNino: 8000 });
  const reserva = await crearReservaPublica(solicitud(viaje.id, FAMILIA, { nota: 'Ya hice la transferencia' }));
  assert.equal(reserva.totalEstimado, 15000 * 2 + 8000);
  await subirComprobantePublico(reserva.codigo, reserva.token, { nombre: 'transferencia.png', mime: 'image/png', datos: PNG_1X1 });

  const resultado = await convertirReserva(reserva.id, {
    cliente: { modo: 'nuevo' },
    habitacion: { modo: 'nueva', numero: 'W1' },
    abono: { monto: 3000, pasarComprobante: true },
  }, CTX);

  // Habitación con el precio de la tarifa (total = precio por adulto × adultos)
  const [[hab]] = await pool.query('SELECT * FROM habitaciones WHERE id = ?', [resultado.habitacionId]);
  assert.equal(hab.viaje_id, viaje.id);
  assert.equal(hab.numero, 'W1');
  assert.equal(hab.tipo, 'Doble');
  assert.equal(Number(hab.total), 30000);
  assert.equal(Number(hab.precio_nino), 8000);

  // Personas: niño según la edad, con la edad en el nombre, origen web, titular enlazado al cliente
  const [personas] = await pool.query('SELECT * FROM personas WHERE habitacion_id = ? ORDER BY posicion', [hab.id]);
  assert.deepEqual(personas.map((p) => p.nombre), ['Yolanda Pérez', 'Manuel Ortiz', 'Sebastián Ortiz (8 años)']);
  assert.deepEqual(personas.map((p) => p.es_nino), [0, 0, 1]);
  assert.ok(personas.every((p) => p.origen === 'web'));
  assert.equal(personas[0].cliente_id, resultado.clienteId);
  assert.equal(personas[1].cliente_id, null);

  const [[cliente]] = await pool.query('SELECT * FROM clientes WHERE id = ?', [resultado.clienteId]);
  assert.equal(cliente.nombre, 'Yolanda Pérez');
  assert.equal(cliente.documento, '001-1458730-6');
  assert.equal(cliente.creado_por, 'PRUEBA');

  // Abono en el titular, con el comprobante de la reserva copiado al pago
  const [[pago]] = await pool.query('SELECT * FROM pagos WHERE id = ?', [resultado.pagoId]);
  assert.equal(Number(pago.monto), 3000);
  assert.equal(pago.persona_id, personas[0].id);
  const [[{ n: comprobantesPago }]] = await pool.query(
    "SELECT COUNT(*) AS n FROM comprobantes WHERE entidad = 'pago' AND entidad_id = ?", [pago.id]);
  assert.equal(Number(comprobantesPago), 1);

  // Reserva confirmada y ligada
  const [[r]] = await pool.query('SELECT * FROM reservas_web WHERE id = ?', [reserva.id]);
  assert.equal(r.estado, 'confirmada');
  assert.equal(r.habitacion_id, hab.id);
  assert.equal(r.cliente_id, resultado.clienteId);
  assert.equal(r.convertida_por, 'PRUEBA');

  // Registrada en Actividad con su "deshacer"
  const [[log]] = await pool.query('SELECT * FROM logs_actividad WHERE id = ?', [resultado.logId]);
  assert.equal(JSON.parse(log.deshacer).op, 'reserva_web.convertir');
  assert.match(log.descripcion, /convirtió la reserva web SDJ-/);

  // No se puede convertir dos veces
  await assert.rejects(convertirReserva(reserva.id, { habitacion: { modo: 'nueva', numero: 'W2' } }, CTX),
    (e) => e.status === 409);

  // Deshacer deja todo como antes
  await deshacer(resultado.logId);
  const [[{ habs }]] = await pool.query('SELECT COUNT(*) AS habs FROM habitaciones WHERE id = ?', [hab.id]);
  const [[{ pers }]] = await pool.query('SELECT COUNT(*) AS pers FROM personas WHERE id IN (?)', [resultado.personaIds]);
  const [[{ clis }]] = await pool.query('SELECT COUNT(*) AS clis FROM clientes WHERE id = ?', [resultado.clienteId]);
  const [[{ comps }]] = await pool.query("SELECT COUNT(*) AS comps FROM comprobantes WHERE entidad = 'pago' AND entidad_id = ?", [pago.id]);
  assert.deepEqual([habs, pers, clis, comps].map(Number), [0, 0, 0, 0]);
  const [[despues]] = await pool.query('SELECT estado, habitacion_id, cliente_id, convertida_por FROM reservas_web WHERE id = ?', [reserva.id]);
  assert.deepEqual({ ...despues }, { estado: 'pendiente', habitacion_id: null, cliente_id: null, convertida_por: null });
  // El comprobante original de la reserva sigue ahí
  const [[{ n: comprobantesReserva }]] = await pool.query(
    "SELECT COUNT(*) AS n FROM comprobantes WHERE entidad = 'reserva_web' AND entidad_id = ?", [reserva.id]);
  assert.equal(Number(comprobantesReserva), 1);
});

test('convertir en una habitación existente con cliente existente; deshacer devuelve el tipo anterior', async () => {
  const viaje = await crearViajePublicado({ cupo: 10 });
  const [h] = await pool.query("INSERT INTO habitaciones (numero, tipo, total, precio_nino, viaje_id) VALUES ('12', 'Single', 20000, 0, ?)", [viaje.id]);
  await pool.query("INSERT INTO personas (habitacion_id, nombre, posicion) VALUES (?, 'Ya Estaba', 1)", [h.insertId]);
  const [c] = await pool.query("INSERT INTO clientes (nombre, documento) VALUES ('Cliente Viejo', '001-0000000-1')");

  const reserva = await crearReservaPublica(solicitud(viaje.id, [{ nombre: 'Recién Llegado', edad: 33 }]));
  const resultado = await convertirReserva(reserva.id, {
    cliente: { modo: 'existente', id: c.insertId },
    habitacion: { modo: 'existente', id: h.insertId },
  }, CTX);

  const [personas] = await pool.query('SELECT nombre, posicion, cliente_id FROM personas WHERE habitacion_id = ? ORDER BY posicion', [h.insertId]);
  assert.deepEqual(personas.map((p) => [p.nombre, p.posicion]), [['Ya Estaba', 1], ['Recién Llegado', 2]]);
  assert.equal(personas[1].cliente_id, c.insertId);
  const [[hab]] = await pool.query('SELECT tipo FROM habitaciones WHERE id = ?', [h.insertId]);
  assert.equal(hab.tipo, 'Doble'); // 2 adultos

  await deshacer(resultado.logId);
  const [quedan] = await pool.query('SELECT nombre FROM personas WHERE habitacion_id = ?', [h.insertId]);
  assert.deepEqual(quedan.map((p) => p.nombre), ['Ya Estaba']);
  const [[habDespues]] = await pool.query('SELECT tipo FROM habitaciones WHERE id = ?', [h.insertId]);
  assert.equal(habDespues.tipo, 'Single');
  const [[cli]] = await pool.query('SELECT id FROM clientes WHERE id = ?', [c.insertId]);
  assert.ok(cli, 'el cliente existente no se borra');
});

test('no deja deshacer la conversión si después se registró otro pago', async () => {
  const viaje = await crearViajePublicado({ cupo: 10 });
  const reserva = await crearReservaPublica(solicitud(viaje.id, 2));
  const resultado = await convertirReserva(reserva.id, { habitacion: { modo: 'nueva', numero: 'W9' } }, CTX);
  await pool.query("INSERT INTO pagos (persona_id, mes, monto, anio) VALUES (?, 'Ene', 500, 2027)", [resultado.personaIds[1]]);
  await assert.rejects(deshacer(resultado.logId), /más pagos/);
});

test('la habitación repetida se rechaza y no deja nada a medias', async () => {
  const viaje = await crearViajePublicado({ cupo: 10 });
  await pool.query("INSERT INTO habitaciones (numero, tipo, total, viaje_id) VALUES ('7', 'Doble', 0, ?)", [viaje.id]);
  const reserva = await crearReservaPublica(solicitud(viaje.id, 2));
  const [[{ antes }]] = await pool.query('SELECT COUNT(*) AS antes FROM clientes');
  await assert.rejects(convertirReserva(reserva.id, {
    cliente: { modo: 'nuevo' }, habitacion: { modo: 'nueva', numero: '7' },
  }, CTX), (e) => e.status === 409);
  const [[{ despues }]] = await pool.query('SELECT COUNT(*) AS despues FROM clientes');
  assert.equal(Number(despues), Number(antes), 'el cliente nuevo se revierte con la transacción');
  const [[r]] = await pool.query('SELECT estado FROM reservas_web WHERE id = ?', [reserva.id]);
  assert.equal(r.estado, 'pendiente');
});

test('rechazar y deshacer el rechazo; el deshacer respeta el cupo', async () => {
  const viaje = await crearViajePublicado({ cupo: 1 });
  const reserva = await crearReservaPublica(solicitud(viaje.id, 1));
  await cambiarEstadoReserva(reserva.id, { estado: 'rechazada', motivo: 'No hay salida desde su ciudad' }, CTX);
  const [[log]] = await pool.query("SELECT id FROM logs_actividad WHERE entidad = 'reserva_web' AND entidad_id = ? AND accion = 'editar' ORDER BY id DESC LIMIT 1", [reserva.id]);

  // Otro cliente tomó el cupo liberado: ya no se puede volver a apartar
  const otra = await crearReservaPublica(solicitud(viaje.id, 1));
  await assert.rejects(deshacer(log.id), /cupos/);

  await cambiarEstadoReserva(otra.id, { estado: 'cancelada' }, CTX);
  await deshacer(log.id);
  const [[r]] = await pool.query('SELECT estado, motivo_rechazo FROM reservas_web WHERE id = ?', [reserva.id]);
  assert.deepEqual({ ...r }, { estado: 'pendiente', motivo_rechazo: null });
});
