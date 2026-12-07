// Configuración de la lista/editor de lugares turísticos (recurso /api/sitio/destinos). La usa LugaresView.

export const TIPOS_LUGAR = [
  ['playa', 'Playa o isla'], ['montana', 'Montaña o parque'], ['rio', 'Río o cascada'],
  ['resort', 'Resort / todo incluido'], ['ciudad', 'Ciudad y cultura'], ['internacional', 'Internacional'],
];
const nombreTipo = (v) => TIPOS_LUGAR.find(([t]) => t === v)?.[1] || v;

export const LUGARES = {
  recurso: 'destinos',
  nombre: 'Lugar',
  nuevo: 'Nuevo lugar',
  ayudaVacio: 'Agrega los lugares donde hacen tours o hay resorts: salen en la página aunque no haya una salida programada.',
  vacio: () => ({
    nombre: '', slug: '', tipo: 'playa', provincia: '', resumen: '', descripcion: '', queHacer: [], fotos: [],
    palabras: '', mejorEpoca: '', distancia: '', orden: 0, destacado: false, publicado: false,
  }),
  resumen: (d) => ({
    titulo: d.nombre || 'Sin nombre',
    sub: [nombreTipo(d.tipo), d.provincia].filter(Boolean).join(' · '),
    foto: d.fotos?.[0]?.url || null,
    destacado: d.destacado,
  }),
  publicado: (d) => d.publicado,
  alternar: 'publicado',
  buscar: (d) => `${d.nombre} ${d.provincia} ${d.palabras} ${d.resumen}`,
  chips: TIPOS_LUGAR.map(([v, label]) => [v, label.split(' ')[0]]),
  chip: (d) => d.tipo,
  contadores: [
    { id: 'todos', label: 'Lugares', prueba: () => true },
    { id: 'publicados', label: 'Publicados', prueba: (d) => d.publicado },
    { id: 'borradores', label: 'Borradores', prueba: (d) => !d.publicado },
    { id: 'sinfoto', label: 'Sin foto', prueba: (d) => !d.fotos?.length },
    { id: 'destacados', label: 'En el inicio', prueba: (d) => d.destacado },
  ],
  campos: [
    { id: 'nombre', label: 'Nombre', max: 150, ancho: 'medio', placeholder: 'Isla Saona' },
    { id: 'tipo', label: 'Tipo de lugar', tipo: 'select', opciones: TIPOS_LUGAR, ancho: 'medio' },
    { id: 'provincia', label: 'Provincia o región', max: 80, ancho: 'medio', placeholder: 'La Altagracia' },
    { id: 'distancia', label: 'Distancia', max: 80, ancho: 'medio', placeholder: 'Aprox. 2 h desde Santo Domingo' },
    { id: 'resumen', label: 'Resumen', max: 300, contador: true, ayuda: 'Una o dos líneas. Sale en la tarjeta del lugar.' },
    { id: 'descripcion', label: 'Descripción', tipo: 'textarea', max: 5000, ayuda: 'Deja una línea en blanco entre párrafos.' },
    { id: 'queHacer', label: 'Qué hacer', tipo: 'lineas', placeholder: 'Paseo en catamarán\nPiscina natural\nSnorkel', ayuda: 'Una actividad por línea.' },
    { id: 'fotos', label: 'Fotos', tipo: 'fotos', uso: 'destino', ayuda: 'La primera es la portada. Usa las flechas para ordenarlas.' },
    {
      id: 'palabras', label: 'Palabras para enlazar viajes', max: 255, placeholder: 'Saona, Bayahibe',
      ayuda: 'Separadas por coma. Los viajes publicados cuyo nombre o destino tenga alguna de estas palabras salen en la ficha del lugar.',
    },
    { id: 'mejorEpoca', label: 'Mejor época', max: 120, ancho: 'medio', placeholder: 'Todo el año' },
    { id: 'slug', label: 'Dirección (slug)', max: 100, ancho: 'medio', placeholder: 'isla-saona', ayuda: 'Vacío = se crea del nombre.' },
    { id: 'orden', label: 'Orden', tipo: 'numero', ancho: 'medio', ayuda: 'Los de número más bajo salen primero.' },
    { id: 'destacado', label: 'Destacado en el inicio', tipo: 'bool' },
    { id: 'publicado', label: 'Visible en la página', tipo: 'bool', ayuda: 'Para publicar tiene que tener al menos una foto y el resumen.' },
  ],
};
