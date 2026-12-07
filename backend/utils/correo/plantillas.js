// Plantillas de correo de SADOJ Tours & Travels.
// HTML con tablas y estilos en línea (lo único que respetan Gmail, Outlook y Apple Mail),
// con los colores de la página: selva #2E3A2B, mango #D69A3A, lino #F1EFE8.
// Todo texto que viene del cliente pasa por esc(). Cada plantilla devuelve { asunto, html, texto }.

const C = {
  selva: '#2E3A2B', mango: '#D69A3A', lino: '#F1EFE8', linoClaro: '#FBFAF6', linea: '#DCD7CA',
  suave: '#5E6457', musgo: '#66704A', rojo: '#8A2F25', verde: '#2F6B3A',
};
const FUENTE = "'Segoe UI', Helvetica, Arial, sans-serif";

export const esc = (v) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const SIMBOLO = { USD: 'US$', DOP: 'RD$', EUR: '€' };
export const dinero = (n, divisa = 'DOP') =>
  `${SIMBOLO[divisa] || `${divisa} `}${Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

const aFecha = (f) => {
  if (!f) return null;
  const d = f instanceof Date ? f : new Date(String(f).length <= 10 ? `${f}T12:00:00` : f);
  return Number.isNaN(d.getTime()) ? null : d;
};
export const fecha = (f, conAnio = true) => {
  const d = aFecha(f);
  return d ? d.toLocaleDateString('es-DO', { day: 'numeric', month: 'long', ...(conAnio ? { year: 'numeric' } : {}) }) : '';
};
const fechaHora = (f) => {
  const d = aFecha(f);
  return d ? d.toLocaleString('es-DO', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }) : '';
};
const rango = (a, b) => (a && b ? `${fecha(a, false)} al ${fecha(b)}` : fecha(a) || 'Fecha por confirmar');
const primerNombre = (n) => esc(String(n || '').trim().split(/\s+/)[0] || 'viajero');

// ── Piezas ──

const boton = (texto, url, color = C.mango, colorTexto = C.selva) => `
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 6px"><tr>
    <td style="border-radius:999px;background:${color}">
      <a href="${esc(url)}" target="_blank" style="display:inline-block;padding:14px 28px;font:700 15px ${FUENTE};color:${colorTexto};text-decoration:none;border-radius:999px">${esc(texto)} &rarr;</a>
    </td></tr></table>`;

const parrafo = (html) => `<p style="margin:0 0 14px;font:400 16px/1.6 ${FUENTE};color:${C.selva}">${html}</p>`;

/** Tabla de datos: [[etiqueta, valor(html)], ...] — los vacíos se omiten. */
const datos = (filas) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;border:1px solid ${C.linea};border-radius:14px;background:${C.linoClaro}">
    ${filas.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v], i) => `
    <tr>
      <td style="padding:12px 16px;${i ? `border-top:1px solid ${C.linea};` : ''}font:400 14px ${FUENTE};color:${C.suave};width:42%;vertical-align:top">${esc(k)}</td>
      <td style="padding:12px 16px;${i ? `border-top:1px solid ${C.linea};` : ''}font:600 14px ${FUENTE};color:${C.selva};text-align:right;vertical-align:top">${v}</td>
    </tr>`).join('')}
  </table>`;

