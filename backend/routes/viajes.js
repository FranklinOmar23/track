import { asyncRouter } from '../utils/asyncRouter.js';
import pool from '../db.js';
import { viajeEditable } from '../utils/viajeCerrado.js';
import { requierePermiso, requiereAdmin, filtrarPorViaje, darAccesoAViajeNuevo } from '../utils/permisos.js';
import crypto from 'crypto';
import { registrarLog, registrarError } from '../utils/log.js';
import { generarInvitaciones } from '../utils/resenas.js';
import { enviarInvitacionesResena } from '../utils/correo/avisos.js';
import { avisarProximosDelViaje } from '../utils/proximos.js';
import { normalizarGanancia } from '../utils/ganancia.js';
import { autocompletarPagos, ErrorAutocompletar } from '../utils/autocompletarPagos.js';

const CAMPOS_VIAJE = 'SELECT nombre, fecha_inicio, fecha_fin, nota, tipo, divisa, edad_minima_pago, ganancia_tipo, ganancia_valor FROM viajes WHERE id = ?';
const normalizarViaje = (r) => ({ ...r, ganancia_valor: Number(r.ganancia_valor) || 0 });

const router = asyncRouter();

router.get('/', async (req, res) => {
  const [rows] = await pool.query(
    `SELECT id, nombre, COALESCE(tipo, 'resort') as tipo,
     COALESCE(divisa, 'USD') as divisa,
     fecha_inicio AS fechaInicio, fecha_fin AS fechaFin, nota, slug,
     COALESCE(edad_minima_pago, 0) AS edadMinimaPago,
     COALESCE(ganancia_tipo, 'ninguna') AS gananciaTipo,
     COALESCE(ganancia_valor, 0) AS gananciaValor,
     COALESCE(estado, 'activo') AS estado, cerrado_at AS cerradoAt
     FROM viajes ORDER BY id DESC`
  );
  res.json(filtrarPorViaje(req.auth, rows).map((v) => ({ ...v, gananciaValor: Number(v.gananciaValor) || 0 })));
});

router.post('/', requierePermiso('crear_viajes'), async (req, res) => {
  const { nombre, fechaInicio, fechaFin, nota, tipo = 'resort', divisa = 'USD', edadMinimaPago = 0 } = req.body;

  if (!nombre) {
    return res.status(400).json({ error: 'Nombre del viaje es requerido.' });
  }

  const [result] = await pool.query(
    'INSERT INTO viajes (nombre, fecha_inicio, fecha_fin, nota, tipo, divisa, edad_minima_pago) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [nombre, fechaInicio || null, fechaFin || null, nota || null, tipo, divisa, Number(edadMinimaPago) || 0]
  );

  await darAccesoAViajeNuevo(req, result.insertId);
  registrarLog(req.usuario, 'crear', 'viaje', result.insertId, `${req.usuario} creó el viaje "${nombre}"`);

  res.status(201).json({ id: result.insertId, nombre, fechaInicio, fechaFin, nota, tipo, divisa, edadMinimaPago: Number(edadMinimaPago) || 0 });
});

// ← NUEVO: editar viaje
router.put('/:id', viajeEditable('editar'), async (req, res) => {
  const viajeId = Number(req.params.id);
  const { nombre, fechaInicio, fechaFin, nota, tipo, divisa, edadMinimaPago = 0 } = req.body;
  const { gananciaTipo, gananciaValor } = normalizarGanancia(req.body);

  if (!nombre) {
    return res.status(400).json({ error: 'Nombre es requerido.' });
  }

  const [antesRows] = await pool.query(CAMPOS_VIAJE, [viajeId]);
  if (!antesRows[0]) return res.status(404).json({ error: 'Viaje no encontrado.' });

  await pool.query(
    `UPDATE viajes SET
      nombre = ?,
      fecha_inicio = ?,
      fecha_fin = ?,
      nota = ?,
      tipo = ?,
      divisa = ?,
      edad_minima_pago = ?,
      ganancia_tipo = ?,
      ganancia_valor = ?
     WHERE id = ?`,
    [nombre, fechaInicio || null, fechaFin || null, nota || null, tipo || 'resort', divisa || 'USD', Number(edadMinimaPago) || 0, gananciaTipo, gananciaValor, viajeId]
  );

  const [despuesRows] = await pool.query(CAMPOS_VIAJE, [viajeId]);
  const antes = normalizarViaje(antesRows[0]);
  const despues = normalizarViaje(despuesRows[0]);
  const ETIQUETAS = {
    nombre: 'nombre', fecha_inicio: 'inicio', fecha_fin: 'fin', nota: 'nota', tipo: 'tipo', divisa: 'divisa',
    edad_minima_pago: 'edad mínima', ganancia_tipo: 'ganancia', ganancia_valor: 'valor ganancia',
  };
  const cambios = Object.keys(ETIQUETAS)
    .filter((k) => String(antes[k] ?? '') !== String(despues[k] ?? ''))
    .map((k) => (k === 'nota' ? 'nota' : `${ETIQUETAS[k]}: ${antes[k] ?? '—'} → ${despues[k] ?? '—'}`));
  if (cambios.length) {
    registrarLog(req.usuario, 'editar', 'viaje', viajeId,
      `${req.usuario} editó el viaje "${antes.nombre}" (${cambios.join(', ')})`,
      { op: 'viaje.editar', viajeId, antes, despues });
  }

  // Si este viaje estaba enlazado a un "próximo viaje" sin fecha y ahora la tiene, se avisa a los interesados
  if (!antes.fecha_inicio && fechaInicio) avisarProximosDelViaje(viajeId, req.usuario);

  res.json({ id: viajeId, nombre, fechaInicio, fechaFin, nota, tipo, divisa, edadMinimaPago: Number(edadMinimaPago) || 0, gananciaTipo, gananciaValor });
});

