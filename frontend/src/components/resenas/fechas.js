// Fechas en texto para las reseñas.

/** "hace 2 días", "hace 1 semana", "hace 3 h". */
export const haceTiempo = (fecha, corto = false) => {
  if (!fecha) return '';
  const min = Math.max(0, Math.round((Date.now() - new Date(fecha).getTime()) / 60000));
  if (min < 60) return corto ? `hace ${Math.max(1, min)} min` : `hace ${Math.max(1, min)} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  if (corto || d < 7) return `hace ${d} ${corto ? 'd' : d === 1 ? 'día' : 'días'}`;
  const s = Math.round(d / 7);
  if (d < 30) return `hace ${s} ${s === 1 ? 'semana' : 'semanas'}`;
  const m = Math.round(d / 30);
  return `hace ${m} ${m === 1 ? 'mes' : 'meses'}`;
};

/** "oct 2026" */
export const mesAnio = (fecha) => (fecha
  ? new Date(`${String(fecha).slice(0, 10)}T12:00:00`).toLocaleDateString('es-DO', { month: 'short', year: 'numeric' }).replace('.', '').replace(' de ', ' ')
  : '');