/** Recuadro del código de reserva, como el boleto de la página. */
const boleto = (codigo, etiqueta = 'Código de reserva', color = C.mango) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 8px"><tr>
    <td style="background:${C.selva};border-radius:16px;padding:18px 22px;border-left:8px solid ${color}">
      <div style="font:600 11px ${FUENTE};letter-spacing:.14em;text-transform:uppercase;color:#C9CDBE">${esc(etiqueta)}</div>
      <div style="font:800 26px ${FUENTE};letter-spacing:.06em;color:#FFFFFF;margin-top:4px">${esc(codigo)}</div>
    </td></tr></table>`;

/** Etiqueta de estado (pastilla de color). */
const estado = (texto, fondo, color) =>
  `<span style="display:inline-block;padding:5px 12px;border-radius:999px;background:${fondo};color:${color};font:700 12px ${FUENTE};letter-spacing:.04em;text-transform:uppercase">${esc(texto)}</span>`;

const pasos = (lista) => `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px">
    ${lista.map((p, i) => `<tr>
      <td style="width:34px;vertical-align:top;padding:6px 0">
        <div style="width:26px;height:26px;border-radius:50%;background:${C.mango};color:${C.selva};font:700 13px/26px ${FUENTE};text-align:center">${i + 1}</div>
      </td>
      <td style="padding:8px 0 8px 6px;font:400 15px/1.5 ${FUENTE};color:${C.selva}">${p}</td>
    </tr>`).join('')}
  </table>`;

const cita = (html) => `<div style="margin:16px 0;padding:14px 18px;border-left:4px solid ${C.mango};background:${C.linoClaro};border-radius:0 12px 12px 0;font:italic 400 15px/1.6 ${FUENTE};color:${C.suave}">${html}</div>`;

const listaPasajeros = (pasajeros = []) => pasajeros.map((p) =>
  `${esc(p.nombre)}${p.esNino ? ` <span style="color:${C.suave};font-weight:400">(niño, ${esc(p.edad)} años)</span>` : ''}`).join('<br>');

/** Marco común: encabezado verde con logo, tarjeta, pie con contacto. */
const marco = ({ preencabezado, titulo, contenido, empresa = {}, interno = false }) => {
  const e = { nombre: 'SADOJ Tours & Travels', ...empresa };
  const contacto = [
    e.whatsapp && `<a href="${esc(e.waUrl)}" style="color:${C.mango};text-decoration:none">WhatsApp ${esc(e.whatsappTexto || e.whatsapp)}</a>`,
    e.correo && `<a href="mailto:${esc(e.correo)}" style="color:${C.mango};text-decoration:none">${esc(e.correo)}</a>`,
    e.instagram && `<a href="${esc(e.instagram)}" style="color:${C.mango};text-decoration:none">Instagram</a>`,
  ].filter(Boolean).join(' &nbsp;·&nbsp; ');
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><title>${esc(titulo)}</title></head>
<body style="margin:0;padding:0;background:${C.lino}">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preencabezado)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.lino}"><tr><td align="center" style="padding:28px 14px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px">
      <tr><td style="background:${C.selva};border-radius:22px 22px 0 0;padding:26px 32px;text-align:center">
        <img src="cid:logo@sadoj" width="150" alt="SADOJ Tours &amp; Travels" style="display:inline-block;width:150px;max-width:60%;height:auto;border:0">
        ${interno ? `<div style="margin-top:10px;font:700 11px ${FUENTE};letter-spacing:.16em;text-transform:uppercase;color:${C.mango}">Aviso interno del sistema</div>` : ''}
      </td></tr>
      <tr><td style="height:6px;background:${C.mango};font-size:0;line-height:0">&nbsp;</td></tr>
      <tr><td style="background:#FFFFFF;padding:34px 32px 30px;border-radius:0 0 22px 22px">
        <h1 style="margin:0 0 18px;font:800 26px/1.2 ${FUENTE};color:${C.selva}">${titulo}</h1>
        ${contenido}
      </td></tr>
      <tr><td style="padding:22px 20px 8px;text-align:center;font:400 13px/1.7 ${FUENTE};color:${C.suave}">
        ${contacto ? `${contacto}<br>` : ''}
        ${esc(e.nombre)}${e.direccion ? ` · ${esc(e.direccion)}` : ''} · República Dominicana<br>
        ${interno ? 'Este aviso lo envía el sistema de reservas.' : 'Recibes este correo porque hiciste una solicitud en nuestra página. Si tienes dudas, responde a este mensaje.'}
      </td></tr>
    </table>
  </td></tr></table>
</body></html>`;
};

/** Versión en texto plano a partir de líneas (para clientes de correo sin HTML y filtros de spam). */
const plano = (...lineas) => lineas.flat().filter((l) => l !== null && l !== undefined && l !== false).join('\n');

const filasReserva = (r) => [
  ['Viaje', esc(r.viaje)],
  ['Destino', esc(r.destino)],
  ['Fechas', esc(rango(r.fechaInicio, r.fechaFin))],
  ['Habitación', esc(`${r.tipoHabitacion || ''}${r.habitacion ? ` · Hab. ${r.habitacion}` : ''}`)],
  ['Pasajeros', listaPasajeros(r.pasajeros)],
];

// ═════════════════════════ Al cliente ═════════════════════════

