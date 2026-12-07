// Manda una muestra de cada plantilla de correo a una dirección, con datos de ejemplo.
// Uso: node scripts/probar-correos.js correo@ejemplo.com
import 'dotenv/config';
import { enviarCorreo, sitioUrl } from '../utils/correo/enviar.js';
import { datosEmpresa } from '../utils/correo/avisos.js';
import * as P from '../utils/correo/plantillas.js';
import pool from '../db.js';

const para = process.argv[2];
if (!para) { console.error('Uso: node scripts/probar-correos.js correo@ejemplo.com'); process.exit(1); }

const sitio = sitioUrl();
const reserva = {
  codigo: 'SDJ-26-00123', titular: 'María Fernanda Rodríguez', telefono: '809-555-0123', correo: para, documento: '001-0000000-1',
  nota: 'Somos dos adultos y una niña. ¿La habitación puede ser cerca de la piscina?',
  viaje: 'Resort MamaTingo', destino: 'Marien · Puerto Plata', fechaInicio: '2026-12-11', fechaFin: '2026-12-13',
  tipoHabitacion: 'Doble', habitacion: null, total: 13850 * 2 + 4500, divisa: 'DOP', pagado: null, pendiente: null,
  holdHasta: new Date(Date.now() + 48 * 3600e3), motivo: null,
  pasajeros: [{ nombre: 'María Fernanda Rodríguez' }, { nombre: 'José Rodríguez' }, { nombre: 'Camila Rodríguez', edad: 8, esNino: true }],
  sitio, enlace: `${sitio}/reserva/SDJ-26-00123?t=ejemplo`, enlaceViaje: `${sitio}/viajes`, panel: `${sitio}`, archivo: 'transferencia-popular.jpg',
};
const mensaje = { nombre: 'Carlos Martínez', whatsapp: '829-555-0199', correo: para, motivo: 'Viaje a medida · Samaná',
  mensaje: 'Hola, queremos ir a Samaná en febrero, somos 6 personas.\n¿Tienen algo para un fin de semana?', sitio };
const cotizacion = { nombre: 'Ana Pérez', whatsapp: '849-555-0177', correo: para, tipoViaje: 'ida_vuelta', origen: 'Santo Domingo (SDQ)',
  destino: 'Madrid (MAD)', fechaSalida: '2027-03-10', fechaRegreso: '2027-03-24', adultos: 2, ninos: 1, clase: 'economica',
  nota: 'Preferimos vuelo directo.', sitio };

const empresa = await datosEmpresa();
const muestras = [
  ['Reserva recibida (cliente)', P.reservaRecibida(reserva, empresa)],
  ['Reserva confirmada (cliente)', P.reservaConfirmada({ ...reserva, habitacion: '14', pagado: 10000, pendiente: reserva.total - 10000 }, empresa)],
  ['Reserva rechazada (cliente)', P.reservaRechazada({ ...reserva, motivo: 'Ya no quedan habitaciones dobles para esa fecha.' }, empresa)],
  ['Reserva cancelada (cliente)', P.reservaCancelada(reserva, empresa)],
  ['Pre-reserva vencida (cliente)', P.reservaExpirada(reserva, empresa)],
  ['Comprobante recibido (cliente)', P.comprobanteRecibido(reserva, empresa)],
  ['Mensaje de contacto (cliente)', P.contactoRecibido(mensaje, empresa)],
  ['Cotización de vuelo (cliente)', P.cotizacionRecibida(cotizacion, empresa)],
  ['Invitación a dejar opinión (cliente)', P.invitacionResena({ nombre: 'María Fernanda Rodríguez', viaje: 'Resort Lotes', url: `${sitio}/r/zTUywSYogpqa`, expira: new Date(Date.now() + 30 * 864e5) }, empresa)],
  ['Nueva reserva (aviso interno)', P.avisoNuevaReserva(reserva, empresa)],
  ['Comprobante subido (aviso interno)', P.avisoComprobante(reserva, empresa)],
  ['Mensaje de contacto (aviso interno)', P.avisoContacto(mensaje, empresa)],
  ['Cotización de vuelo (aviso interno)', P.avisoCotizacion(cotizacion, empresa)],
];
for (const [nombre, c] of muestras) {
  const ok = await enviarCorreo({ para, ...c, asunto: `[Prueba] ${c.asunto}` });
  console.log(ok ? '✔' : '✘', nombre);
}
await pool.end();
process.exit(0);
