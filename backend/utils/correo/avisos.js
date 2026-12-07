// Cuándo sale cada correo. Se llaman DESPUÉS de guardar (fuera de la transacción) y sin await:
// si el correo tarda o falla, la reserva o el mensaje ya quedaron guardados igual.
import pool from '../../db.js';
import { obtenerGeneral } from '../sitio.js';
import { urlPublicaViaje } from '../paginaWeb.js';
import { enviarCorreo, correoAvisos, sitioUrl } from './enviar.js';
import * as P from './plantillas.js';
import { urlInvitacion } from '../resenas.js';

const panelUrl = (ruta = '') => `${String(process.env.FRONTEND_URL || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '')}${ruta}`;

/** Datos de contacto de la empresa para el pie (los mismos de la página). */
export const datosEmpresa = async () => {
  const g = await obtenerGeneral().catch(() => ({}));
  const dig = String(g.whatsapp || '').replace(/\D/g, '');
  const wa = dig.length === 10 ? `1${dig}` : dig;
  return {
    nombre: 'SADOJ Tours & Travels',
    whatsapp: wa, whatsappTexto: g.whatsapp, waUrl: wa ? `https://wa.me/${wa}` : '',
    correo: process.env.SMTP_USER || g.correo, direccion: g.direccion, instagram: g.redes?.instagram,
  };
};

/** Reserva con viaje, destino, pasajeros, habitación y lo pagado, lista para las plantillas. */
export const cargarReserva = async (reservaId) => {
  const [rows] = await pool.query(`
    SELECT r.*, v.nombre AS viaje_nombre, v.slug AS viaje_slug, v.fecha_inicio, v.fecha_fin, s.destino AS viaje_destino,
           h.numero AS habitacion_numero
    FROM reservas_web r
    LEFT JOIN viajes v ON v.id = r.viaje_id
    LEFT JOIN sitio_trip_content s ON s.id_sistema = CAST(v.id AS CHAR)
    LEFT JOIN habitaciones h ON h.id = r.habitacion_id
    WHERE r.id = ?`, [reservaId]);
  const r = rows[0];
  if (!r) return null;
  const [pasajeros] = await pool.query(
    'SELECT nombre, edad, es_nino FROM reservas_web_pasajeros WHERE reserva_id = ? ORDER BY posicion, id', [r.id]);
  let pagado = null;
  if (r.habitacion_id) {
    const [[p]] = await pool.query(
      'SELECT COALESCE(SUM(pg.monto), 0) AS pagado FROM pagos pg JOIN personas pe ON pe.id = pg.persona_id WHERE pe.habitacion_id = ?',
      [r.habitacion_id]);
    pagado = Number(p.pagado) || 0;
  }
  const sitio = sitioUrl();
  const total = Number(r.total_estimado) || 0;
  return {
    id: r.id, codigo: r.codigo, titular: r.titular_nombre, telefono: r.telefono, correo: r.correo, documento: r.documento,
    nota: r.nota_cliente, viaje: r.viaje_nombre || 'Viaje', destino: r.viaje_destino, fechaInicio: r.fecha_inicio, fechaFin: r.fecha_fin,
    tipoHabitacion: r.tipo_habitacion, habitacion: r.habitacion_numero, total, divisa: r.divisa,
    pagado, pendiente: pagado === null ? null : Math.max(0, total - pagado),
    holdHasta: r.hold_hasta, motivo: r.motivo_rechazo, estado: r.estado,
    pasajeros: pasajeros.map((p) => ({ nombre: p.nombre, edad: p.edad, esNino: !!p.es_nino })),
    sitio,
    enlace: `${sitio}/reserva/${encodeURIComponent(r.codigo)}?t=${encodeURIComponent(r.token_publico)}`,
    enlaceViaje: r.viaje_id ? urlPublicaViaje({ id: r.viaje_id, slug: r.viaje_slug }) : null,
    panel: panelUrl('/reservas-web'),
  };
};

const PLANTILLA_ESTADO = {
  pendiente: P.reservaRecibida, confirmada: P.reservaConfirmada, rechazada: P.reservaRechazada,
  cancelada: P.reservaCancelada, expirada: P.reservaExpirada,
};

const sinFallar = (fn) => (...args) => {
  Promise.resolve().then(() => fn(...args)).catch(() => {});
};

