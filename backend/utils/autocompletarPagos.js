// Autocompletar pagos de un viaje (solo admin): registra a cada persona lo que le falta por pagar.
// Usa las mismas cuotas que el panel (utils/totales.js). El pendiente se calcula por habitación:
// si alguien de la habitación pagó de más, eso cubre a los demás y no se cobra dos veces.
import { cargarHabitacionesPorViaje, cuotasHabitacion, redondear } from './totales.js';
import { MESES, hoyISO } from './pago.js';
import { registrarLogEn } from './log.js';
import { fmtMonto } from './auditoria.js';

export class ErrorAutocompletar extends Error {
  constructor(status, mensaje) { super(mensaje); this.status = status; }
}

/** Pagos que hacen falta para dejar cada habitación saldada: [{ personaId, nombre, monto }]. */
export const pagosFaltantes = (habitaciones, edadMinimaPago) => {
  const faltan = [];
  for (const h of habitaciones) {
    const cuotas = cuotasHabitacion(h, edadMinimaPago);
    const porCobrar = cuotas.reduce((s, p) => s + p.cuota, 0);
    const pagado = h.personas.reduce((s, p) => s + (Number(p.pagado) || 0), 0);
    let restante = redondear(porCobrar - pagado);
    for (const p of cuotas) {
      if (restante <= 0) break;
      const falta = redondear(Math.min(p.cuota - (Number(p.pagado) || 0), restante));
      if (!p.paga || falta <= 0) continue;
      faltan.push({ personaId: p.id, nombre: p.nombre, habitacion: h.etiqueta, monto: falta });
      restante = redondear(restante - falta);
    }
  }
  return faltan;
};

/** Inserta los pagos faltantes en una transacción y deja un registro que se puede deshacer. */
export const autocompletarPagos = async (pool, viajeId, usuario) => {
  const [viajes] = await pool.query(
    "SELECT nombre, divisa, COALESCE(estado, 'activo') AS estado, COALESCE(edad_minima_pago, 0) AS edad FROM viajes WHERE id = ?",
    [viajeId]);
  const viaje = viajes[0];
  if (!viaje) throw new ErrorAutocompletar(404, 'Viaje no encontrado.');
  if (viaje.estado === 'cerrado') throw new ErrorAutocompletar(409, 'El viaje está cerrado. Reábrelo para registrar pagos.');

  const habitaciones = (await cargarHabitacionesPorViaje(pool, viajeId)).get(viajeId) || [];
  const faltan = pagosFaltantes(habitaciones, viaje.edad);
  if (!faltan.length) return { pagos: 0, total: 0 };

  const hoy = hoyISO();
  const mes = MESES[Number(hoy.slice(5, 7)) - 1];
  const anio = Number(hoy.slice(0, 4));
  const total = redondear(faltan.reduce((s, f) => s + f.monto, 0));

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const pagoIds = [];
    for (const f of faltan) {
      const [r] = await conn.query(
        'INSERT INTO pagos (persona_id, mes, monto, anio, fecha_recibido) VALUES (?, ?, ?, ?, ?)',
        [f.personaId, mes, f.monto, anio, hoy]);
      pagoIds.push(r.insertId);
    }
    await registrarLogEn(conn, usuario, 'pago', 'viaje', viajeId,
      `${usuario} autocompletó los pagos del viaje ${viaje.nombre}: ${faltan.length} pago(s) por ${fmtMonto(total, viaje.divisa)} (${mes} ${anio})`,
      { op: 'pagos.autocompletar', viajeId, pagoIds, mes, anio });
    await conn.commit();
    return { pagos: faltan.length, total };
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
};
