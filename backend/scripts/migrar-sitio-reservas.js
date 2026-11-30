// Migra las reservas viejas de la página (sitio_reservas) a reservas_web.
//
//   node scripts/migrar-sitio-reservas.js            → simulación: solo informa, no escribe nada
//   node scripts/migrar-sitio-reservas.js --aplicar  → migra
//
// - Empareja el viaje por sitio_reservas.viaje_id (id del sistema o slug), luego por nombre_viaje
//   (o el nombre_sistema de sitio_trip_content). Lo que no empareje NO se migra y sale en el informe.
// - Las viejas solo guardan cuántos adultos y niños: se crean pasajeros "Adulto 2", "Niño 1"… sin edad.
// - Quedan con origen = 'migrada': no cuentan para el cupo web (ya deberían estar cargadas a mano en el panel).
// - Es idempotente: cada fila vieja se recuerda por su id (origen_id) y no se migra dos veces.
// - Escribe el informe en scripts/salida/migracion-sitio-reservas-<fecha>.json.
import { mkdir, writeFile } from 'node:fs/promises';
import pool from '../db.js';
import { initDb } from '../db-init.js';
import { asegurarContador, generarCodigo, generarToken, horasHold } from '../utils/reservasWeb.js';

const APLICAR = process.argv.includes('--aplicar');

const ESTADOS = {
  pendiente: 'pendiente', nuevo: 'pendiente', nueva: 'pendiente',
  contactado: 'contactado', contactada: 'contactado', 'en proceso': 'contactado',
  confirmada: 'confirmada', confirmado: 'confirmada', aprobada: 'confirmada', aprobado: 'confirmada', pagada: 'confirmada',
  rechazada: 'rechazada', rechazado: 'rechazada',
  cancelada: 'cancelada', cancelado: 'cancelada',
  expirada: 'expirada', vencida: 'expirada',
};

const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