export const reservaRecibida = (r, empresa) => ({
  asunto: `Recibimos tu reserva ${r.codigo} · ${r.viaje}`,
  html: marco({
    empresa, titulo: `¡Tu cupo está apartado, ${primerNombre(r.titular)}!`,
    preencabezado: `Reserva ${r.codigo}: tienes hasta ${fechaHora(r.holdHasta)} para separarla.`,
    contenido: `
      ${parrafo(`Recibimos tu solicitud para <b>${esc(r.viaje)}</b>. Te apartamos el cupo mientras confirmamos los detalles contigo.`)}
      ${boleto(r.codigo)}
      ${datos([...filasReserva(r), ['Total estimado', `<span style="font-size:17px">${dinero(r.total, r.divisa)}</span>`],
    ['Estado', estado('Pendiente', '#FBEFD9', '#8A5A14')]])}
      ${r.holdHasta ? cita(`Tu cupo queda apartado hasta el <b style="color:${C.selva}">${esc(fechaHora(r.holdHasta))}</b>. Si para entonces no se ha separado, se libera para otra persona.`) : ''}
      <h2 style="margin:24px 0 6px;font:700 18px ${FUENTE};color:${C.selva}">¿Qué sigue?</h2>
      ${pasos([
    'Te escribimos por WhatsApp para confirmar habitación y pasajeros.',
    'Separas tu cupo con el primer abono (transferencia o depósito) y nos subes el comprobante desde tu reserva.',
    'Te confirmamos por correo y pagas el resto en cuotas mensuales, a tu ritmo.',
  ])}
      ${boton('Ver mi reserva', r.enlace)}
      <p style="margin:6px 0 0;font:400 13px ${FUENTE};color:${C.suave}">Guarda este correo: el botón te lleva a tu reserva sin contraseña.</p>`,
  }),
  texto: plano(`¡Tu cupo está apartado, ${r.titular}!`, '', `Reserva: ${r.codigo}`, `Viaje: ${r.viaje}`,
    `Fechas: ${rango(r.fechaInicio, r.fechaFin)}`, `Habitación: ${r.tipoHabitacion}`,
    `Pasajeros: ${(r.pasajeros || []).map((p) => p.nombre).join(', ')}`, `Total estimado: ${dinero(r.total, r.divisa)}`,
    r.holdHasta && `Apartado hasta: ${fechaHora(r.holdHasta)}`, '', `Ver tu reserva: ${r.enlace}`),
});

export const reservaConfirmada = (r, empresa) => ({
  asunto: `¡Reserva confirmada! ${r.codigo} · ${r.viaje}`,
  html: marco({
    empresa, titulo: `¡Nos vamos de viaje, ${primerNombre(r.titular)}!`,
    preencabezado: `Tu reserva ${r.codigo} está confirmada${r.habitacion ? `: habitación ${r.habitacion}` : ''}.`,
    contenido: `
      ${parrafo(`Tu reserva para <b>${esc(r.viaje)}</b> quedó <b style="color:${C.verde}">confirmada</b>. Ya eres parte del grupo.`)}
      ${boleto(r.codigo, 'Reserva confirmada', '#5E9C5A')}
      ${datos([...filasReserva(r),
    ['Total del viaje', dinero(r.total, r.divisa)],
    r.pagado ? ['Pagado', `<span style="color:${C.verde}">${dinero(r.pagado, r.divisa)}</span>`] : ['Pagado', null],
    ['Pendiente', r.pendiente !== undefined && r.pendiente !== null ? `<span style="color:${r.pendiente > 0 ? C.rojo : C.verde}">${dinero(r.pendiente, r.divisa)}</span>` : null],
    ['Estado', estado('Confirmada', '#E1F0DC', C.verde)]])}
      ${parrafo('Puedes pagar lo pendiente en cuotas mensuales. Cada pago que hagas aparecerá en tu reserva, mes por mes.')}
      ${boton('Ver mi reserva y mis pagos', r.enlace)}`,
  }),
  texto: plano(`¡Tu reserva ${r.codigo} está confirmada!`, `Viaje: ${r.viaje}`, `Fechas: ${rango(r.fechaInicio, r.fechaFin)}`,
    r.habitacion && `Habitación: ${r.habitacion}`, `Total: ${dinero(r.total, r.divisa)}`,
    r.pagado && `Pagado: ${dinero(r.pagado, r.divisa)}`, '', `Ver tu reserva: ${r.enlace}`),
});

