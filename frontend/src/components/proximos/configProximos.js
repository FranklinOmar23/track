// Configuración de la lista/editor de próximos viajes sin fecha (recurso /api/sitio/proximos). La usa ProximosView.
import Interesados from './Interesados';

export const TIPOS_PROXIMO = [
  ['playa', 'Playa o isla'], ['montana', 'Montaña o parque'], ['rio', 'Río o cascada'],
  ['resort', 'Resort / todo incluido'], ['internacional', 'Internacional'],
];
const nombreTipo = (v) => TIPOS_PROXIMO.find(([t]) => t === v)?.[1] || v;
const fechaCorta = (f) => (f ? new Date(`${f}T12:00:00`).toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export const PROXIMOS = {
  recurso: 'proximos',
  nombre: 'Próximo viaje',
  nuevo: 'Nuevo próximo viaje',
  ayudaVacio: 'Agrega los viajes que vienen aunque todavía no tengan fecha: la gente marca «Me interesa» y le avisamos por correo cuando salga.',
  vacio: () => ({
    nombre: '', slug: '', tipo: 'resort', destino: '', anio: new Date().getFullYear() + 1, cuando: '', resumen: '', descripcion: '',
    precioEstimado: '', fotos: [], viajeId: null, fechaInicio: '', fechaFin: '', orden: 0, publicado: false,
  }),
  resumen: (d) => ({
    titulo: d.nombre || 'Sin nombre',
    sub: [
      nombreTipo(d.tipo),
      [d.cuando, d.anio].filter(Boolean).join(' '),
      d.destino,
      d.conFecha ? `Con fecha${d.fechaInicio ? `: ${fechaCorta(d.fechaInicio)}` : ''}` : 'Sin fecha',
      `${d.interesados || 0} interesado${d.interesados === 1 ? '' : 's'}${d.pendientes ? ` (${d.pendientes} sin avisar)` : ''}`,
    ].filter(Boolean).join(' · '),
    foto: d.fotos?.[0]?.url || null,
  }),
  publicado: (d) => d.publicado,
  alternar: 'publicado',
  buscar: (d) => `${d.nombre} ${d.destino} ${d.cuando} ${d.anio} ${d.resumen}`,
  chips: TIPOS_PROXIMO.map(([v, label]) => [v, label.split(' ')[0]]),
  chip: (d) => d.tipo,
  contadores: [
    { id: 'todos', label: 'Próximos', prueba: () => true },
    { id: 'publicados', label: 'Publicados', prueba: (d) => d.publicado },
    { id: 'sinfecha', label: 'Sin fecha', prueba: (d) => !d.conFecha },
    { id: 'interes', label: 'Con interesados', prueba: (d) => d.interesados > 0 },
    { id: 'pendientes', label: 'Por avisar', prueba: (d) => d.conFecha && d.pendientes > 0 },
  ],
  campos: [
    { id: 'nombre', label: 'Nombre del viaje', max: 150, ancho: 'medio', placeholder: 'Semana Santa en Samaná' },
    { id: 'tipo', label: 'Tipo de viaje', tipo: 'select', opciones: TIPOS_PROXIMO, ancho: 'medio' },
    { id: 'destino', label: 'Destino', max: 150, ancho: 'medio', placeholder: 'Samaná · Las Terrenas' },
    { id: 'precioEstimado', label: 'Precio estimado', max: 80, ancho: 'medio', placeholder: 'Desde RD$12,500', ayuda: 'Opcional. Texto libre.' },
    { id: 'anio', label: 'Año', tipo: 'numero', ancho: 'medio' },
    { id: 'cuando', label: 'Época aproximada', max: 80, ancho: 'medio', placeholder: 'Semana Santa, Marzo, Verano…' },
    { id: 'resumen', label: 'Resumen', max: 300, contador: true, ayuda: 'Una o dos líneas. Sale en la tarjeta.' },
    { id: 'descripcion', label: 'Descripción', tipo: 'textarea', max: 5000, ayuda: 'Opcional: qué incluye, qué se hará…' },
    { id: 'fotos', label: 'Fotos', tipo: 'fotos', uso: 'sitio', ayuda: 'La primera es la portada.' },
    {
      id: 'fechaInicio', label: 'Fecha de salida', tipo: 'fecha', ancho: 'medio',
      ayuda: 'Déjala vacía mientras no haya fecha. Al ponerla y guardar, se avisa por correo a los interesados.',
    },
    { id: 'fechaFin', label: 'Fecha de regreso', tipo: 'fecha', ancho: 'medio' },
    {
      id: 'viajeId', label: 'Viaje del sistema (cuando se programe)', tipo: 'viaje',
      ayuda: 'Opcional. Si lo enlazas, el correo lleva a la ficha del viaje en la página y, si ese viaje recibe fecha, también se avisa.',
    },
    { id: 'slug', label: 'Dirección (slug)', max: 100, ancho: 'medio', placeholder: 'semana-santa-samana', ayuda: 'Vacío = se crea del nombre.' },
    { id: 'orden', label: 'Orden', tipo: 'numero', ancho: 'medio', ayuda: 'Dentro del mismo año, los de número más bajo salen primero.' },
    { id: 'publicado', label: 'Visible en la página', tipo: 'bool', ayuda: 'Para publicar tiene que tener al menos una foto y el resumen.' },
  ],
  Extra: Interesados,
};