const main = async () => {
  await initDb();
  const [viajes] = await pool.query("SELECT id, nombre, slug, COALESCE(divisa, 'USD') AS divisa FROM viajes");
  const porId = new Map(viajes.map((v) => [String(v.id), v]));
  const porSlug = new Map(viajes.filter((v) => v.slug).map((v) => [v.slug, v]));
  const porNombre = new Map();
  for (const v of viajes) {
    const k = normalizar(v.nombre);
    porNombre.set(k, porNombre.has(k) ? null : v); // null = nombre repetido, no se puede decidir
  }
  const [contenido] = await pool.query('SELECT id_sistema, nombre_sistema FROM sitio_trip_content');
  const nombreSistema = new Map(contenido.map((c) => [String(c.id_sistema), c.nombre_sistema]));

  const [viejas] = await pool.query(`
    SELECT s.* FROM sitio_reservas s
    WHERE NOT EXISTS (SELECT 1 FROM reservas_web r WHERE r.origen_id = s.id)
    ORDER BY s.creado_en, s.id`);
  const horas = await horasHold();

  const informe = { fecha: new Date().toISOString(), aplicado: APLICAR, total: viejas.length, migradas: [], sinViaje: [], avisos: [] };

  for (const s of viejas) {
    const ref = String(s.viaje_id ?? '').trim();
    const viaje = porId.get(ref) || porSlug.get(ref)
      || porNombre.get(normalizar(s.nombre_viaje))
      || porNombre.get(normalizar(nombreSistema.get(ref)))
      || null;
    if (!viaje) {
      informe.sinViaje.push({ id: s.id, nombre: s.nombre, telefono: s.telefono, viajeId: s.viaje_id, nombreViaje: s.nombre_viaje, creadoEn: s.creado_en });
      continue;
    }

    let estado = ESTADOS[normalizar(s.estado)];
    if (!estado) {
      informe.avisos.push(`${s.id}: estado desconocido "${s.estado}", se migra como pendiente`);
      estado = 'pendiente';
    }
    const adultos = Math.max(1, Number(s.adultos) || 1);
    const ninos = Math.max(0, Number(s.ninos) || 0);
    const creado = s.creado_en ? new Date(s.creado_en) : new Date();
    const nota = [s.nota, s.fecha_preferida ? `Fecha preferida: ${s.fecha_preferida}` : null].filter(Boolean).join('\n') || null;
    const fila = { id: s.id, viaje: viaje.nombre, titular: s.nombre, estado, adultos, ninos };

    if (APLICAR) {
      const conn = await pool.getConnection();
      try {
        await asegurarContador(creado.getFullYear());
        await conn.beginTransaction();
        const codigo = await generarCodigo(conn, creado.getFullYear());
        const [r] = await conn.query(
          `INSERT INTO reservas_web (codigo, token_publico, viaje_id, titular_nombre, telefono, correo, nota_cliente, adultos, ninos,
             divisa, estado, hold_hasta, estado_por, estado_at, origen, origen_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? + INTERVAL ? HOUR, 'migracion', NOW(), 'migrada', ?, ?)`,
          [codigo, generarToken(), viaje.id, String(s.nombre).slice(0, 150), String(s.telefono).slice(0, 40), s.email || null, nota,
            adultos, ninos, viaje.divisa, estado, creado, horas, s.id, creado]);
        let pos = 1;
        const pasajeros = [{ nombre: s.nombre, esNino: 0 }];
        for (let i = 2; i <= adultos; i += 1) pasajeros.push({ nombre: `Adulto ${i}`, esNino: 0 });
        for (let i = 1; i <= ninos; i += 1) pasajeros.push({ nombre: `Niño ${i}`, esNino: 1 });
        for (const p of pasajeros) {
          await conn.query('INSERT INTO reservas_web_pasajeros (reserva_id, nombre, edad, es_nino, posicion) VALUES (?, ?, NULL, ?, ?)',
            [r.insertId, String(p.nombre).slice(0, 150), p.esNino, pos]);
          pos += 1;
        }
        await conn.commit();
        fila.codigo = codigo;
      } catch (error) {
        await conn.rollback();
        informe.avisos.push(`${s.id}: no se pudo migrar (${error.message})`);
        continue;
      } finally {
        conn.release();
      }
    }
    informe.migradas.push(fila);
  }

  // Las pendientes viejas con el plazo vencido pasan a expiradas
  if (APLICAR) {
    const [r] = await pool.query(
      `UPDATE reservas_web SET estado = 'expirada', estado_por = 'migracion', estado_at = NOW()
       WHERE origen = 'migrada' AND estado IN ('pendiente', 'contactado') AND hold_hasta < NOW()`);
    informe.expiradasAlMigrar = r.affectedRows;
  }

  await mkdir(new URL('./salida/', import.meta.url), { recursive: true });
  const archivo = new URL(`./salida/migracion-sitio-reservas-${informe.fecha.slice(0, 19).replace(/[:T]/g, '-')}.json`, import.meta.url);
  await writeFile(archivo, JSON.stringify(informe, null, 2));

  console.log(APLICAR ? '— Migración aplicada —' : '— Simulación (nada se escribió; usa --aplicar para migrar) —');
  console.log(`Reservas viejas por migrar: ${informe.total}`);
  console.log(`${APLICAR ? 'Migradas' : 'Se migrarían'}: ${informe.migradas.length}`);
  console.log(`Sin viaje que empareje (no se migran): ${informe.sinViaje.length}`);
  for (const s of informe.sinViaje) {
    console.log(`  · ${s.id} · ${s.nombre} · ${s.telefono} · viaje_id="${s.viajeId ?? ''}" · nombre_viaje="${s.nombreViaje ?? ''}"`);
  }
  for (const a of informe.avisos) console.log(`  ! ${a}`);
  if (APLICAR) console.log(`Pendientes viejas que quedaron expiradas: ${informe.expiradasAlMigrar}`);
  console.log(`Informe: ${archivo.pathname}`);
};

main()
  .catch((error) => { console.error(error); process.exitCode = 1; })
  .finally(() => pool.end());