export const reservaRechazada = (r, empresa) => ({
  asunto: `Sobre tu reserva ${r.codigo} · ${r.viaje}`,
  html: marco({
    empresa, titulo: `No pudimos confirmar tu reserva`,
    preencabezado: `Lo sentimos, ${String(r.titular || '').split(' ')[0]}: la reserva ${r.codigo} no se pudo confirmar.`,
    contenido: `
      ${parrafo(`Hola ${primerNombre(r.titular)}, lamentamos decirte que tu reserva <b>${esc(r.codigo)}</b> para <b>${esc(r.viaje)}</b> no se pudo confirmar.`)}
      ${r.motivo ? cita(`<b style="color:${C.selva};font-style:normal">Motivo:</b> ${esc(r.motivo)}`) : ''}
      ${datos([['Viaje', esc(r.viaje)], ['Fechas', esc(rango(r.fechaInicio, r.fechaFin))], ['Estado', estado('No confirmada', '#F6DEDA', C.rojo)]])}
      ${parrafo('Si ya habías hecho algún pago, escríbenos y lo resolvemos contigo. También podemos buscarte otra fecha u otro destino.')}
      ${boton('Ver otros viajes', `${r.sitio}/viajes`)}`,
  }),
  texto: plano(`Tu reserva ${r.codigo} (${r.viaje}) no se pudo confirmar.`, r.motivo && `Motivo: ${r.motivo}`, '',
    `Otros viajes: ${r.sitio}/viajes`),
});

export const reservaCancelada = (r, empresa) => ({
  asunto: `Reserva cancelada ${r.codigo} · ${r.viaje}`,
  html: marco({
    empresa, titulo: 'Tu reserva fue cancelada',
    preencabezado: `La reserva ${r.codigo} quedó cancelada y el cupo se liberó.`,
    contenido: `
      ${parrafo(`Hola ${primerNombre(r.titular)}, tu reserva <b>${esc(r.codigo)}</b> para <b>${esc(r.viaje)}</b> quedó cancelada y el cupo se liberó.`)}
      ${datos([['Viaje', esc(r.viaje)], ['Fechas', esc(rango(r.fechaInicio, r.fechaFin))], ['Estado', estado('Cancelada', '#ECEAE3', C.suave)]])}
      ${parrafo('Si fue un error o quieres volver a reservar, escríbenos y te ayudamos.')}
      ${boton('Ver viajes disponibles', `${r.sitio}/viajes`)}`,
  }),
  texto: plano(`Tu reserva ${r.codigo} (${r.viaje}) fue cancelada.`, `Viajes disponibles: ${r.sitio}/viajes`),
});

export const reservaExpirada = (r, empresa) => ({
  asunto: `Tu pre-reserva ${r.codigo} venció`,
  html: marco({
    empresa, titulo: 'Se venció el plazo de tu pre-reserva',
    preencabezado: `El cupo de ${r.viaje} que te apartamos se liberó. Aún puedes reservar de nuevo.`,
    contenido: `
      ${parrafo(`Hola ${primerNombre(r.titular)}, el cupo que te apartamos para <b>${esc(r.viaje)}</b> (reserva <b>${esc(r.codigo)}</b>) se liberó porque no llegamos a separarlo a tiempo.`)}
      ${datos([['Viaje', esc(r.viaje)], ['Fechas', esc(rango(r.fechaInicio, r.fechaFin))], ['Estado', estado('Vencida', '#ECEAE3', C.suave)]])}
      ${parrafo('¿Todavía quieres ir? Si quedan cupos puedes reservar otra vez en un minuto, o escríbenos y te lo apartamos.')}
      ${boton('Reservar de nuevo', r.enlaceViaje || `${r.sitio}/viajes`)}`,
  }),
  texto: plano(`Tu pre-reserva ${r.codigo} para ${r.viaje} venció.`, `Reservar de nuevo: ${r.enlaceViaje || `${r.sitio}/viajes`}`),
});

export const comprobanteRecibido = (r, empresa) => ({
  asunto: `Recibimos tu comprobante · ${r.codigo}`,
  html: marco({
    empresa, titulo: '¡Recibimos tu comprobante!',
    preencabezado: `Lo revisamos y aplicamos tu pago a la reserva ${r.codigo}.`,
    contenido: `
      ${parrafo(`Gracias, ${primerNombre(r.titular)}. Recibimos el comprobante <b>${esc(r.archivo)}</b> para tu reserva <b>${esc(r.codigo)}</b>.`)}
      ${parrafo('Lo revisamos y aplicamos el pago en las próximas horas. Cuando quede registrado lo verás en tu reserva, en el mes que corresponde.')}
      ${datos([['Reserva', esc(r.codigo)], ['Viaje', esc(r.viaje)], ['Estado del pago', estado('En revisión', '#FBEFD9', '#8A5A14')]])}
      ${boton('Ver mi reserva', r.enlace)}`,
  }),
  texto: plano(`Recibimos tu comprobante para la reserva ${r.codigo}. Lo revisamos y aplicamos el pago pronto.`, `Tu reserva: ${r.enlace}`),
});

