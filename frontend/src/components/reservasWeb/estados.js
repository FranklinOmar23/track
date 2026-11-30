// Estados de una reserva web: etiqueta, color del punto y clases de la píldora.
export const ESTADOS = [
  { id: 'pendiente', label: 'Pendiente', punto: '#c2410c', pildora: 'bg-orange-50 text-orange-800 border-orange-200' },
  { id: 'contactado', label: 'Contactado', punto: '#1d4ed8', pildora: 'bg-blue-50 text-blue-800 border-blue-200' },
  { id: 'confirmada', label: 'Confirmada', punto: '#047857', pildora: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { id: 'rechazada', label: 'Rechazada', punto: '#b91c1c', pildora: 'bg-red-50 text-red-800 border-red-200' },
  { id: 'cancelada', label: 'Cancelada', punto: '#475569', pildora: 'bg-slate-100 text-slate-700 border-slate-200' },
  { id: 'expirada', label: 'Expirada', punto: '#7c3aed', pildora: 'bg-violet-50 text-violet-800 border-violet-200' },
];

export const ESTADO = Object.fromEntries(ESTADOS.map((e) => [e.id, e]));

/** "vence en 31 h" / "vence en 25 min". */
export const textoVence = (minutos) => {
  if (minutos === null || minutos === undefined) return '';
  if (minutos <= 0) return 'venció';
  if (minutos < 60) return `vence en ${minutos} min`;
  return `vence en ${Math.floor(minutos / 60)} h`;
};

/** "Doble · 2 adultos · 1 niño". */
export const textoHabitacion = (r) => [
  r.tipoHabitacion,
  `${r.adultos} ${r.adultos === 1 ? 'adulto' : 'adultos'}`,
  r.ninos ? `${r.ninos} ${r.ninos === 1 ? 'niño' : 'niños'}` : null,
].filter(Boolean).join(' · ');

/** "hace 1 min" para lo reciente; "24 nov · 3:12 p. m." después. */
export const textoLlegada = (fecha) => {
  if (!fecha) return '';
  const d = new Date(fecha);
  const minutos = Math.round((Date.now() - d.getTime()) / 60000);
  if (minutos < 1) return 'ahora';
  if (minutos < 60) return `hace ${minutos} min`;
  const dia = d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short' }).replace('.', '');
  const hoyMenos7 = Date.now() - 7 * 24 * 3600 * 1000;
  if (d.getTime() < hoyMenos7) return dia;
  return `${dia} · ${d.toLocaleTimeString('es-DO', { hour: 'numeric', minute: '2-digit' })}`;
};

export const MOTIVOS_RECHAZO = [
  'No hay salida desde su ciudad',
  'No quedan habitaciones de ese tipo',
  'Datos incompletos o incorrectos',
  'El cliente ya no está interesado',
  'Reserva duplicada',
  'Otro motivo',
];
