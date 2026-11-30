import './setup.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pool from '../db.js';
import {
  guardarGeneral, obtenerGeneral, guardarNosotros, sitioPublico,
  faq, listarFaq, paginas, paginaPublica, listarPaginas, galeria, listarGaleria, albumPublico, rutas, listarRutas,
  crearCotizacion, atenderCotizacion, listarCotizaciones, contadoresCotizaciones,
  crearMensaje, atenderMensaje, pendientesWeb,
} from '../utils/sitio.js';
import { prepararBase, cerrarBase, deshacer, ADMIN } from './helpers.js';

before(prepararBase);
after(cerrarBase);

const U = 'PRUEBA';
const FOTO = '/api/public/archivos/1';

test('datos generales y Nosotros: guardar, ver en público y deshacer', async () => {
  const g = await guardarGeneral({ nombre: 'SADOJ Tours', whatsapp: '809-555-0142', redes: { instagram: 'https://instagram.com/sadoj' } }, U);
  assert.equal(g.nombre, 'SADOJ Tours');
  assert.equal(g.redes.instagram, 'https://instagram.com/sadoj');
  assert.equal(g.redes.facebook, null);

  const g2 = await guardarGeneral({ ...g, nombre: 'SADOJ' }, U);
  await deshacer(g2.logId);
  assert.equal((await obtenerGeneral()).nombre, 'SADOJ Tours');

  const n = await guardarNosotros({
    historiaTitulo: 'Nuestra historia', historiaParrafo1: 'Empezamos en 2015.', foto: FOTO,
    stats: [{ valor: '+5,000', etiqueta: 'viajeros' }], equipo: [{ nombre: 'Ana', cargo: 'Ventas' }],
  }, U);
  assert.equal(n.stats.length, 1);
  const publico = await sitioPublico();
  assert.equal(publico.general.nombre, 'SADOJ Tours');
  assert.equal(publico.nosotros.historiaTitulo, 'Nuestra historia');
  assert.equal(publico.nosotros.actualizadoPor, undefined);
});

test('preguntas frecuentes: CRUD, solo publicadas en público, y deshacer el borrado', async () => {
  const a = await faq.crear({ pregunta: '¿Cómo pago?', respuesta: 'Por transferencia.', orden: 2 }, U);
  const b = await faq.crear({ pregunta: '¿Hay reembolso?', respuesta: 'Ver la política.', orden: 1, publicado: false }, U);
  const publicas = await listarFaq({}, { publico: true });
  assert.deepEqual(publicas.data.data.map((f) => f.id), [a.id]);
  assert.equal((await listarFaq({ publicado: '0' })).data.data[0].id, b.id);

  const borrado = await faq.eliminar(a.id, U);
  await deshacer(borrado.logId);
  assert.equal((await faq.obtener(a.id)).pregunta, '¿Cómo pago?');
});

test('páginas: las base vienen sin publicar, no se publican vacías, slug único', async () => {
  const base = await listarPaginas({ slug: 'politica-cancelacion' });
  const pagina = base.data.data[0];
  assert.equal(pagina.publicado, false);
  await assert.rejects(paginas.actualizar(pagina.id, { publicado: true }, U), { status: 400 });
  await paginas.actualizar(pagina.id, { contenido: '# Cancelación\nHasta 15 días antes.', publicado: true }, U);
  assert.match((await paginaPublica('politica-cancelacion')).contenido, /15 días/);
  await assert.rejects(paginas.crear({ slug: 'politica-cancelacion', titulo: 'Otra' }, U), { status: 409 });
  await assert.rejects(paginaPublica('terminos'), { status: 404 });
});

test('galería y rutas: publicación y validaciones', async () => {
  await assert.rejects(galeria.crear({ nombre: 'Samaná', publicado: true }, U), { status: 400 });
  await assert.rejects(galeria.crear({ nombre: 'Samaná', fotos: [{ url: 'https://otro.com/x.jpg' }] }, U), { status: 400 });
  const album = await galeria.crear({ nombre: 'Samaná 2026', fecha: '2026-03-01', fotos: [{ url: FOTO, descripcion: 'Playa' }], publicado: true }, U);
  assert.equal(typeof album.id, 'string');
  assert.equal((await albumPublico(album.id)).fotos[0].descripcion, 'Playa');
  assert.equal((await listarGaleria({}, { publico: true })).data.data.length, 1);

  const ruta = await rutas.crear({ origen: 'Santo Domingo (SDQ)', destino: 'Miami (MIA)', precioUsd: 289 }, U);
  await rutas.actualizar(ruta.id, { activo: false }, U);
  assert.equal((await listarRutas({}, { publico: true })).data.data.length, 0);
});

test('cotización de vuelo y contacto: entran pendientes, se atienden, se deshacen y cuentan en pendientes', async () => {
  const c = await crearCotizacion({
    tipoViaje: 'ida_vuelta', origen: 'SDQ', destino: 'MIA', fechaSalida: '2099-02-01', fechaRegreso: '2099-02-10',
    adultos: 2, ninos: 1, clase: 'economica', nombre: 'Ana Pérez', whatsapp: '809-555-0142', correo: 'ana@correo.com',
  }, { ip: '10.0.0.1' });
  await crearMensaje({ nombre: 'Luis Gómez', whatsapp: '8095550000', motivo: 'Grupos', mensaje: 'Somos 20 personas.' }, { ip: '10.0.0.1' });

  let p = await pendientesWeb(ADMIN);
  assert.equal(p.cotizacionesVuelo, 1);
  assert.equal(p.mensajesContacto, 1);

  const atendida = await atenderCotizacion(c.id, { estado: 'cotizada', precioCotizado: 640, notaInterna: 'Con JetBlue' }, U);
  assert.equal(atendida.estado, 'cotizada');
  assert.equal(atendida.precioCotizado, 640);
  assert.equal(atendida.divisa, 'USD');
  assert.equal((await contadoresCotizaciones()).cotizada, 1);
  assert.equal((await listarCotizaciones({ estado: 'cotizada', destino: 'MI' })).data.data.length, 1);
  await assert.rejects(listarCotizaciones({ estado: 'otro' }), { status: 400 });

  await deshacer(atendida.logId);
  const [[fila]] = await pool.query('SELECT estado, precio_cotizado FROM sitio_flight_quotes WHERE id = ?', [c.id]);
  assert.equal(fila.estado, 'pendiente');
  assert.equal(fila.precio_cotizado, null);

  const [[m]] = await pool.query('SELECT id FROM sitio_contact_messages LIMIT 1');
  await atenderMensaje(m.id, { estado: 'respondido' }, U);
  p = await pendientesWeb(ADMIN);
  assert.equal(p.mensajesContacto, 0);
});

test('límite de solicitudes por IP', async () => {
  const datos = { nombre: 'Spam Bot', whatsapp: '8095551111', mensaje: 'Hola hola hola' };
  for (let i = 0; i < 5; i += 1) await crearMensaje(datos, { ip: '10.9.9.9' });
  await assert.rejects(crearMensaje(datos, { ip: '10.9.9.9' }), { status: 429 });
});