export const contactoRecibido = (m, empresa) => ({
  asunto: 'Recibimos tu mensaje · SADOJ Tours & Travels',
  html: marco({
    empresa, titulo: `¡Gracias por escribirnos, ${primerNombre(m.nombre)}!`,
    preencabezado: 'Te respondemos por WhatsApp o por este correo muy pronto.',
    contenido: `
      ${parrafo('Recibimos tu mensaje y te respondemos lo antes posible, normalmente el mismo día, por WhatsApp o por este correo.')}
      ${m.motivo ? datos([['Asunto', esc(m.motivo)], ['WhatsApp', esc(m.whatsapp)]]) : ''}
      ${cita(esc(m.mensaje).replace(/\n/g, '<br>'))}
      ${parrafo('Mientras tanto, puedes mirar los viajes que tenemos abiertos.')}
      ${boton('Ver viajes', `${m.sitio}/viajes`)}`,
  }),
  texto: plano(`Gracias por escribirnos, ${m.nombre}. Te respondemos pronto.`, '', 'Tu mensaje:', m.mensaje),
});

const TIPO_VUELO = { ida: 'Solo ida', ida_vuelta: 'Ida y vuelta', multidestino: 'Multidestino' };
const CLASE = { economica: 'Económica', premium: 'Premium', ejecutiva: 'Ejecutiva', primera: 'Primera' };
const filasVuelo = (q) => [
  ['Ruta', `${esc(q.origen)} &rarr; ${esc(q.destino)}`], ['Tipo', esc(TIPO_VUELO[q.tipoViaje] || q.tipoViaje)],
  ['Salida', esc(fecha(q.fechaSalida))], ['Regreso', q.fechaRegreso ? esc(fecha(q.fechaRegreso)) : null],
  ['Pasajeros', esc(`${q.adultos} adulto(s)${q.ninos ? `, ${q.ninos} niño(s)` : ''}`)], ['Clase', esc(CLASE[q.clase] || q.clase)],
];

export const cotizacionRecibida = (q, empresa) => ({
  asunto: `Tu cotización de vuelo ${q.origen} → ${q.destino}`,
  html: marco({
    empresa, titulo: `Estamos buscando tu vuelo, ${primerNombre(q.nombre)}`,
    preencabezado: `${q.origen} → ${q.destino}: te enviamos las mejores opciones por WhatsApp.`,
    contenido: `
      ${parrafo('Recibimos tu solicitud. Comparamos tarifas y te enviamos las mejores opciones por WhatsApp o por este correo.')}
      ${datos(filasVuelo(q))}
      ${q.nota ? cita(esc(q.nota)) : ''}
      ${boton('Ver la página', q.sitio)}`,
  }),
  texto: plano(`Recibimos tu cotización de vuelo ${q.origen} → ${q.destino} (salida ${fecha(q.fechaSalida)}). Te escribimos pronto.`),
});

/** Después del viaje: pedir la opinión. Cada estrella ya abre el formulario con esa calificación. */
export const invitacionResena = (x, empresa) => {
  const estrellas = [1, 2, 3, 4, 5].map((n) => `
    <td style="padding:0 3px"><a href="${esc(`${x.url}?c=${n}`)}" target="_blank" title="${n} estrella${n > 1 ? 's' : ''}"
      style="display:inline-block;width:46px;height:46px;border-radius:12px;background:${C.linoClaro};border:1px solid ${C.linea};font:400 28px/46px ${FUENTE};color:${C.mango};text-align:center;text-decoration:none">&#9733;</a></td>`).join('');
  return {
    asunto: `${primerNombre(x.nombre)}, ¿cómo te fue en ${x.viaje}?`,
    html: marco({
      empresa, titulo: `¿Cómo te fue, ${primerNombre(x.nombre)}?`,
      preencabezado: `Cuéntanos tu experiencia en ${x.viaje}: te toma un minuto y ayuda a otros viajeros.`,
      contenido: `
        ${parrafo(`Gracias por viajar con nosotros a <b>${esc(x.viaje)}</b>. Nos encantaría saber cómo la pasaste: tu opinión nos ayuda a mejorar y a que otras familias se animen a viajar.`)}
        <p style="margin:22px 0 10px;font:600 14px ${FUENTE};color:${C.suave};text-align:center">Toca una estrella para empezar</p>
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto"><tr>${estrellas}</tr></table>
        <div style="text-align:center">${boton('Dejar mi opinión', x.url).replace('margin:26px 0 6px', 'margin:26px auto 6px')}</div>
        ${parrafo(`<span style="font-size:13px;color:${C.suave}">Si quieres, agrega una foto del viaje. Este enlace es solo para ti y vence el ${esc(fecha(x.expira))}.</span>`)}`,
    }),
    texto: plano(`¿Cómo te fue en ${x.viaje}, ${x.nombre}?`, 'Déjanos tu opinión aquí (te toma un minuto):', x.url),
  };
};

