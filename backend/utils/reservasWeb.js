// Reservas web: lo que llega desde sadojtours.com y cómo se convierte en habitación.
//
// Reglas principales:
// - Una reserva pendiente o contactada aparta su cupo hasta hold_hasta (48 h por defecto, ver configuracion).
// - Cupo usado de un viaje = pasajeros de reservas web confirmadas + pendientes/contactadas vigentes.
//   Las personas cargadas a mano en el panel y las reservas migradas no restan del cupo web.
// - Toda escritura que dependa del cupo bloquea primero la fila del viaje (SELECT … FOR UPDATE) y corre en
//   READ COMMITTED: así dos personas no pueden tomar el último cupo a la vez.
// - Orden de bloqueo siempre: viaje → reserva → contador de códigos. Mantenerlo evita bloqueos cruzados.
import crypto from 'node:crypto';
import pool from '../db.js';
import { registrarLog, registrarLogEn } from './log.js';
import { tipoPorOcupacion, ajustarTipoPorAdultos } from './habitacion.js';
import { normalizarPago, hoyISO, MESES } from './pago.js';
import { normalizarCliente } from './clientes.js';
import { redondear, cuotasHabitacion } from './totales.js';
import { tienePermiso, puedeVerViaje, MENSAJES } from './permisos.js';
import { MENSAJE_VIAJE_CERRADO } from './viajeCerrado.js';
import { fmtMonto } from './auditoria.js';
import { TIPOS as TIPOS_COMPROBANTE } from '../routes/comprobantes.js';
import { avisarReserva, avisarComprobante } from './correo/avisos.js';

/** Error con código HTTP: las rutas lo responden tal cual. */
export class ErrorReserva extends Error {
  constructor(status, mensaje, extra = {}) {
    super(mensaje);
    this.status = status;
    this.extra = extra;
  }
}

export const ESTADOS = ['pendiente', 'contactado', 'confirmada', 'rechazada', 'cancelada', 'expirada'];
export const ESTADOS_ACTIVOS = ['pendiente', 'contactado'];
export const TIPOS_HABITACION = ['Single', 'Doble', 'Triple'];
export const MAX_PASAJEROS = 10;
export const MAX_COMPROBANTE_WEB = 10 * 1024 * 1024; // 10 MB
export const MAX_COMPROBANTES_POR_RESERVA = 3;

/** A qué estados se puede pasar a mano desde el panel, y desde cuáles. */
export const TRANSICIONES = {
  contactado: ['pendiente'],
  rechazada: ['pendiente', 'contactado'],
  cancelada: ['pendiente', 'contactado'],
};

const ESTADOS_CONVERTIBLES = ['pendiente', 'contactado', 'expirada'];

// ── Configuración ──

const leerConfig = async (conn, clave, porDefecto) => {
  const [rows] = await conn.query('SELECT valor FROM configuracion WHERE clave = ?', [clave]);
  const n = Number(rows[0]?.valor);
  return Number.isFinite(n) && n > 0 ? n : porDefecto;
};

/** Horas que una pre-reserva aparta el cupo. */
export const horasHold = (conn = pool) =>
  leerConfig(conn, 'reservas_web_hold_horas', Number(process.env.RESERVAS_WEB_HOLD_HORAS) || 48);

/** Edad desde la que un pasajero cuenta como adulto (los menores van como niños). */
export const edadAdulto = (conn = pool) => leerConfig(conn, 'reservas_web_edad_adulto', 12);

// ── Utilidades ──

const texto = (v, max) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
const digitos = (v) => String(v ?? '').replace(/\D/g, '');

/** "Sebastián Ortiz" + 8 → "Sebastián Ortiz (8 años)": el resto del sistema lee la edad del nombre. */
export const nombreConEdad = (nombre, edad) => `${nombre} (${edad} ${Number(edad) === 1 ? 'año' : 'años'})`;

/** Transacción en READ COMMITTED: cada consulta ve lo último confirmado (hace falta al contar cupos tras esperar un bloqueo). */
export const enTransaccion = async (fn) => {
  const conn = await pool.getConnection();
  try {
    await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
    await conn.beginTransaction();
    const resultado = await fn(conn);
    await conn.commit();
    return resultado;
  } catch (error) {
    await conn.rollback().catch(() => {});
    throw error;
  } finally {
    conn.release();
  }
};

/** Anota un cambio para que las pantallas abiertas se actualicen (ver utils/cambios.js). */
export const anotarCambio = (conn, usuario, ruta, metodo = 'POST') =>
  conn.query('INSERT INTO cambios (usuario, cliente, metodo, ruta) VALUES (?, NULL, ?, ?)', [usuario, metodo, ruta.slice(0, 200)]);

/** Estado real: una pendiente/contactada con el plazo vencido ya es expirada aunque la tarea no haya pasado. */
export const estadoEfectivo = (r) =>
  (ESTADOS_ACTIVOS.includes(r.estado) && r.minutos !== null && r.minutos !== undefined && Number(r.minutos) <= 0
    ? 'expirada' : r.estado);