// Cerrar / reabrir viaje
router.patch('/:id/estado', viajeEditable('crear_viajes', { permitirCerrado: true }), async (req, res) => {
  const viajeId = Number(req.params.id);
  const estado = req.body.estado === 'cerrado' ? 'cerrado' : 'activo';
  const cerradoAt = estado === 'cerrado' ? new Date() : null;

  const [antesRows] = await pool.query("SELECT nombre, COALESCE(estado, 'activo') AS estado, cerrado_at FROM viajes WHERE id = ?", [viajeId]);
  if (!antesRows[0]) return res.status(404).json({ error: 'Viaje no encontrado.' });

  const [result] = await pool.query(
    'UPDATE viajes SET estado = ?, cerrado_at = ? WHERE id = ?',
    [estado, cerradoAt, viajeId]
  );

  if (result.affectedRows === 0) {
    return res.status(404).json({ error: 'Viaje no encontrado.' });
  }

  if (antesRows[0].estado !== estado) {
    registrarLog(req.usuario, 'editar', 'viaje', viajeId,
      `${req.usuario} ${estado === 'cerrado' ? 'cerró' : 'reabrió'} el viaje "${antesRows[0].nombre}"`,
      { op: 'viaje.estado', viajeId, antes: antesRows[0].estado, despues: estado, cerradoAtAntes: antesRows[0].cerrado_at });
  }

  // Al cerrar, cada pasajero adulto recibe su enlace para dejar la reseña (pestaña "Reseñas" del viaje).
  // Si falla, el viaje queda cerrado igual y se pueden generar luego con "Generar enlaces faltantes".
  if (estado === 'cerrado') {
    await generarInvitaciones(viajeId, { usuario: req.usuario, auth: null }).catch((error) =>
      registrarError(error, { descripcion: `No se pudieron generar los enlaces de reseña del viaje ${viajeId}` }).catch(() => {}));
    // ...y a quien tenga correo en su ficha se le manda solo (sin esperar: puede tardar)
    enviarInvitacionesResena(viajeId).catch(() => {});
  }

  res.json({ id: viajeId, estado, cerradoAt: cerradoAt?.toISOString() ?? null });
});

// ← NUEVO: eliminar viaje
router.delete('/:id', viajeEditable('crear_viajes'), async (req, res) => {
  const viajeId = Number(req.params.id);
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    // Eliminar pagos de personas de habitaciones del viaje
    await connection.query(`
      DELETE p FROM pagos p
      JOIN personas pers ON p.persona_id = pers.id
      JOIN habitaciones h ON pers.habitacion_id = h.id
      WHERE h.viaje_id = ?
    `, [viajeId]);

    // Eliminar personas
    await connection.query(`
      DELETE pers FROM personas pers
      JOIN habitaciones h ON pers.habitacion_id = h.id
      WHERE h.viaje_id = ?
    `, [viajeId]);

    // Eliminar habitaciones
    await connection.query('DELETE FROM habitaciones WHERE viaje_id = ?', [viajeId]);

    // Eliminar viaje
    await connection.query('DELETE FROM viajes WHERE id = ?', [viajeId]);

    await connection.commit();
    registrarLog(req.usuario, 'eliminar', 'viaje', viajeId, `${req.usuario} eliminó el viaje ${viajeId}`);
    res.json({ ok: true });
  } catch (error) {
    await connection.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
});

// Solo admin: registra a cada persona lo que le falta por pagar (mes y fecha de hoy). Se puede deshacer.
router.post('/:id/autocompletar-pagos', requiereAdmin, async (req, res) => {
  try {
    res.json(await autocompletarPagos(pool, Number(req.params.id), req.usuario));
  } catch (error) {
    if (error instanceof ErrorAutocompletar) return res.status(error.status).json({ error: error.message });
    throw error;
  }
});

