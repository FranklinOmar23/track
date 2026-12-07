// Operaciones de "deshacer" del registro de actividad.
// Cada acción guardada con `deshacer = { op, ... }` tiene aquí su reversión.
// Regla: solo se deshace si el dato sigue como lo dejó la acción (si alguien lo cambió
// después, hay que deshacer primero lo más reciente). Nunca sobre viajes cerrados,
// salvo deshacer el propio cierre.

import { ajustarTipoPorAdultos, reordenarPosiciones } from './habitacion.js';
import { fotoHabitacion, firmaHabitacion } from './auditoria.js';
import { disponibilidad } from './reservasWeb.js';
import { fotoViajeWeb, restaurarViajeWeb } from './viajeWeb.js';
import { fotoPagina, guardarPagina } from './paginaWeb.js';
import { TABLAS as TABLAS_SITIO, leerFila, mismaFila, restaurarFila } from './sitio.js';

export class ErrorDeshacer extends Error {}

const CAMBIO_POSTERIOR = 'Este dato cambió después de esta acción. Deshaz primero las acciones más recientes.';

const fecha = (v) => (v ? new Date(v) : null);
const igual = (a, b) => {
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  if (!Number.isNaN(Number(a)) && !Number.isNaN(Number(b)) && a !== '' && b !== '') return Number(a) === Number(b);
  return String(a) === String(b);
};
const mismosCampos = (actual, esperado) => Object.keys(esperado).every((k) => igual(actual[k], esperado[k]));

const viajeAbierto = async (conn, sql, params) => {
  const [rows] = await conn.query(sql, params);
  if (rows[0]?.estado === 'cerrado') {
    throw new ErrorDeshacer('El viaje está cerrado. Reábrelo para deshacer acciones.');
  }
};
const viajeAbiertoPorHabitacion = (conn, habitacionId) => viajeAbierto(conn,
  'SELECT v.estado FROM habitaciones h JOIN viajes v ON v.id = h.viaje_id WHERE h.id = ?', [habitacionId]);
const viajeAbiertoPorViaje = (conn, viajeId) => viajeAbierto(conn,
  'SELECT estado FROM viajes WHERE id = ?', [viajeId]);

const insertarPersona = (conn, p) => conn.query(
  `INSERT INTO personas (id, habitacion_id, nombre, posicion, es_nino, es_gratis, es_stack, cliente_id)
   VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT c.id FROM clientes c WHERE c.id = ?))`,
  [p.id, p.habitacion_id, p.nombre, p.posicion, p.es_nino, p.es_gratis, p.es_stack || 0, p.cliente_id || null]);
const insertarPago = (conn, p) => conn.query(
  'INSERT INTO pagos (id, persona_id, mes, anio, monto, fecha_recibido, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  [p.id, p.persona_id, p.mes, p.anio, p.monto,
    p.fecha_recibido ? String(p.fecha_recibido).slice(0, 10) : null,
    fecha(p.created_at)]);