/** Se apuntó a un próximo viaje sin fecha: confirmación de que le avisaremos. */
export const interesRegistrado = (x, empresa) => ({
  asunto: `Te avisaremos cuando ${x.viaje} tenga fecha`,
  html: marco({
    empresa, titulo: `¡Anotado${x.nombre ? `, ${primerNombre(x.nombre)}` : ''}!`,
    preencabezado: `Serás de los primeros en saber cuándo sale ${x.viaje}.`,
    contenido: `
      ${parrafo(`Te anotamos en la lista de <b>${esc(x.viaje)}</b>. En cuanto tenga fecha te escribimos a este correo, antes de abrirlo al público, para que separes tu cupo primero.`)}
      ${datos([['Viaje', esc(x.viaje)], ['Destino', esc(x.destino)], ['Época aproximada', esc([x.cuando, x.anio].filter(Boolean).join(' '))],
    ['Precio estimado', esc(x.precioEstimado)], ['Estado', estado('Sin fecha todavía', '#FBEFD9', '#8A5A14')]])}
      ${parrafo('Mientras tanto, mira los viajes que ya tienen fecha.')}
      ${boton('Ver viajes disponibles', `${x.sitio}/viajes`)}`,
  }),
  texto: plano(`Te anotamos en la lista de ${x.viaje}. Te escribimos en cuanto tenga fecha.`, `Viajes disponibles: ${x.sitio}/viajes`),
});

/** El viaje que esperaba ya tiene fecha. */
export const proximoConFecha = (x, empresa) => ({
  asunto: `¡${x.viaje} ya tiene fecha! 🎉`,
  html: marco({
    empresa, titulo: `¡${esc(x.viaje)} ya tiene fecha!`,
    preencabezado: `Sale el ${fecha(x.fechaInicio)}. Separa tu cupo antes de que se llene.`,
    contenido: `
      ${parrafo(`Hola${x.nombre ? ` ${primerNombre(x.nombre)}` : ''}, te habías anotado para que te avisáramos: <b>${esc(x.viaje)}</b> ya está programado.`)}
      ${boleto(rango(x.fechaInicio, x.fechaFin), 'Fecha de salida')}
      ${datos([['Viaje', esc(x.viaje)], ['Destino', esc(x.destino)], ['Salida', esc(fecha(x.fechaInicio))], ['Regreso', x.fechaFin ? esc(fecha(x.fechaFin)) : null]])}
      ${parrafo('Los cupos son limitados y te avisamos primero a ti. Puedes separar con un abono y pagar el resto en cuotas mensuales.')}
      ${boton(x.tieneFicha ? 'Ver el viaje y reservar' : 'Reservar mi cupo', x.enlace)}`,
  }),
  texto: plano(`¡${x.viaje} ya tiene fecha! Sale el ${fecha(x.fechaInicio)}.`, `Reserva aquí: ${x.enlace}`),
});

// ═════════════════════════ Avisos internos (a info@) ═════════════════════════

const enlaceWa = (n) => `https://wa.me/${String(n || '').replace(/\D/g, '').replace(/^(\d{10})$/, '1$1')}`;
const contactoCliente = (x) => [
  ['Nombre', esc(x.nombre || x.titular)],
  ['WhatsApp', x.whatsapp || x.telefono ? `<a href="${enlaceWa(x.whatsapp || x.telefono)}" style="color:${C.selva}">${esc(x.whatsapp || x.telefono)}</a>` : null],
  ['Correo', x.correo ? `<a href="mailto:${esc(x.correo)}" style="color:${C.selva}">${esc(x.correo)}</a>` : null],
];