const tokenValido = (esperado, recibido) => {
  const a = Buffer.from(String(esperado || ''));
  const b = Buffer.from(String(recibido || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
};

// ── Cupo ──

// Lectura con bloqueo compartido: lee lo último confirmado aunque la transacción sea REPEATABLE READ (p. ej. al deshacer).
const SQL_USADOS = `
  SELECT COALESCE(SUM(adultos + ninos), 0) AS usados FROM reservas_web
  WHERE viaje_id = ? AND origen = 'web'
    AND (estado = 'confirmada' OR (estado IN ('pendiente', 'contactado') AND hold_hasta > NOW()))
  LOCK IN SHARE MODE`;

/** { cupo, usados, libres } del viaje. Llamar con la fila del viaje ya bloqueada si después se va a reservar. */
export const disponibilidad = async (conn, viaje) => {
  const [rows] = await conn.query(SQL_USADOS, [viaje.id]);
  const cupo = viaje.web_cupo === null || viaje.web_cupo === undefined ? 0 : Number(viaje.web_cupo);
  const usados = Number(rows[0].usados) || 0;
  return { cupo, usados, libres: Math.max(0, cupo - usados) };
};

// ── Validación y cálculo ──

/** Valida el cuerpo de POST /api/public/reservas. Devuelve { error } o { datos }. */
export const validarSolicitud = (body = {}, { edadAdulto: desdeEdad = 12 } = {}) => {
  const titular = body.titular || {};
  const nombre = texto(titular.nombre, 150);
  if (nombre.length < 3) return { error: 'Escribe el nombre completo del titular.' };
  const telefono = texto(titular.telefono, 40);
  const tel = digitos(telefono);
  if (tel.length < 7 || tel.length > 15) return { error: 'El teléfono no es válido.' };
  const documento = texto(titular.documento, 40) || null;
  const correo = texto(titular.correo, 150) || null;
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return { error: 'El correo no es válido.' };

  const tipo = String(body.tipoHabitacion || '');
  if (!TIPOS_HABITACION.includes(tipo)) return { error: 'Elige el tipo de habitación.' };

  const lista = Array.isArray(body.pasajeros) ? body.pasajeros : [];
  if (!lista.length) return { error: 'Agrega al menos un pasajero.' };
  if (lista.length > MAX_PASAJEROS) return { error: `Máximo ${MAX_PASAJEROS} pasajeros por reserva.` };
  const pasajeros = [];
  for (const [i, p] of lista.entries()) {
    const n = texto(p?.nombre, 150);
    if (n.length < 2) return { error: `Escribe el nombre del pasajero ${i + 1}.` };
    const edad = Number(p?.edad);
    if (p?.edad === '' || p?.edad === null || !Number.isInteger(edad) || edad < 0 || edad > 120) {
      return { error: `Escribe una edad válida para ${n}.` };
    }
    pasajeros.push({ nombre: n, edad, esNino: edad < desdeEdad, posicion: i + 1 });
  }
  const adultos = pasajeros.filter((p) => !p.esNino).length;
  if (!adultos) return { error: 'La reserva necesita al menos un adulto.' };

  const viajeId = Number(body.viajeId) || null;
  const viajeSlug = viajeId ? null : texto(body.viajeSlug, 255) || null;
  if (!viajeId && !viajeSlug) return { error: 'Falta el viaje.' };

  return {
    datos: {
      viajeId, viajeSlug, tipo, nombre, telefono, documento, correo,
      nota: String(body.nota ?? '').trim().slice(0, 2000) || null,
      pasajeros, adultos, ninos: pasajeros.length - adultos,
    },
  };
};

/** Total estimado: adultos a precio de adulto; niños a precio de niño si llegan a la edad mínima de pago del viaje. */
export const calcularTotal = (tarifa, pasajeros, edadMinimaPago) => {
  const umbral = Number(edadMinimaPago) || 0;
  return redondear(pasajeros.reduce((suma, p) => {
    if (!p.esNino) return suma + Number(tarifa.precio_adulto);
    return suma + (umbral === 0 || p.edad >= umbral ? Number(tarifa.precio_nino) : 0);
  }, 0));
};

// ── Código SDJ-AA-00000 ──

/** Crea la fila del contador del año (fuera de la transacción, para no mezclar bloqueos). */
export const asegurarContador = (anio = new Date().getFullYear()) =>
  pool.query("INSERT IGNORE INTO configuracion (clave, valor) VALUES (?, '0')", [`reservas_web_seq_${String(anio).slice(-2)}`]);

/** Siguiente código del año. Debe correr dentro de una transacción (bloquea el contador hasta el commit). */
export const generarCodigo = async (conn, anio = new Date().getFullYear()) => {
  const aa = String(anio).slice(-2);
  const clave = `reservas_web_seq_${aa}`;
  const [rows] = await conn.query('SELECT valor FROM configuracion WHERE clave = ? FOR UPDATE', [clave]);
  if (!rows[0]) throw new Error(`Falta el contador ${clave} (llamar antes a asegurarContador).`);
  const n = (Number(rows[0].valor) || 0) + 1;
  await conn.query('UPDATE configuracion SET valor = ? WHERE clave = ?', [String(n), clave]);
  return `SDJ-${aa}-${String(n).padStart(5, '0')}`;
};

export const generarToken = () => crypto.randomBytes(24).toString('base64url');

// ── Público ──

const SQL_VIAJE_WEB = `
  SELECT id, nombre, slug, fecha_inicio, fecha_fin, COALESCE(divisa, 'USD') AS divisa, COALESCE(estado, 'activo') AS estado,
         web_publicado, web_cupo, web_reservas_hasta, COALESCE(edad_minima_pago, 0) AS edad_minima_pago,
         (web_reservas_hasta IS NULL OR web_reservas_hasta >= CURDATE()) AS abierta
  FROM viajes`;

const aTarifa = (t) => ({
  id: t.id,
  tipoHabitacion: t.tipo_habitacion,
  precioAdulto: Number(t.precio_adulto),
  precioNino: Number(t.precio_nino),
  maxAdultos: Number(t.max_adultos),
  maxNinos: Number(t.max_ninos),
  activa: !!t.activa,
});

/** Lo que la página necesita para mostrar el formulario de reserva de un viaje (id o slug). */
export const disponibilidadPublica = async (ref) => {
  const porId = /^\d+$/.test(String(ref));
  const [vs] = await pool.query(`${SQL_VIAJE_WEB} WHERE ${porId ? 'id' : 'slug'} = ?`, [porId ? Number(ref) : String(ref)]);
  const viaje = vs[0];
  if (!viaje || !viaje.web_publicado) throw new ErrorReserva(404, 'Este viaje no está disponible para reservar.');
  const [ts] = await pool.query(
    "SELECT * FROM viaje_tarifas WHERE viaje_id = ? AND activa = 1 ORDER BY FIELD(tipo_habitacion, 'Single', 'Doble', 'Triple')", [viaje.id]);
  const disp = await disponibilidad(pool, viaje);
  const abierta = viaje.estado !== 'cerrado' && !!Number(viaje.abierta);
  return {
    viaje: {
      id: viaje.id, nombre: viaje.nombre, slug: viaje.slug, divisa: viaje.divisa,
      fechaInicio: viaje.fecha_inicio, fechaFin: viaje.fecha_fin, reservasHasta: viaje.web_reservas_hasta,
    },
    tarifas: ts.map(aTarifa).map(({ activa, ...t }) => t),
    cuposLibres: disp.libres,
    agotado: disp.libres === 0,
    abierta,
    horasHold: await horasHold(),
    edadAdulto: await edadAdulto(),
    edadMinimaPago: Number(viaje.edad_minima_pago) || 0,
  };
};

/** POST /api/public/reservas (el captcha y el campo trampa se revisan en la ruta). */
export const crearReservaPublica = async (body, { ip = null } = {}) => {
  const desdeEdad = await edadAdulto();
  const v = validarSolicitud(body, { edadAdulto: desdeEdad });
  if (v.error) throw new ErrorReserva(400, v.error);
  const d = v.datos;
  const horas = await horasHold();
  const anio = new Date().getFullYear();
  await asegurarContador(anio);

  const creada = await enTransaccion(async (conn) => {
    // 1) Bloquear el viaje: las reservas del mismo viaje pasan de una en una desde aquí hasta el commit
    const [vs] = await conn.query(`${SQL_VIAJE_WEB} WHERE ${d.viajeId ? 'id' : 'slug'} = ? FOR UPDATE`, [d.viajeId || d.viajeSlug]);
    const viaje = vs[0];
    if (!viaje || !viaje.web_publicado) throw new ErrorReserva(404, 'Este viaje no está disponible para reservar.');
    if (viaje.estado === 'cerrado' || !Number(viaje.abierta)) throw new ErrorReserva(409, 'Las reservas para este viaje ya cerraron.');

    // 2) Tarifa y capacidad del tipo de habitación
    const [ts] = await conn.query('SELECT * FROM viaje_tarifas WHERE viaje_id = ? AND tipo_habitacion = ? AND activa = 1', [viaje.id, d.tipo]);
    const tarifa = ts[0];
    if (!tarifa) throw new ErrorReserva(400, `Este viaje no tiene habitaciones ${d.tipo} disponibles.`);
    if (d.adultos > Number(tarifa.max_adultos) || d.ninos > Number(tarifa.max_ninos)) {
      throw new ErrorReserva(400,
        `Una habitación ${d.tipo} admite hasta ${tarifa.max_adultos} adulto(s) y ${tarifa.max_ninos} niño(s).`);
    }

    // 3) Cupo (ya con el viaje bloqueado: nadie más puede estar contando a la vez)
    const pax = d.pasajeros.length;
    const disp = await disponibilidad(conn, viaje);
    if (disp.libres < pax) {
      throw new ErrorReserva(409,
        disp.libres > 0 ? `Solo quedan ${disp.libres} cupo(s) para este viaje.` : 'Este viaje está agotado.',
        { libres: disp.libres });
    }

    // 4) Guardar
    const total = calcularTotal(tarifa, d.pasajeros, viaje.edad_minima_pago);
    const codigo = await generarCodigo(conn, anio);
    const token = generarToken();
    const [r] = await conn.query(
      `INSERT INTO reservas_web (codigo, token_publico, viaje_id, tarifa_id, tipo_habitacion, titular_nombre, telefono,
         documento, correo, nota_cliente, adultos, ninos, total_estimado, divisa, estado, hold_hasta, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', NOW() + INTERVAL ? HOUR, ?)`,
      [codigo, token, viaje.id, tarifa.id, d.tipo, d.nombre, d.telefono, d.documento, d.correo, d.nota,
        d.adultos, d.ninos, total, viaje.divisa, horas, ip ? String(ip).slice(0, 45) : null]);
    const reservaId = r.insertId;
    for (const p of d.pasajeros) {
      await conn.query(
        'INSERT INTO reservas_web_pasajeros (reserva_id, nombre, edad, es_nino, posicion) VALUES (?, ?, ?, ?, ?)',
        [reservaId, p.nombre, p.edad, p.esNino ? 1 : 0, p.posicion]);
    }
    await anotarCambio(conn, 'web', `/api/reservas-web/nueva/${codigo}`);
    await registrarLogEn(conn, 'web', 'crear', 'reserva_web', reservaId,
      `Nueva reserva web ${codigo}: ${d.nombre} · ${viaje.nombre} · ${d.tipo} · ${pax} pasajero(s) · ${fmtMonto(total, viaje.divisa)}`);

    const [[fila]] = await conn.query(
      'SELECT hold_hasta, TIMESTAMPDIFF(MINUTE, NOW(), hold_hasta) AS minutos FROM reservas_web WHERE id = ?', [reservaId]);
    return {
      id: reservaId,
      codigo,
      token,
      estado: 'pendiente',
      holdHasta: fila.hold_hasta,
      minutosRestantes: Number(fila.minutos),
      totalEstimado: total,
      divisa: viaje.divisa,
      viaje: viaje.nombre,
      tipoHabitacion: d.tipo,
    };
  });
  avisarReserva(creada.id, { nueva: true }); // correo al cliente + aviso a info@ (sin esperar)
  return creada;
};

/**
 * Busca la reserva por código. El cliente se identifica con el token del enlace (`t`)
 * o con el correo que usó al reservar (`correo`, sin distinguir mayúsculas).
 */
const buscarPorCodigo = async (codigo, credencial) => {
  const { token, correo } = typeof credencial === 'object' && credencial !== null ? credencial : { token: credencial };
  const [rows] = await pool.query(`
    SELECT r.*, v.nombre AS viaje_nombre, v.fecha_inicio, v.fecha_fin,
           COALESCE(v.divisa, 'USD') AS viaje_divisa, COALESCE(v.edad_minima_pago, 0) AS edad_minima_pago,
           TIMESTAMPDIFF(MINUTE, NOW(), r.hold_hasta) AS minutos, s.destino AS viaje_destino
    FROM reservas_web r LEFT JOIN viajes v ON v.id = r.viaje_id
    LEFT JOIN sitio_trip_content s ON s.id_sistema = CAST(v.id AS CHAR)
    WHERE r.codigo = ?`, [String(codigo || '').trim().toUpperCase().slice(0, 20)]);
  const r = rows[0];
  const correoValido = (esperado, recibido) => {
    const a = String(esperado || '').trim().toLowerCase();
    return a.length > 0 && tokenValido(a, String(recibido || '').trim().toLowerCase());
  };
  // Mismo mensaje si no existe o la credencial no coincide: no revelar qué códigos existen
  if (!r || !(tokenValido(r.token_publico, token) || correoValido(r.correo, correo))) {
    throw new ErrorReserva(404, 'Reserva no encontrada.');
  }
  return r;
};

const ordenMes = (mes) => MESES.indexOf(mes);

/**
 * Personas de la reserva ya convertida. Se toman del registro de la conversión (los ids exactos,
 * aunque después se hayan movido de habitación); si no está, las personas web de su habitación.
 */
const personasDeReserva = async (r) => {
  const [logs] = await pool.query(
    `SELECT deshacer FROM logs_actividad
     WHERE entidad = 'reserva_web' AND entidad_id = ? AND accion = 'crear' AND deshecho_at IS NULL
       AND deshacer LIKE '%reserva_web.convertir%'
     ORDER BY id DESC LIMIT 1`, [r.id]);
  let ids = [];
  try { ids = (JSON.parse(logs[0]?.deshacer || '{}').personaIds || []).map(Number).filter(Boolean); } catch { ids = []; }
  if (ids.length) {
    const [ps] = await pool.query('SELECT id, habitacion_id FROM personas WHERE id IN (?)', [ids]);
    return ps;
  }
  if (!r.habitacion_id) return [];
  const [ps] = await pool.query(
    "SELECT id, habitacion_id FROM personas WHERE habitacion_id = ? AND origen = 'web'", [r.habitacion_id]);
  return ps;
};

/** Estado de cuenta de la reserva: cuota y pagos de cada pasajero, y lo abonado por mes. */
const estadoDeCuenta = async (r) => {
  const nuestras = await personasDeReserva(r);
  if (!nuestras.length) return null;
  const ids = new Set(nuestras.map((p) => p.id));
  const habitacionIds = [...new Set(nuestras.map((p) => p.habitacion_id))];

  const [habs] = await pool.query(
    'SELECT id, numero, total, precio_nino, es_stack FROM habitaciones WHERE id IN (?)', [habitacionIds]);
  const [personas] = await pool.query(
    `SELECT id, habitacion_id, nombre, posicion, es_nino, es_gratis, COALESCE(es_stack, 0) AS es_stack
     FROM personas WHERE habitacion_id IN (?) ORDER BY posicion`, [habitacionIds]);
  const [pagos] = await pool.query(
    `SELECT persona_id, mes, COALESCE(anio, YEAR(created_at)) AS anio, monto, fecha_recibido
     FROM pagos WHERE persona_id IN (?) ORDER BY id`, [[...ids]]);

  // Cuotas con las mismas reglas del panel (se calculan con toda la habitación, se muestran solo las nuestras)
  const cuotas = new Map();
  for (const h of habs) {
    const resultado = cuotasHabitacion({
      total: Number(h.total),
      precioNino: Number(h.precio_nino),
      stack: !!h.es_stack,
      personas: personas.filter((p) => p.habitacion_id === h.id).map((p) => ({
        id: p.id, nombre: p.nombre, esNino: !!p.es_nino, esGratis: !!p.es_gratis, esStack: !!p.es_stack,
      })),
    }, r.edad_minima_pago);
    for (const c of resultado) cuotas.set(c.id, c);
  }

  const numeroDe = new Map(habs.map((h) => [h.id, h.numero]));
  const porPersona = personas.filter((p) => ids.has(p.id)).map((p) => {
    const c = cuotas.get(p.id) || { cuota: 0, paga: false };
    const suyos = pagos.filter((pg) => pg.persona_id === p.id);
    const pagado = redondear(suyos.reduce((s, pg) => s + Number(pg.monto), 0));
    const cuota = redondear(c.cuota);
    return {
      nombre: p.nombre,
      habitacion: numeroDe.get(p.habitacion_id) ?? null,
      esNino: !!p.es_nino,
      paga: c.paga,
      cuota,
      pagado,
      pendiente: redondear(Math.max(0, cuota - pagado)),
    };
  });

  const nombreDe = new Map(personas.map((p) => [p.id, p.nombre]));
  const lista = pagos
    .map((pg) => ({
      mes: pg.mes, anio: Number(pg.anio), monto: Number(pg.monto),
      fechaRecibido: pg.fecha_recibido || null, persona: nombreDe.get(pg.persona_id) || null,
    }))
    .sort((a, b) => a.anio - b.anio || ordenMes(a.mes) - ordenMes(b.mes));

  const meses = new Map();
  for (const pg of lista) {
    const clave = `${pg.anio}-${pg.mes}`;
    if (!meses.has(clave)) meses.set(clave, { mes: pg.mes, anio: pg.anio, monto: 0 });
    meses.get(clave).monto = redondear(meses.get(clave).monto + pg.monto);
  }

  const total = redondear(porPersona.reduce((s, p) => s + p.cuota, 0));
  const pagado = redondear(porPersona.reduce((s, p) => s + p.pagado, 0));
  return {
    divisa: r.viaje_divisa || r.divisa,
    habitaciones: habs.map((h) => h.numero),
    total,
    pagado,
    pendiente: redondear(porPersona.reduce((s, p) => s + p.pendiente, 0)),
    porPersona,
    porMes: [...meses.values()],
    pagos: lista,
  };
};

const puedeSubirComprobante = (estado) => ['pendiente', 'contactado', 'confirmada'].includes(estado);

/**
 * GET /api/public/reservas/:codigo?t=token  (o ?correo=...) — lo que ve el cliente de su reserva.
 * Si ya fue convertida en habitación, incluye `cuenta` con lo pagado, lo pendiente y los pagos por mes.
 */
export const consultarReservaPublica = async (codigo, credencial) => {
  const r = await buscarPorCodigo(codigo, credencial);
  const [pasajeros] = await pool.query(
    'SELECT nombre, edad, es_nino FROM reservas_web_pasajeros WHERE reserva_id = ? ORDER BY posicion', [r.id]);
  const [[{ n }]] = await pool.query(
    "SELECT COUNT(*) AS n FROM comprobantes WHERE entidad = 'reserva_web' AND entidad_id = ?", [r.id]);
  const estado = estadoEfectivo(r);
  return {
    codigo: r.codigo,
    estado,
    viaje: {
      nombre: r.viaje_nombre, fechaInicio: r.fecha_inicio, fechaFin: r.fecha_fin,
      destino: /^TODO\b/i.test(String(r.viaje_destino || '')) ? '' : (r.viaje_destino || ''),
    },
    tipoHabitacion: r.tipo_habitacion,
    titular: r.titular_nombre,
    adultos: Number(r.adultos),
    ninos: Number(r.ninos),
    pasajeros: pasajeros.map((p) => ({ nombre: p.nombre, edad: p.edad, esNino: !!p.es_nino })),
    totalEstimado: Number(r.total_estimado),
    divisa: r.divisa,
    holdHasta: ESTADOS_ACTIVOS.includes(estado) ? r.hold_hasta : null,
    minutosRestantes: ESTADOS_ACTIVOS.includes(estado) ? Number(r.minutos) : null,
    comprobantes: Number(n),
    puedeSubirComprobante: puedeSubirComprobante(estado) && Number(n) < MAX_COMPROBANTES_POR_RESERVA,
    createdAt: r.created_at,
    cuenta: r.estado === 'confirmada' ? await estadoDeCuenta(r) : null,
  };
};

/** POST /api/public/reservas/:codigo/comprobante?t=token (o ?correo=) — { nombre, mime, datos (base64) }. */
export const subirComprobantePublico = async (codigo, credencial, { nombre, mime, datos } = {}) => {
  const r = await buscarPorCodigo(codigo, credencial);
  if (!puedeSubirComprobante(estadoEfectivo(r))) {
    throw new ErrorReserva(409, 'Esta reserva ya no acepta comprobantes.');
  }
  if (!TIPOS_COMPROBANTE.includes(mime)) throw new ErrorReserva(400, 'Solo se aceptan fotos (JPG, PNG, WEBP) o PDF.');
  const buffer = Buffer.from(String(datos || '').replace(/^data:[^,]*,/, ''), 'base64');
  if (!buffer.length) throw new ErrorReserva(400, 'El archivo está vacío.');
  if (buffer.length > MAX_COMPROBANTE_WEB) throw new ErrorReserva(413, 'El archivo pesa más de 10 MB.');
  const nombreLimpio = String(nombre || 'comprobante').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 200);

  return enTransaccion(async (conn) => {
    // Bloquear la reserva para que el límite de comprobantes no se pase con subidas simultáneas
    await conn.query('SELECT id FROM reservas_web WHERE id = ? FOR UPDATE', [r.id]);
    const [[{ n }]] = await conn.query(
      "SELECT COUNT(*) AS n FROM comprobantes WHERE entidad = 'reserva_web' AND entidad_id = ?", [r.id]);
    if (Number(n) >= MAX_COMPROBANTES_POR_RESERVA) {
      throw new ErrorReserva(409, `Ya se subieron ${MAX_COMPROBANTES_POR_RESERVA} comprobantes a esta reserva.`);
    }
    const [ins] = await conn.query(
      "INSERT INTO comprobantes (entidad, entidad_id, nombre, mime, tamano, datos, subido_por) VALUES ('reserva_web', ?, ?, ?, ?, ?, 'web')",
      [r.id, nombreLimpio, mime, buffer.length, buffer]);
    await anotarCambio(conn, 'web', `/api/reservas-web/${r.id}/comprobante`);
    await registrarLogEn(conn, 'web', 'crear', 'comprobante', ins.insertId,
      `${r.titular_nombre} subió un comprobante (${nombreLimpio}) a la reserva web ${r.codigo}`);
    return { id: ins.insertId, nombre: nombreLimpio, tamano: buffer.length };
  }).then((res) => { avisarComprobante(r.id, nombreLimpio); return res; });
};

// ── Panel ──

/**
 * Bloquea viaje y reserva (en ese orden) y devuelve la reserva con datos del viaje.
 * Responde 404/403 si no existe o el usuario no ve su viaje.
 */
const bloquearReserva = async (conn, reservaId, auth) => {
  const [base] = await conn.query('SELECT viaje_id FROM reservas_web WHERE id = ?', [reservaId]);
  if (!base[0]) throw new ErrorReserva(404, 'Reserva no encontrada.');
  const viajeId = base[0].viaje_id;
  if (viajeId && !puedeVerViaje(auth, viajeId)) throw new ErrorReserva(403, MENSAJES.viaje);
  if (viajeId) await conn.query('SELECT id FROM viajes WHERE id = ? FOR UPDATE', [viajeId]);
  const [rows] = await conn.query(`
    SELECT r.*, TIMESTAMPDIFF(MINUTE, NOW(), r.hold_hasta) AS minutos,
           v.nombre AS viaje_nombre, COALESCE(v.estado, 'activo') AS viaje_estado, COALESCE(v.divisa, 'USD') AS viaje_divisa,
           COALESCE(v.edad_minima_pago, 0) AS edad_minima_pago, v.web_cupo
    FROM reservas_web r LEFT JOIN viajes v ON v.id = r.viaje_id
    WHERE r.id = ? FOR UPDATE`, [reservaId]);
  if (!rows[0]) throw new ErrorReserva(404, 'Reserva no encontrada.');
  return rows[0];
};

const VERBOS = { contactado: 'marcó como contactada', rechazada: 'rechazó', cancelada: 'canceló' };

/** PATCH /api/reservas-web/:id/estado — { estado: contactado | rechazada | cancelada, motivo? }. */
export const cambiarEstadoReserva = async (reservaId, { estado, motivo } = {}, { usuario, auth }) => {
  if (!TRANSICIONES[estado]) throw new ErrorReserva(400, 'Estado inválido.');
  const resultado = await enTransaccion(async (conn) => {
    const r = await bloquearReserva(conn, reservaId, auth);
    const actual = estadoEfectivo(r);
    if (!TRANSICIONES[estado].includes(actual)) {
      throw new ErrorReserva(409, `La reserva está ${actual}: no se puede marcar como ${estado}.`);
    }
    const motivoTexto = estado === 'rechazada' ? texto(motivo, 255) || null : r.motivo_rechazo;
    await conn.query(
      'UPDATE reservas_web SET estado = ?, motivo_rechazo = ?, estado_por = ?, estado_at = NOW(), updated_at = NOW() WHERE id = ?',
      [estado, motivoTexto, usuario, r.id]);
    await registrarLogEn(conn, usuario, 'editar', 'reserva_web', r.id,
      `${usuario} ${VERBOS[estado]} la reserva web ${r.codigo} (${r.titular_nombre} · ${r.viaje_nombre || 'sin viaje'})${
        estado === 'rechazada' && motivoTexto ? `: ${motivoTexto}` : ''}`,
      {
        op: 'reserva_web.estado',
        reservaId: r.id,
        antes: { estado: r.estado, motivo_rechazo: r.motivo_rechazo, estado_por: r.estado_por, estado_at: r.estado_at },
        despues: { estado },
      });
    return { id: r.id, estado };
  });
  if (estado === 'rechazada' || estado === 'cancelada') avisarReserva(resultado.id);
  return resultado;
};

/**
 * POST /api/reservas-web/:id/convertir — crea (o completa) la habitación con las personas de la reserva.
 * body = {
 *   cliente:    { modo: 'existente', id } | { modo: 'nuevo', datos? } | { modo: 'ninguno' },
 *   habitacion: { modo: 'nueva', numero, total?, precioNino?, etiqueta? } | { modo: 'existente', id },
 *   personas?:  [{ nombre, edad }]   // mismos pasajeros, con nombres/edades corregidos (mismo orden y cantidad)
 *   titularIndex?: 0,                // persona que se enlaza al cliente
 *   abono?:     { monto, mes?, anio?, fechaRecibido?, personaIndex?, pasarComprobante? }
 * }
 * Todo en una transacción; queda en Actividad con su "deshacer" (op reserva_web.convertir).
 */
export const convertirReserva = async (reservaId, body = {}, { usuario, auth }) => {
  if (!tienePermiso(auth, 'editar')) throw new ErrorReserva(403, MENSAJES.editar);
  const desdeEdad = await edadAdulto();

  return enTransaccion(async (conn) => {
    const r = await bloquearReserva(conn, reservaId, auth);
    if (!r.viaje_id) throw new ErrorReserva(409, 'La reserva no está ligada a ningún viaje.');
    if (r.viaje_estado === 'cerrado') throw new ErrorReserva(409, MENSAJE_VIAJE_CERRADO);
    const actual = estadoEfectivo(r);
    if (!ESTADOS_CONVERTIBLES.includes(actual)) {
      throw new ErrorReserva(409, `Esta reserva está ${actual}: no se puede convertir.`);
    }

    // Pasajeros (con correcciones opcionales del panel)
    const [guardados] = await conn.query(
      'SELECT nombre, edad, es_nino FROM reservas_web_pasajeros WHERE reserva_id = ? ORDER BY posicion', [r.id]);
    let personas = guardados.map((p) => ({ nombre: p.nombre, edad: p.edad === null ? null : Number(p.edad), esNino: !!p.es_nino }));
    if (Array.isArray(body.personas)) {
      if (body.personas.length !== guardados.length) throw new ErrorReserva(400, 'La lista de personas no coincide con la reserva.');
      personas = [];
      for (const p of body.personas) {
        const nombre = texto(p?.nombre, 150);
        if (nombre.length < 2) throw new ErrorReserva(400, 'Todas las personas necesitan nombre.');
        const edad = p?.edad === '' || p?.edad === null || p?.edad === undefined ? null : Number(p.edad);
        if (edad !== null && (!Number.isInteger(edad) || edad < 0 || edad > 120)) throw new ErrorReserva(400, `Edad inválida para ${nombre}.`);
        personas.push({ nombre, edad, esNino: edad !== null ? edad < desdeEdad : !!p?.esNino });
      }
    }
    if (!personas.length) throw new ErrorReserva(409, 'La reserva no tiene pasajeros.');
    const adultos = personas.filter((p) => !p.esNino).length;
    if (!adultos) throw new ErrorReserva(400, 'La habitación necesita al menos un adulto.');

    // Una reserva vencida ya no aparta su cupo: solo se convierte si todavía cabe
    if (actual === 'expirada' && r.origen === 'web') {
      const disp = await disponibilidad(conn, { id: r.viaje_id, web_cupo: r.web_cupo });
      if (disp.libres < personas.length) {
        throw new ErrorReserva(409,
          `La reserva venció y solo quedan ${disp.libres} cupo(s) web. Sube el cupo del viaje para convertirla.`);
      }
    }

    // 1) Cliente
    const c = body.cliente || { modo: 'ninguno' };
    let clienteId = null;
    let clienteCreadoId = null;
    if (c.modo === 'existente') {
      if (!tienePermiso(auth, 'clientes')) throw new ErrorReserva(403, MENSAJES.clientes);
      const [cs] = await conn.query('SELECT id FROM clientes WHERE id = ?', [Number(c.id)]);
      if (!cs[0]) throw new ErrorReserva(400, 'El cliente elegido ya no existe.');
      clienteId = cs[0].id;
    } else if (c.modo === 'nuevo') {
      if (!tienePermiso(auth, 'clientes_editar')) throw new ErrorReserva(403, MENSAJES.clientes_editar);
      const { error, datos } = normalizarCliente({
        nombre: r.titular_nombre, telefono: r.telefono, whatsapp: r.telefono, documento: r.documento || '', correo: r.correo || '',
        ...(c.datos || {}),
      });
      if (error) throw new ErrorReserva(400, error);
      const columnas = Object.keys(datos);
      const [ins] = await conn.query(
        `INSERT INTO clientes (${columnas.join(', ')}, creado_por) VALUES (${columnas.map(() => '?').join(', ')}, ?)`,
        [...columnas.map((k) => datos[k]), usuario]);
      clienteId = ins.insertId;
      clienteCreadoId = ins.insertId;
    } else if (c.modo !== 'ninguno') {
      throw new ErrorReserva(400, 'Elige a qué cliente pertenece la reserva.');
    }

    // 2) Habitación
    const [ts] = await conn.query(
      'SELECT * FROM viaje_tarifas WHERE id = ? OR (viaje_id = ? AND tipo_habitacion = ?) ORDER BY id = ? DESC LIMIT 1',
      [r.tarifa_id || 0, r.viaje_id, r.tipo_habitacion || '', r.tarifa_id || 0]);
    const tarifa = ts[0] || { precio_adulto: 0, precio_nino: 0 };
    const h = body.habitacion || {};
    let habitacionId;
    let numero;
    let habitacionCreada = false;
    let tipoHabitacionAntes = null;
    let posicion = 1;

    if (h.modo === 'existente') {
      const [hs] = await conn.query('SELECT id, numero, tipo, viaje_id FROM habitaciones WHERE id = ? FOR UPDATE', [Number(h.id)]);
      const hab = hs[0];
      if (!hab || hab.viaje_id !== r.viaje_id) throw new ErrorReserva(400, 'La habitación elegida no es de este viaje.');
      habitacionId = hab.id;
      numero = hab.numero;
      tipoHabitacionAntes = hab.tipo;
      const [[{ maxPos }]] = await conn.query('SELECT COALESCE(MAX(posicion), 0) AS maxPos FROM personas WHERE habitacion_id = ?', [hab.id]);
      posicion = Number(maxPos) + 1;
    } else if (h.modo === 'nueva') {
      numero = texto(h.numero, 10);
      if (!numero) throw new ErrorReserva(400, 'Escribe el número de la habitación.');
      const total = h.total === undefined || h.total === null || h.total === ''
        ? redondear(Number(tarifa.precio_adulto) * adultos) : Number(h.total);
      const precioNino = h.precioNino === undefined || h.precioNino === null || h.precioNino === ''
        ? Number(tarifa.precio_nino) : Number(h.precioNino);
      if (!Number.isFinite(total) || total < 0 || !Number.isFinite(precioNino) || precioNino < 0) {
        throw new ErrorReserva(400, 'Los precios de la habitación no son válidos.');
      }
      const tipo = TIPOS_HABITACION.includes(r.tipo_habitacion) ? r.tipo_habitacion : tipoPorOcupacion(adultos);
      try {
        const [ins] = await conn.query(
          'INSERT INTO habitaciones (numero, tipo, total, precio_nino, es_stack, nota, etiqueta, viaje_id) VALUES (?, ?, ?, ?, 0, ?, ?, ?)',
          [numero, tipo, total, precioNino, `Reserva web ${r.codigo}`, texto(h.etiqueta, 100), r.viaje_id]);
        habitacionId = ins.insertId;
      } catch (error) {
        if (error.code === 'ER_DUP_ENTRY') throw new ErrorReserva(409, `Ya existe la habitación ${numero} en este viaje.`);
        throw error;
      }
      habitacionCreada = true;
    } else {
      throw new ErrorReserva(400, 'Elige o crea la habitación.');
    }

    // 3) Personas
    const titularIndex = Math.min(Math.max(Number(body.titularIndex) || 0, 0), personas.length - 1);
    const personaIds = [];
    for (const [i, p] of personas.entries()) {
      const nombre = p.esNino && p.edad !== null ? nombreConEdad(p.nombre, p.edad) : p.nombre;
      const [ins] = await conn.query(
        `INSERT INTO personas (habitacion_id, nombre, posicion, es_nino, es_gratis, es_stack, cliente_id, origen)
         VALUES (?, ?, ?, ?, 0, 0, ?, 'web')`,
        [habitacionId, nombre, posicion + i, p.esNino ? 1 : 0, i === titularIndex ? clienteId : null]);
      personaIds.push(ins.insertId);
    }
    if (!habitacionCreada) await ajustarTipoPorAdultos(conn, habitacionId);

    // 4) Abono inicial (opcional)
    let pago = null;
    const a = body.abono;
    if (a && Number(a.monto) > 0) {
      if (!tienePermiso(auth, 'pagos')) throw new ErrorReserva(403, MENSAJES.pagos);
      const hoy = new Date();
      const n = normalizarPago({
        mes: a.mes || MESES[hoy.getMonth()],
        anio: a.anio || hoy.getFullYear(),
        monto: Number(a.monto),
        fechaRecibido: a.fechaRecibido === undefined ? hoyISO() : a.fechaRecibido,
      });
      if (n.error) throw new ErrorReserva(400, n.error);
      const personaId = personaIds[Number(a.personaIndex)] ?? personaIds[titularIndex];
      const [ins] = await conn.query(
        'INSERT INTO pagos (persona_id, mes, monto, anio, fecha_recibido) VALUES (?, ?, ?, ?, ?)',
        [personaId, n.mes, n.monto, n.anio, n.fechaRecibido]);
      pago = { id: ins.insertId, monto: n.monto, personaId };
      // El comprobante que el cliente subió con la reserva pasa también al pago
      if (a.pasarComprobante) {
        await conn.query(
          `INSERT INTO comprobantes (entidad, entidad_id, nombre, mime, tamano, datos, subido_por)
           SELECT 'pago', ?, nombre, mime, tamano, datos, subido_por FROM comprobantes
           WHERE entidad = 'reserva_web' AND entidad_id = ? ORDER BY id`, [pago.id, r.id]);
      }
    }

    // 5) La reserva queda confirmada y ligada a lo creado
    await conn.query(
      `UPDATE reservas_web SET estado = 'confirmada', cliente_id = ?, habitacion_id = ?, convertida_por = ?, convertida_at = NOW(),
         estado_por = ?, estado_at = NOW(), updated_at = NOW() WHERE id = ?`,
      [clienteId, habitacionId, usuario, usuario, r.id]);

    const logId = await registrarLogEn(conn, usuario, 'crear', 'reserva_web', r.id,
      `${usuario} convirtió la reserva web ${r.codigo} (${r.titular_nombre}) en ${habitacionCreada ? 'la nueva ' : 'la '}Hab. ${numero} · ${r.viaje_nombre}: `
      + `${personas.length} persona(s)${pago ? `, abono ${fmtMonto(pago.monto, r.viaje_divisa)}` : ''}${clienteCreadoId ? ', cliente nuevo' : ''}`,
      {
        op: 'reserva_web.convertir',
        reservaId: r.id,
        antes: { estado: r.estado, estado_por: r.estado_por, estado_at: r.estado_at, cliente_id: r.cliente_id },
        habitacionId,
        habitacionCreada,
        tipoHabitacionAntes,
        personaIds,
        pago: pago && { id: pago.id, monto: pago.monto },
        clienteCreadoId,
      });

    return { reservaId: r.id, habitacionId, numero, personaIds, pagoId: pago?.id || null, clienteId, logId };
  }).then((res) => { avisarReserva(res.reservaId); return res; });
};

// ── Tarea programada ──

/** Pasa a 'expirada' las pre-reservas con el plazo vencido. Devuelve los códigos que vencieron. */
export const expirarReservasVencidas = async () => {
  const [vencidas] = await pool.query(
    "SELECT id, codigo FROM reservas_web WHERE estado IN ('pendiente', 'contactado') AND hold_hasta < NOW() ORDER BY id LIMIT 500");
  if (!vencidas.length) return [];
  const [r] = await pool.query(
    `UPDATE reservas_web SET estado = 'expirada', estado_por = 'sistema', estado_at = NOW(), updated_at = NOW()
     WHERE id IN (?) AND estado IN ('pendiente', 'contactado') AND hold_hasta < NOW()`, [vencidas.map((v) => v.id)]);
  if (r.affectedRows > 0) {
    await anotarCambio(pool, 'sistema', '/api/reservas-web/expiradas', 'PATCH');
    // Solo las que de verdad cambiaron ahora (otro proceso pudo haberlas tomado)
    const [ahora] = await pool.query("SELECT id FROM reservas_web WHERE id IN (?) AND estado = 'expirada' AND estado_por = 'sistema' AND estado_at >= NOW() - INTERVAL 1 MINUTE", [vencidas.map((v) => v.id)]);
    ahora.forEach((v) => avisarReserva(v.id));
    const codigos = vencidas.map((v) => v.codigo);
    registrarLog('sistema', 'editar', 'reserva_web', null,
      `Vencieron ${r.affectedRows} pre-reserva(s) web sin confirmar: ${codigos.slice(0, 20).join(', ')}${codigos.length > 20 ? '…' : ''}`)
      .catch(() => {});
  }
  return vencidas.map((v) => v.codigo);
};

const CADA_15_MIN = 15 * 60 * 1000;

/** Corre al arrancar y luego cada 15 minutos. Es seguro aunque el hosting corra varios procesos. */
export const programarExpiracionReservas = () => {
  const correr = () => expirarReservasVencidas().catch((e) => console.error('Error expirando reservas web:', e.message));
  correr();
  setInterval(correr, CADA_15_MIN).unref();
};