const insertarCliente = (conn, c) => conn.query(
  `INSERT INTO clientes (id, nombre, telefono, whatsapp, correo, documento, fecha_nacimiento, ciudad, direccion,
     notas, es_fijo, creado_por, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  [c.id, c.nombre, c.telefono, c.whatsapp, c.correo, c.documento,
    c.fecha_nacimiento ? String(c.fecha_nacimiento).slice(0, 10) : null, c.ciudad, c.direccion,
    c.notas, c.es_fijo || 0, c.creado_por, fecha(c.created_at), fecha(c.updated_at)]);

const existe = async (conn, tabla, id) => {
  const [rows] = await conn.query(`SELECT id FROM ${tabla} WHERE id = ?`, [id]);
  return rows.length > 0;
};

const pagoActual = async (conn, pagoId) => {
  const [rows] = await conn.query(
    `SELECT p.id, p.persona_id, p.mes, p.anio, p.monto, p.fecha_recibido, pe.habitacion_id
     FROM pagos p JOIN personas pe ON pe.id = p.persona_id WHERE p.id = ?`, [pagoId]);
  return rows[0] || null;
};

const personaActual = async (conn, personaId) => {
  const [rows] = await conn.query(
    'SELECT id, habitacion_id, nombre, posicion, COALESCE(es_gratis, 0) AS es_gratis, COALESCE(es_stack, 0) AS es_stack FROM personas WHERE id = ?',
    [personaId]);
  return rows[0] || null;
};

export const OPERACIONES = {
  // ── Pagos ──
  'pago.crear': async (conn, d) => {
    const actual = await pagoActual(conn, d.pagoId);
    if (!actual) throw new ErrorDeshacer('El pago ya no existe.');
    if (!mismosCampos(actual, d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorHabitacion(conn, actual.habitacion_id);
    await conn.query('DELETE FROM pagos WHERE id = ?', [d.pagoId]);
  },

  'pago.editar': async (conn, d) => {
    const actual = await pagoActual(conn, d.pagoId);
    if (!actual) throw new ErrorDeshacer('El pago ya no existe.');
    if (!mismosCampos(actual, d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorHabitacion(conn, actual.habitacion_id);
    if (d.antes.fecha_recibido !== undefined) {
      await conn.query('UPDATE pagos SET mes = ?, anio = ?, monto = ?, fecha_recibido = ? WHERE id = ?',
        [d.antes.mes, d.antes.anio, d.antes.monto, d.antes.fecha_recibido, d.pagoId]);
    } else {
      await conn.query('UPDATE pagos SET mes = ?, anio = ?, monto = ? WHERE id = ?',
        [d.antes.mes, d.antes.anio, d.antes.monto, d.pagoId]);
    }
  },

  // Autocompletar pagos del viaje: borra los pagos creados, si ninguno cambió después
  'pagos.autocompletar': async (conn, d) => {
    await viajeAbiertoPorViaje(conn, d.viajeId);
    const [rows] = await conn.query('SELECT id, mes, anio FROM pagos WHERE id IN (?)', [d.pagoIds]);
    if (rows.length !== d.pagoIds.length) throw new ErrorDeshacer('Alguno de esos pagos ya fue eliminado.');
    if (rows.some((r) => r.mes !== d.mes || Number(r.anio) !== d.anio)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await conn.query('DELETE FROM pagos WHERE id IN (?)', [d.pagoIds]);
  },

  'pago.eliminar': async (conn, d) => {
    const persona = await personaActual(conn, d.pago.persona_id);
    if (!persona) throw new ErrorDeshacer('La persona de este pago ya no existe.');
    if (await existe(conn, 'pagos', d.pago.id)) throw new ErrorDeshacer('El pago ya fue restaurado.');
    await viajeAbiertoPorHabitacion(conn, persona.habitacion_id);
    await insertarPago(conn, d.pago);
  },

  // ── Personas ──
  'persona.renombrar': async (conn, d) => {
    const actual = await personaActual(conn, d.personaId);
    if (!actual) throw new ErrorDeshacer('La persona ya no existe.');
    if (!igual(actual.nombre, d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorHabitacion(conn, actual.habitacion_id);
    await conn.query('UPDATE personas SET nombre = ? WHERE id = ?', [d.antes, d.personaId]);
  },

  'persona.gratis': async (conn, d) => {
    const actual = await personaActual(conn, d.personaId);
    if (!actual) throw new ErrorDeshacer('La persona ya no existe.');
    if (!igual(actual.es_gratis, d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorHabitacion(conn, actual.habitacion_id);
    await conn.query('UPDATE personas SET es_gratis = ? WHERE id = ?', [d.antes, d.personaId]);
  },

  'persona.stack': async (conn, d) => {
    const actual = await personaActual(conn, d.personaId);
    if (!actual) throw new ErrorDeshacer('La persona ya no existe.');
    if (!igual(actual.es_stack, d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorHabitacion(conn, actual.habitacion_id);
    await conn.query('UPDATE personas SET es_stack = ? WHERE id = ?', [d.antes, d.personaId]);
  },

  'persona.crear': async (conn, d) => {
    const actual = await personaActual(conn, d.personaId);
    if (!actual) throw new ErrorDeshacer('La persona ya no existe.');
    const [pagos] = await conn.query('SELECT COUNT(*) AS n FROM pagos WHERE persona_id = ?', [d.personaId]);
    if (Number(pagos[0].n) > 0) throw new ErrorDeshacer('La persona ya tiene pagos registrados; elimínalos primero.');
    await viajeAbiertoPorHabitacion(conn, actual.habitacion_id);
    await conn.query('DELETE FROM personas WHERE id = ?', [d.personaId]);
    await ajustarTipoPorAdultos(conn, actual.habitacion_id);
  },

  'persona.eliminar': async (conn, d) => {
    const { persona, pagos } = d.foto;
    if (!(await existe(conn, 'habitaciones', persona.habitacion_id))) {
      throw new ErrorDeshacer('La habitación de esta persona ya no existe.');
    }
    if (await existe(conn, 'personas', persona.id)) throw new ErrorDeshacer('La persona ya fue restaurada.');
    await viajeAbiertoPorHabitacion(conn, persona.habitacion_id);
    await insertarPersona(conn, persona);
    for (const pago of pagos) await insertarPago(conn, pago);
    if (d.tipoHabitacionAntes) {
      await conn.query('UPDATE habitaciones SET tipo = ? WHERE id = ?', [d.tipoHabitacionAntes, persona.habitacion_id]);
    }
  },

  // ── Transferencias al hotel ──
  'transferencia.crear': async (conn, d) => {
    const [rows] = await conn.query('SELECT fecha, monto FROM transferencias WHERE id = ?', [d.transferenciaId]);
    if (!rows[0]) throw new ErrorDeshacer('La transferencia ya no existe.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await conn.query('DELETE FROM transferencias WHERE id = ?', [d.transferenciaId]);
  },

  'transferencia.editar': async (conn, d) => {
    const [rows] = await conn.query(
      'SELECT fecha, monto, corte, referencia, nota FROM transferencias WHERE id = ?', [d.transferenciaId]);
    if (!rows[0]) throw new ErrorDeshacer('La transferencia ya no existe.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await conn.query('UPDATE transferencias SET fecha = ?, monto = ?, corte = ?, referencia = ?, nota = ? WHERE id = ?',
      [d.antes.fecha, d.antes.monto, d.antes.corte, d.antes.referencia, d.antes.nota, d.transferenciaId]);
  },

  'transferencia.eliminar': async (conn, d) => {
    const t = d.transferencia;
    if (await existe(conn, 'transferencias', t.id)) throw new ErrorDeshacer('La transferencia ya fue restaurada.');
    if (!(await existe(conn, 'viajes', t.viaje_id))) throw new ErrorDeshacer('El viaje ya no existe.');
    await conn.query(
      'INSERT INTO transferencias (id, viaje_id, fecha, monto, corte, referencia, nota, creado_por, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [t.id, t.viaje_id, t.fecha, t.monto, t.corte, t.referencia, t.nota, t.creado_por, fecha(t.created_at)]);
  },

  // ── Penalidades del hotel ──
  'penalidad.crear': async (conn, d) => {
    const [rows] = await conn.query('SELECT fecha, monto, cobrado FROM penalidades WHERE id = ?', [d.penalidadId]);
    if (!rows[0]) throw new ErrorDeshacer('La penalidad ya no existe.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await conn.query('DELETE FROM penalidades WHERE id = ?', [d.penalidadId]);
  },

  'penalidad.editar': async (conn, d) => {
    const [rows] = await conn.query(
      'SELECT persona_id, persona_nombre, habitacion, motivo, fecha, monto, cobrado, pagada_hotel, nota FROM penalidades WHERE id = ?', [d.penalidadId]);
    if (!rows[0]) throw new ErrorDeshacer('La penalidad ya no existe.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    const a = d.antes;
    await conn.query(
      `UPDATE penalidades SET persona_id = ?, persona_nombre = ?, habitacion = ?, motivo = ?, fecha = ?, monto = ?, cobrado = ?,
         pagada_hotel = ?, nota = ? WHERE id = ?`,
      [a.persona_id ?? null, a.persona_nombre, a.habitacion, a.motivo || 'salida', a.fecha, a.monto, a.cobrado, a.pagada_hotel, a.nota, d.penalidadId]);
  },

  'penalidad.eliminar': async (conn, d) => {
    const p = d.penalidad;
    if (await existe(conn, 'penalidades', p.id)) throw new ErrorDeshacer('La penalidad ya fue restaurada.');
    if (!(await existe(conn, 'viajes', p.viaje_id))) throw new ErrorDeshacer('El viaje ya no existe.');
    await conn.query(
      `INSERT INTO penalidades (id, viaje_id, persona_id, persona_nombre, habitacion, motivo, fecha, monto, cobrado, pagada_hotel, nota, creado_por, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [p.id, p.viaje_id, p.persona_id ?? null, p.persona_nombre, p.habitacion, p.motivo || 'salida', p.fecha, p.monto, p.cobrado, p.pagada_hotel, p.nota, p.creado_por, fecha(p.created_at)]);
  },

  // ── Clientes ──
  'cliente.crear': async (conn, d) => {
    if (!(await existe(conn, 'clientes', d.clienteId))) throw new ErrorDeshacer('El cliente ya no existe.');
    const [rows] = await conn.query('SELECT id FROM personas WHERE cliente_id = ?', [d.clienteId]);
    const propias = new Set((d.personas || []).map((p) => p.id));
    if (rows.some((r) => !propias.has(r.id))) {
      throw new ErrorDeshacer('Después se enlazaron más viajes a este cliente. Deshaz primero esos cambios.');
    }
    await conn.query('DELETE FROM clientes WHERE id = ?', [d.clienteId]);
    for (const p of d.personas || []) {
      if (p.antes) await conn.query('UPDATE personas SET cliente_id = (SELECT c.id FROM clientes c WHERE c.id = ?) WHERE id = ? AND cliente_id IS NULL', [p.antes, p.id]);
    }
  },

  'cliente.importar': async (conn, d) => {
    const ids = (d.creados || []).map((c) => c.clienteId);
    if (ids.length) {
      const propias = new Set(d.creados.flatMap((c) => c.personaIds));
      const [enlazadas] = await conn.query('SELECT id FROM personas WHERE cliente_id IN (?)', [ids]);
      if (enlazadas.some((r) => !propias.has(r.id))) {
        throw new ErrorDeshacer('Después se enlazaron más viajes a estos clientes. Deshaz primero esos cambios.');
      }
      const [editados] = await conn.query('SELECT id FROM clientes WHERE id IN (?) AND updated_at IS NOT NULL', [ids]);
      if (editados.length) throw new ErrorDeshacer('Algunos de estos clientes ya se editaron (teléfono, notas…). No se pueden borrar todos de una vez.');
      await conn.query('DELETE FROM clientes WHERE id IN (?)', [ids]);
    }
    for (const e of d.enlazados || []) {
      await conn.query('UPDATE personas SET cliente_id = NULL WHERE id IN (?) AND cliente_id = ?', [e.personaIds, e.clienteId]);
    }
  },

  'cliente.editar': async (conn, d) => {
    const [rows] = await conn.query('SELECT * FROM clientes WHERE id = ?', [d.clienteId]);
    if (!rows[0]) throw new ErrorDeshacer('El cliente ya no existe.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    const columnas = Object.keys(d.antes);
    await conn.query(`UPDATE clientes SET ${columnas.map((c) => `${c} = ?`).join(', ')}, updated_at = NOW() WHERE id = ?`,
      [...columnas.map((c) => d.antes[c]), d.clienteId]);
  },

  'cliente.eliminar': async (conn, d) => {
    const c = d.cliente;
    if (await existe(conn, 'clientes', c.id)) throw new ErrorDeshacer('El cliente ya fue restaurado.');
    await insertarCliente(conn, c);
    if (d.personaIds?.length) {
      await conn.query('UPDATE personas SET cliente_id = ? WHERE id IN (?) AND cliente_id IS NULL', [c.id, d.personaIds]);
    }
  },

  'cliente.unir': async (conn, d) => {
    const [rows] = await conn.query('SELECT * FROM clientes WHERE id = ?', [d.clienteId]);
    if (!rows[0]) throw new ErrorDeshacer('El cliente ya no existe.');
    if (await existe(conn, 'clientes', d.otro.id)) throw new ErrorDeshacer('El cliente unido ya fue restaurado.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await insertarCliente(conn, d.otro);
    const columnas = Object.keys(d.antes);
    if (columnas.length) {
      await conn.query(`UPDATE clientes SET ${columnas.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
        [...columnas.map((c) => d.antes[c]), d.clienteId]);
    }
    if (d.personaIds?.length) {
      await conn.query('UPDATE personas SET cliente_id = ? WHERE id IN (?) AND cliente_id = ?', [d.otro.id, d.personaIds, d.clienteId]);
    }
  },

  'cliente.vincular': async (conn, d) => {
    for (const p of d.personas) {
      await conn.query(
        'UPDATE personas SET cliente_id = (SELECT c.id FROM clientes c WHERE c.id = ?) WHERE id = ? AND cliente_id = ?',
        [p.antes || 0, p.id, d.clienteId]);
    }
  },

  'cliente.desvincular': async (conn, d) => {
    if (!(await existe(conn, 'clientes', d.clienteId))) throw new ErrorDeshacer('El cliente ya no existe.');
    const actual = await personaActual(conn, d.personaId);
    if (!actual) throw new ErrorDeshacer('La persona ya no existe.');
    await conn.query('UPDATE personas SET cliente_id = ? WHERE id = ? AND cliente_id IS NULL', [d.clienteId, d.personaId]);
  },

  'persona.titular': async (conn, d) => {
    if (!(await existe(conn, 'habitaciones', d.habitacionId))) throw new ErrorDeshacer('La habitación ya no existe.');
    const [rows] = await conn.query('SELECT id, posicion FROM personas WHERE habitacion_id = ?', [d.habitacionId]);
    const actual = new Map(rows.map((r) => [r.id, r.posicion]));
    // Solo si nadie cambió el orden (ni movió personas) después
    const intacto = rows.length === d.despues.length && d.despues.every((p) => igual(actual.get(p.id), p.posicion));
    if (!intacto) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorHabitacion(conn, d.habitacionId);
    await reordenarPosiciones(conn, d.habitacionId, d.antes);
  },

  'persona.mover': async (conn, d) => {
    const actual = await personaActual(conn, d.personaId);
    if (!actual) throw new ErrorDeshacer('La persona ya no existe.');
    if (!igual(actual.habitacion_id, d.destinoId)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    if (!(await existe(conn, 'habitaciones', d.origenId))) throw new ErrorDeshacer('La habitación de origen ya no existe.');
    await viajeAbiertoPorHabitacion(conn, d.origenId);
    await viajeAbiertoPorHabitacion(conn, d.destinoId);
    await conn.query('UPDATE personas SET habitacion_id = ?, posicion = ? WHERE id = ?',
      [d.origenId, d.posicionAntes, d.personaId]);
    await conn.query('UPDATE habitaciones SET tipo = ? WHERE id = ?', [d.tipoOrigenAntes, d.origenId]);
    await conn.query('UPDATE habitaciones SET tipo = ? WHERE id = ?', [d.tipoDestinoAntes, d.destinoId]);
  },

  // ── Habitaciones ──
  'habitacion.crear': async (conn, d) => {
    if (!(await existe(conn, 'habitaciones', d.habitacionId))) throw new ErrorDeshacer('La habitación ya no existe.');
    const [pagos] = await conn.query(
      'SELECT COUNT(*) AS n FROM pagos pg JOIN personas p ON p.id = pg.persona_id WHERE p.habitacion_id = ?',
      [d.habitacionId]);
    if (Number(pagos[0].n) > 0) throw new ErrorDeshacer('La habitación ya tiene pagos registrados; elimínalos primero.');
    await viajeAbiertoPorHabitacion(conn, d.habitacionId);
    await conn.query('DELETE FROM habitaciones WHERE id = ?', [d.habitacionId]);
  },

  'habitacion.editar': async (conn, d) => {
    const [rows] = await conn.query(
      `SELECT numero, tipo, total, precio_nino, etiqueta, es_stack, nota, en_revision, revision_nota
       FROM habitaciones WHERE id = ?`, [d.habitacionId]);
    if (!rows[0]) throw new ErrorDeshacer('La habitación ya no existe.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorHabitacion(conn, d.habitacionId);
    const campos = Object.keys(d.antes);
    await conn.query(
      `UPDATE habitaciones SET ${campos.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
      [...campos.map((c) => (c.endsWith('_at') ? fecha(d.antes[c]) : d.antes[c])), d.habitacionId]);
  },

  'habitacion.restaurar': async (conn, d) => {
    const actual = await fotoHabitacion(conn, d.habitacionId);
    if (!actual) throw new ErrorDeshacer('La habitación ya no existe.');
    if (firmaHabitacion(actual) !== d.firmaDespues) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorHabitacion(conn, d.habitacionId);

    const { habitacion, personas, pagos } = d.antes;
    const idsAntes = new Set(personas.map((p) => p.id));
    const idsActuales = new Set(actual.personas.map((p) => p.id));

    // Quitar las agregadas en la edición (no tienen pagos: la firma lo garantiza)
    const agregadas = actual.personas.filter((p) => !idsAntes.has(p.id)).map((p) => p.id);
    if (agregadas.length) await conn.query('DELETE FROM personas WHERE id IN (?)', [agregadas]);
    // Volver a crear las quitadas, con sus pagos
    for (const p of personas.filter((x) => !idsActuales.has(x.id))) {
      await insertarPersona(conn, p);
      for (const pago of pagos.filter((g) => g.persona_id === p.id)) await insertarPago(conn, pago);
    }
    // Restaurar nombre y marcas de las que siguen
    for (const p of personas.filter((x) => idsActuales.has(x.id))) {
      await conn.query('UPDATE personas SET nombre = ?, es_nino = ?, es_gratis = ?, es_stack = ? WHERE id = ?',
        [p.nombre, p.es_nino, p.es_gratis, p.es_stack || 0, p.id]);
    }
    await conn.query(
      'UPDATE habitaciones SET numero = ?, tipo = ?, total = ?, precio_nino = ?, etiqueta = ?, es_stack = ? WHERE id = ?',
      [habitacion.numero, habitacion.tipo, habitacion.total, habitacion.precio_nino, habitacion.etiqueta, habitacion.es_stack, d.habitacionId]);
  },

  'habitacion.eliminar': async (conn, d) => {
    const { habitacion, personas, pagos } = d.foto;
    if (await existe(conn, 'habitaciones', habitacion.id)) throw new ErrorDeshacer('La habitación ya fue restaurada.');
    if (habitacion.viaje_id) {
      if (!(await existe(conn, 'viajes', habitacion.viaje_id))) throw new ErrorDeshacer('El viaje de esta habitación ya no existe.');
      await viajeAbiertoPorViaje(conn, habitacion.viaje_id);
    }
    await conn.query(
      `INSERT INTO habitaciones (id, numero, tipo, total, precio_nino, es_stack, nota, etiqueta, viaje_id,
         en_revision, revision_nota, revision_por, revision_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [habitacion.id, habitacion.numero, habitacion.tipo, habitacion.total, habitacion.precio_nino,
        habitacion.es_stack, habitacion.nota, habitacion.etiqueta, habitacion.viaje_id,
        habitacion.en_revision || 0, habitacion.revision_nota || null, habitacion.revision_por || null,
        fecha(habitacion.revision_at)]);
    for (const p of personas) await insertarPersona(conn, p);
    for (const p of pagos) await insertarPago(conn, p);
  },

  // ── Viajes ──
  'viaje.editar': async (conn, d) => {
    const [rows] = await conn.query(
      `SELECT nombre, fecha_inicio, fecha_fin, nota, tipo, divisa, edad_minima_pago, ganancia_tipo, ganancia_valor
       FROM viajes WHERE id = ?`, [d.viajeId]);
    if (!rows[0]) throw new ErrorDeshacer('El viaje ya no existe.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorViaje(conn, d.viajeId);
    const campos = Object.keys(d.antes);
    await conn.query(
      `UPDATE viajes SET ${campos.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
      [...campos.map((c) => d.antes[c]), d.viajeId]);
  },

  // ── Reservas web ──
  // Marcar contactada / rechazar / cancelar. Si vuelve a pendiente o contactada con el plazo vigente,
  // recupera su cupo: solo se permite si todavía hay lugar.
  'reserva_web.estado': async (conn, d) => {
    // Mismo orden de bloqueo que las reservas nuevas (viaje → reserva) para no cruzarse con ellas
    const [base] = await conn.query('SELECT viaje_id FROM reservas_web WHERE id = ?', [d.reservaId]);
    if (!base[0]) throw new ErrorDeshacer('La reserva ya no existe.');
    const [vs] = base[0].viaje_id
      ? await conn.query('SELECT id, web_cupo FROM viajes WHERE id = ? FOR UPDATE', [base[0].viaje_id])
      : [[]];
    const [rows] = await conn.query(
      'SELECT viaje_id, estado, adultos, ninos, origen, (hold_hasta > NOW()) AS vigente FROM reservas_web WHERE id = ? FOR UPDATE',
      [d.reservaId]);
    const r = rows[0];
    if (!r) throw new ErrorDeshacer('La reserva ya no existe.');
    if (!igual(r.estado, d.despues.estado)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    if (['pendiente', 'contactado'].includes(d.antes.estado) && Number(r.vigente) && r.origen === 'web' && vs[0]) {
      const disp = await disponibilidad(conn, vs[0]);
      if (disp.libres < Number(r.adultos) + Number(r.ninos)) {
        throw new ErrorDeshacer('Ya no quedan cupos web para volver a apartar esta reserva.');
      }
    }
    await conn.query(
      'UPDATE reservas_web SET estado = ?, motivo_rechazo = ?, estado_por = ?, estado_at = ?, updated_at = NOW() WHERE id = ?',
      [d.antes.estado, d.antes.motivo_rechazo ?? null, d.antes.estado_por ?? null, fecha(d.antes.estado_at), d.reservaId]);
  },

  // Convertir en habitación: quita lo creado (habitación o personas agregadas, abono, cliente nuevo) y
  // devuelve la reserva a su estado anterior. Solo si nada de eso cambió después.
  'reserva_web.convertir': async (conn, d) => {
    const [rows] = await conn.query('SELECT estado, habitacion_id FROM reservas_web WHERE id = ? FOR UPDATE', [d.reservaId]);
    const r = rows[0];
    if (!r) throw new ErrorDeshacer('La reserva ya no existe.');
    if (r.estado !== 'confirmada' || !igual(r.habitacion_id, d.habitacionId)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    if (!(await existe(conn, 'habitaciones', d.habitacionId))) throw new ErrorDeshacer('La habitación ya no existe.');
    await viajeAbiertoPorHabitacion(conn, d.habitacionId);

    const ids = d.personaIds;
    const [personas] = await conn.query('SELECT id, habitacion_id FROM personas WHERE id IN (?)', [ids]);
    if (personas.some((p) => p.habitacion_id !== d.habitacionId)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    const [pagos] = await conn.query('SELECT id, monto FROM pagos WHERE persona_id IN (?)', [ids]);
    if (pagos.some((p) => p.id !== d.pago?.id)) {
      throw new ErrorDeshacer('Después se registraron más pagos de estas personas; elimínalos primero.');
    }
    const abono = d.pago && pagos.find((p) => p.id === d.pago.id);
    if (abono && !igual(abono.monto, d.pago.monto)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    if (d.habitacionCreada) {
      const [otras] = await conn.query('SELECT id FROM personas WHERE habitacion_id = ? AND id NOT IN (?)', [d.habitacionId, ids]);
      if (otras.length) throw new ErrorDeshacer('Después se agregaron más personas a esta habitación. Deshaz primero esos cambios.');
    }
    if (d.clienteCreadoId) {
      const [enlazadas] = await conn.query('SELECT id FROM personas WHERE cliente_id = ? AND id NOT IN (?)', [d.clienteCreadoId, ids]);
      if (enlazadas.length) throw new ErrorDeshacer('Después se enlazaron más viajes a este cliente. Deshaz primero esos cambios.');
    }

    if (d.pago) await conn.query("DELETE FROM comprobantes WHERE entidad = 'pago' AND entidad_id = ?", [d.pago.id]);
    if (d.habitacionCreada) {
      // Las personas y sus pagos se borran en cascada
      await conn.query('DELETE FROM habitaciones WHERE id = ?', [d.habitacionId]);
    } else {
      await conn.query('DELETE FROM personas WHERE id IN (?)', [ids]);
      if (d.tipoHabitacionAntes) await conn.query('UPDATE habitaciones SET tipo = ? WHERE id = ?', [d.tipoHabitacionAntes, d.habitacionId]);
    }
    if (d.clienteCreadoId) await conn.query('DELETE FROM clientes WHERE id = ?', [d.clienteCreadoId]);
    await conn.query(
      `UPDATE reservas_web SET estado = ?, estado_por = ?, estado_at = ?, cliente_id = (SELECT c.id FROM clientes c WHERE c.id = ?),
         habitacion_id = NULL, convertida_por = NULL, convertida_at = NULL, updated_at = NOW() WHERE id = ?`,
      [d.antes.estado, d.antes.estado_por ?? null, fecha(d.antes.estado_at), d.antes.cliente_id || 0, d.reservaId]);
  },

  // Moderación de una reseña (aprobar / rechazar / destacar)
  'resena.moderar': async (conn, d) => {
    const [rows] = await conn.query('SELECT estado, destacada FROM resenas WHERE id = ? FOR UPDATE', [d.resenaId]);
    if (!rows[0]) throw new ErrorDeshacer('La reseña ya no existe.');
    if (!mismosCampos(rows[0], d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await conn.query('UPDATE resenas SET estado = ?, destacada = ?, moderada_por = ?, moderada_at = ? WHERE id = ?',
      [d.antes.estado, d.antes.destacada, d.antes.moderada_por ?? null, fecha(d.antes.moderada_at), d.resenaId]);
  },

  // Ficha del viaje en la página web (pestaña "Página web": contenido, fotos, tarifas, cupos, SEO…)
  'viaje.pagina': async (conn, d) => {
    const actual = await fotoPagina(conn, d.viajeId);
    if (!actual) throw new ErrorDeshacer('El viaje ya no existe.');
    if (JSON.stringify(actual) !== JSON.stringify(d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await viajeAbiertoPorViaje(conn, d.viajeId);
    await guardarPagina(conn, d.viajeId, d.antes);
  },

  // Publicación web del viaje (cupo, fecha límite y tarifas) — registros hechos con el modal anterior
  'viaje.web': async (conn, d) => {
    const actual = await fotoViajeWeb(conn, d.viajeId);
    if (!actual) throw new ErrorDeshacer('El viaje ya no existe.');
    if (JSON.stringify(actual) !== JSON.stringify(d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await restaurarViajeWeb(conn, d.viajeId, d.antes);
  },

  // Deshacer un cierre/reapertura: permitido aunque el viaje esté cerrado
  'viaje.estado': async (conn, d) => {
    const [rows] = await conn.query('SELECT COALESCE(estado, \'activo\') AS estado FROM viajes WHERE id = ?', [d.viajeId]);
    if (!rows[0]) throw new ErrorDeshacer('El viaje ya no existe.');
    if (!igual(rows[0].estado, d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await conn.query('UPDATE viajes SET estado = ?, cerrado_at = ? WHERE id = ?',
      [d.antes, fecha(d.cerradoAtAntes), d.viajeId]);
  },
  // Contenido y solicitudes de la página web (datos generales, Nosotros, galería, rutas, preguntas, páginas,
  // cotizaciones de vuelo y mensajes de contacto). Guarda la fila antes y después del cambio.
  'sitio.fila': async (conn, d) => {
    if (!TABLAS_SITIO[d.tabla]) throw new ErrorDeshacer('Esta acción no se puede deshacer.');
    const actual = await leerFila(conn, d.tabla, d.id, { bloquear: true });
    if (!mismaFila(actual, d.despues)) throw new ErrorDeshacer(CAMBIO_POSTERIOR);
    await restaurarFila(conn, d.tabla, d.id, d.antes);
  },
};