export const avisoNuevaReserva = (r, empresa) => ({
  asunto: `🧳 Nueva reserva ${r.codigo} · ${r.titular} · ${r.viaje}`,
  html: marco({
    empresa, interno: true, titulo: 'Nueva reserva desde la página',
    preencabezado: `${r.titular} · ${r.viaje} · ${r.tipoHabitacion} · ${dinero(r.total, r.divisa)}`,
    contenido: `
      ${boleto(r.codigo)}
      ${datos([...contactoCliente(r), ['Documento', esc(r.documento)], ...filasReserva(r),
    ['Total estimado', dinero(r.total, r.divisa)], ['Apartado hasta', esc(fechaHora(r.holdHasta))]])}
      ${r.nota ? cita(`<b style="font-style:normal;color:${C.selva}">Nota del cliente:</b> ${esc(r.nota)}`) : ''}
      ${parrafo('Escríbele por WhatsApp para confirmar y conviértela en habitación desde <b>Reservas web</b> en el sistema.')}
      ${boton('Abrir en el sistema', r.panel, C.selva, '#FFFFFF')}`,
  }),
  texto: plano(`Nueva reserva ${r.codigo}`, `${r.titular} · ${r.telefono} · ${r.correo || 'sin correo'}`, `${r.viaje} · ${r.tipoHabitacion}`,
    `Total: ${dinero(r.total, r.divisa)}`, r.panel),
});

export const avisoComprobante = (r, empresa) => ({
  asunto: `📎 Comprobante subido · ${r.codigo} · ${r.titular}`,
  html: marco({
    empresa, interno: true, titulo: 'Un cliente subió un comprobante',
    preencabezado: `${r.titular} subió ${r.archivo} a la reserva ${r.codigo}.`,
    contenido: `
      ${datos([['Reserva', esc(r.codigo)], ...contactoCliente(r), ['Viaje', esc(r.viaje)], ['Archivo', esc(r.archivo)]])}
      ${parrafo('Revísalo y aplica el pago desde <b>Reservas web</b>.')}
      ${boton('Abrir en el sistema', r.panel, C.selva, '#FFFFFF')}`,
  }),
  texto: plano(`${r.titular} subió el comprobante ${r.archivo} a la reserva ${r.codigo}.`, r.panel),
});

export const avisoContacto = (m, empresa) => ({
  asunto: `✉️ Mensaje de contacto · ${m.nombre}${m.motivo ? ` · ${m.motivo}` : ''}`,
  html: marco({
    empresa, interno: true, titulo: 'Nuevo mensaje desde la página',
    preencabezado: `${m.nombre}: ${String(m.mensaje || '').slice(0, 90)}`,
    contenido: `
      ${datos([...contactoCliente(m), ['Asunto', esc(m.motivo)]])}
      ${cita(esc(m.mensaje).replace(/\n/g, '<br>'))}
      ${parrafo(m.correo ? 'Puedes responder directamente a este correo: le llega al cliente.' : 'El cliente no dejó correo: respóndele por WhatsApp.')}
      ${boton('Responder por WhatsApp', enlaceWa(m.whatsapp), C.selva, '#FFFFFF')}`,
  }),
  texto: plano(`Mensaje de ${m.nombre} (${m.whatsapp}${m.correo ? `, ${m.correo}` : ''})`, m.motivo, '', m.mensaje),
});

export const avisoCotizacion = (q, empresa) => ({
  asunto: `✈️ Cotización de vuelo · ${q.nombre} · ${q.origen} → ${q.destino}`,
  html: marco({
    empresa, interno: true, titulo: 'Nueva cotización de vuelo',
    preencabezado: `${q.nombre}: ${q.origen} → ${q.destino}, ${fecha(q.fechaSalida)}`,
    contenido: `
      ${datos([...contactoCliente(q), ...filasVuelo(q)])}
      ${q.nota ? cita(esc(q.nota)) : ''}
      ${boton('Responder por WhatsApp', enlaceWa(q.whatsapp), C.selva, '#FFFFFF')}`,
  }),
  texto: plano(`Cotización de ${q.nombre} (${q.whatsapp}): ${q.origen} → ${q.destino}, salida ${fecha(q.fechaSalida)}`),
});
