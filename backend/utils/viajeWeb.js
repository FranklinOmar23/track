// Publicación de un viaje en sadojtours.com: si se ve en la web, cuántos cupos se venden por la web,
// hasta qué día se aceptan reservas y la tarifa de cada tipo de habitación.
// (Lo mínimo de la Fase 1 que las reservas web necesitan; el editor de contenido de la ficha va aparte.)
import { normalizarFecha } from './pago.js';

export const TIPOS_TARIFA = ['Single', 'Doble', 'Triple'];
const MAX_ADULTOS_DEFECTO = { Single: 1, Doble: 2, Triple: 3 };

const numero = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));

/** Estado actual de la publicación (comparable con JSON.stringify para el "deshacer"). */
export const fotoViajeWeb = async (conn, viajeId) => {
  const [vs] = await conn.query('SELECT web_publicado, web_cupo, web_reservas_hasta FROM viajes WHERE id = ?', [viajeId]);
  if (!vs[0]) return null;
  const [ts] = await conn.query(
    `SELECT tipo_habitacion, precio_adulto, precio_nino, max_adultos, max_ninos, activa
     FROM viaje_tarifas WHERE viaje_id = ? ORDER BY tipo_habitacion`, [viajeId]);
  return {
    publicado: !!vs[0].web_publicado,
    cupo: vs[0].web_cupo === null ? null : Number(vs[0].web_cupo),
    reservasHasta: vs[0].web_reservas_hasta || null,
    tarifas: ts.map((t) => ({
      tipoHabitacion: t.tipo_habitacion,
      precioAdulto: Number(t.precio_adulto),
      precioNino: Number(t.precio_nino),
      maxAdultos: Number(t.max_adultos),
      maxNinos: Number(t.max_ninos),
      activa: !!t.activa,
    })),
  };
};

/** Valida el cuerpo de PUT /api/viajes/:id/web. Devuelve { error } o { datos } con la misma forma que fotoViajeWeb. */
export const normalizarViajeWeb = (body = {}) => {
  const publicado = !!body.publicado;
  let cupo = null;
  if (body.cupo !== null && body.cupo !== undefined && body.cupo !== '') {
    cupo = Number(body.cupo);
    if (!Number.isInteger(cupo) || cupo < 0 || cupo > 10000) return { error: 'El cupo web debe ser un número entero de 0 a 10,000.' };
  }
  const reservasHasta = normalizarFecha(body.reservasHasta);
  if (reservasHasta === false) return { error: 'La fecha límite de reservas no es válida.' };

  const lista = Array.isArray(body.tarifas) ? body.tarifas : [];
  const vistos = new Set();
  const tarifas = [];
  for (const t of lista) {
    const tipo = t?.tipoHabitacion;
    if (!TIPOS_TARIFA.includes(tipo)) return { error: 'Tipo de habitación inválido en las tarifas.' };
    if (vistos.has(tipo)) return { error: `La tarifa ${tipo} está repetida.` };
    vistos.add(tipo);
    const precioAdulto = numero(t.precioAdulto);
    const precioNino = t.precioNino === '' || t.precioNino === undefined || t.precioNino === null ? 0 : numero(t.precioNino);
    const maxAdultos = t.maxAdultos === undefined || t.maxAdultos === '' ? MAX_ADULTOS_DEFECTO[tipo] : numero(t.maxAdultos);
    const maxNinos = t.maxNinos === undefined || t.maxNinos === '' ? 0 : numero(t.maxNinos);
    const activa = t.activa === undefined ? true : !!t.activa;
    if (activa && !(precioAdulto >= 0)) return { error: `Escribe el precio por adulto de la habitación ${tipo}.` };
    if (!(precioNino >= 0)) return { error: `El precio de niño de la habitación ${tipo} no es válido.` };
    if (!Number.isInteger(maxAdultos) || maxAdultos < 1 || maxAdultos > 6) return { error: `Máximo de adultos inválido en ${tipo} (1 a 6).` };
    if (!Number.isInteger(maxNinos) || maxNinos < 0 || maxNinos > 6) return { error: `Máximo de niños inválido en ${tipo} (0 a 6).` };
    tarifas.push({
      tipoHabitacion: tipo,
      precioAdulto: Math.round((Number.isFinite(precioAdulto) ? precioAdulto : 0) * 100) / 100,
      precioNino: Math.round(precioNino * 100) / 100,
      maxAdultos,
      maxNinos,
      activa,
    });
  }
  tarifas.sort((a, b) => TIPOS_TARIFA.indexOf(a.tipoHabitacion) - TIPOS_TARIFA.indexOf(b.tipoHabitacion));

  if (publicado) {
    if (!(cupo > 0)) return { error: 'Para publicar el viaje indica cuántos cupos se venden por la web.' };
    if (!tarifas.some((t) => t.activa && t.precioAdulto > 0)) return { error: 'Para publicar el viaje activa al menos una tarifa con precio.' };
  }
  return { datos: { publicado, cupo, reservasHasta, tarifas } };
};

/** Deja la publicación exactamente como `foto` (las tarifas que no estén en la foto se borran). */
export const restaurarViajeWeb = async (conn, viajeId, foto) => {
  await conn.query('UPDATE viajes SET web_publicado = ?, web_cupo = ?, web_reservas_hasta = ? WHERE id = ?',
    [foto.publicado ? 1 : 0, foto.cupo, foto.reservasHasta, viajeId]);
  for (const t of foto.tarifas) {
    await conn.query(
      `INSERT INTO viaje_tarifas (viaje_id, tipo_habitacion, precio_adulto, precio_nino, max_adultos, max_ninos, activa)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE precio_adulto = VALUES(precio_adulto), precio_nino = VALUES(precio_nino),
         max_adultos = VALUES(max_adultos), max_ninos = VALUES(max_ninos), activa = VALUES(activa), updated_at = NOW()`,
      [viajeId, t.tipoHabitacion, t.precioAdulto, t.precioNino, t.maxAdultos, t.maxNinos, t.activa ? 1 : 0]);
  }
  const tipos = foto.tarifas.map((t) => t.tipoHabitacion);
  await conn.query(
    `DELETE FROM viaje_tarifas WHERE viaje_id = ?${tipos.length ? ' AND tipo_habitacion NOT IN (?)' : ''}`,
    tipos.length ? [viajeId, tipos] : [viajeId]);
};