router.post('/default', requiereAdmin, async (req, res) => {
  const defaultNombre = 'Resort MamaTingo';
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [viajes] = await connection.query(
      `SELECT id, nombre, COALESCE(tipo,'resort') as tipo, COALESCE(divisa,'USD') as divisa,
       fecha_inicio AS fechaInicio, fecha_fin AS fechaFin, nota 
       FROM viajes WHERE nombre = ? LIMIT 1`,
      [defaultNombre]
    );

    let viaje;

    if (viajes.length > 0) {
      viaje = viajes[0];
    } else {
      const [result] = await connection.query(
        'INSERT INTO viajes (nombre, nota, tipo, divisa) VALUES (?, ?, ?, ?)',
        [defaultNombre, 'Viaje predeterminado para pagos existentes', 'resort', 'USD']
      );
      viaje = {
        id: result.insertId,
        nombre: defaultNombre,
        tipo: 'resort',
        divisa: 'USD',
        fechaInicio: null,
        fechaFin: null,
        nota: 'Viaje predeterminado para pagos existentes',
      };
    }

    await connection.query('UPDATE habitaciones SET viaje_id = ? WHERE viaje_id IS NULL', [viaje.id]);
    await connection.commit();
    registrarLog(req.usuario, 'crear', 'viaje', viaje.id, `${req.usuario} inicializó el viaje predeterminado "${viaje.nombre}"`);
    res.status(200).json(viaje);
  } catch (error) {
    await connection.rollback();
    res.status(500).json({ error: error.message });
  } finally {
    connection.release();
  }
});

// Generar token de compartir con expiración
router.post('/:id/compartir', viajeEditable('editar', { permitirCerrado: true }), async (req, res) => {
  const viajeId = Number(req.params.id);
  const { duracion } = req.body; // '1h', '7h', '24h', '7d', 'never'
  const tipo = req.body.tipo === 'pendientes' ? 'pendientes' : 'completo';

  try {
    // Calcular fecha de expiración
    let expiraCompartir = null;
    const ahora = new Date();
    
    switch (duracion) {
      case '1h':
        expiraCompartir = new Date(ahora.getTime() + 60 * 60 * 1000);
        break;
      case '7h':
        expiraCompartir = new Date(ahora.getTime() + 7 * 60 * 60 * 1000);
        break;
      case '24h':
        expiraCompartir = new Date(ahora.getTime() + 24 * 60 * 60 * 1000);
        break;
      case '7d':
        expiraCompartir = new Date(ahora.getTime() + 7 * 24 * 60 * 60 * 1000);
        break;
      case 'never':
      default:
        expiraCompartir = null;
        break;
    }
    
    // ✅ USAR crypto del import (NO require)
    const token = crypto.randomBytes(32).toString('hex');
    
    await pool.query(
      `UPDATE viajes
       SET token_compartir = ?,
           compartir_activo = 1,
           expira_compartir = ?,
           tipo_compartir = ?
       WHERE id = ?`,
      [token, expiraCompartir, tipo, viajeId]
    );
    
    const baseUrl = process.env.FRONTEND_URL || 'https://pagos.sadojtours.com';
    const linkCompartir = `${baseUrl}/viaje-compartido/${token}`;
    
    let expiracionTexto = 'Sin expiración';
    if (expiraCompartir) {
      expiracionTexto = new Intl.DateTimeFormat('es-DO', {
        dateStyle: 'full',
        timeStyle: 'short'
      }).format(expiraCompartir);
    }
    
    registrarLog(req.usuario, 'editar', 'viaje', viajeId, `${req.usuario} generó un link para compartir el viaje ${viajeId} (${tipo === 'pendientes' ? 'solo pendientes' : 'completo'})`);

    res.json({
      ok: true,
      token,
      tipo,
      linkCompartir,
      expiraCompartir: expiraCompartir?.toISOString(),
      expiracionTexto,
      mensaje: 'Link generado correctamente'
    });
  } catch (error) {
    console.error('Error generando link:', error);
    res.status(500).json({ error: error.message });
  }
});

// Desactivar link de compartir
router.delete('/:id/compartir', viajeEditable('editar', { permitirCerrado: true }), async (req, res) => {
  const viajeId = Number(req.params.id);

  try {
    await pool.query('UPDATE viajes SET compartir_activo = 0 WHERE id = ?', [viajeId]);
    registrarLog(req.usuario, 'editar', 'viaje', viajeId, `${req.usuario} desactivó el enlace compartido del viaje ${viajeId}`);
    res.json({ ok: true });
  } catch (error) {
    console.error('Error desactivando link:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;