/** Correo al cliente según el estado de su reserva (y, si es nueva, aviso a info@). */
export const avisarReserva = sinFallar(async (reservaId, { nueva = false } = {}) => {
  const r = await cargarReserva(reservaId);
  if (!r) return;
  const empresa = await datosEmpresa();
  const plantilla = PLANTILLA_ESTADO[r.estado];
  if (plantilla && r.correo) await enviarCorreo({ para: r.correo, ...plantilla(r, empresa) });
  if (nueva) await enviarCorreo({ para: correoAvisos(), responderA: r.correo, ...P.avisoNuevaReserva(r, empresa) });
});

export const avisarComprobante = sinFallar(async (reservaId, archivo) => {
  const r = await cargarReserva(reservaId);
  if (!r) return;
  const empresa = await datosEmpresa();
  const datos = { ...r, archivo };
  if (r.correo) await enviarCorreo({ para: r.correo, ...P.comprobanteRecibido(datos, empresa) });
  await enviarCorreo({ para: correoAvisos(), responderA: r.correo, ...P.avisoComprobante(datos, empresa) });
});

export const avisarContacto = sinFallar(async (m) => {
  const empresa = await datosEmpresa();
  const datos = { ...m, sitio: sitioUrl() };
  if (m.correo) await enviarCorreo({ para: m.correo, ...P.contactoRecibido(datos, empresa) });
  await enviarCorreo({ para: correoAvisos(), responderA: m.correo, ...P.avisoContacto(datos, empresa) });
});

/**
 * Manda por correo el enlace personal de reseña.
 * - Sin invitacionId: a los pasajeros del viaje con correo y enlace vigente sin usar que todavía no se
 *   invitaron (ni por correo ni por WhatsApp). Con `reenviar` también a los ya invitados.
 * - Con invitacionId: solo a esa persona; `correo` permite escribir uno a mano si su ficha no tiene.
 * Devuelve { enviados, fallidos }. Marca la invitación como enviada.
 */
export const enviarInvitacionesResena = async (viajeId, { invitacionId = null, correo = null, reenviar = false } = {}) => {
  const [filas] = await pool.query(`
    SELECT i.id, i.nombre, i.token, i.expira_at, i.enviada_at, v.nombre AS viaje, NULLIF(TRIM(c.correo), '') AS correo
    FROM resenas_invitaciones i
    JOIN viajes v ON v.id = i.viaje_id
    LEFT JOIN personas p ON p.id = i.persona_id
    LEFT JOIN clientes c ON c.id = p.cliente_id
    WHERE i.viaje_id = ? AND i.usada_at IS NULL AND i.expira_at > NOW() ${invitacionId ? 'AND i.id = ?' : ''}`,
  invitacionId ? [viajeId, invitacionId] : [viajeId]);
  const empresa = await datosEmpresa();
  let enviados = 0;
  let fallidos = 0;
  for (const f of filas) {
    const para = (invitacionId && correo) || f.correo;
    if (!para || (!invitacionId && !reenviar && f.enviada_at)) continue;
    const ok = await enviarCorreo({ para, ...P.invitacionResena({ nombre: f.nombre, viaje: f.viaje, url: urlInvitacion(f.token), expira: f.expira_at }, empresa) });
    if (ok) {
      enviados += 1;
      await pool.query('UPDATE resenas_invitaciones SET enviada_at = COALESCE(enviada_at, NOW()) WHERE id = ?', [f.id]);
    } else fallidos += 1;
  }
  return { enviados, fallidos };
};

export const avisarCotizacion = sinFallar(async (q) => {
  const empresa = await datosEmpresa();
  const datos = { ...q, sitio: sitioUrl() };
  if (q.correo) await enviarCorreo({ para: q.correo, ...P.cotizacionRecibida(datos, empresa) });
  await enviarCorreo({ para: correoAvisos(), responderA: q.correo, ...P.avisoCotizacion(datos, empresa) });
});

/** Confirmación al cliente que marcó "Me interesa" en un próximo viaje. */
export const avisarInteresRegistrado = sinFallar(async (proximoId, correo) => {
  const [[p]] = await pool.query('SELECT nombre, destino, anio, cuando, precio_estimado FROM sitio_proximos WHERE id = ?', [proximoId]);
  const [[i]] = await pool.query('SELECT nombre FROM sitio_interesados WHERE proximo_id = ? AND correo = ?', [proximoId, correo]);
  if (!p) return;
  const empresa = await datosEmpresa();
  await enviarCorreo({
    para: correo,
    ...P.interesRegistrado({ nombre: i?.nombre, viaje: p.nombre, destino: p.destino, anio: p.anio, cuando: p.cuando, precioEstimado: p.precio_estimado, sitio: sitioUrl() }, empresa),
  });
});

