// Secciones de la ficha web del viaje: título, resumen corto para la lista y cuándo están "listas".
// Las reglas de publicar viven en el backend (utils/paginaWeb.js → requisitosPublicar); aquí solo se guía.

const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const tarifasActivas = (f) => f.tarifas.filter((t) => t.activa && Number(t.precioAdulto) > 0);

export const SECCIONES = [
  {
    id: 'contenido',
    titulo: 'Contenido',
    ayuda: 'Lo que verá el cliente en la ficha del viaje.',
    resumen: () => 'Textos, destino y etiqueta',
    lista: (f) => !!(f.contenido.resumenCorto.trim() && f.contenido.descripcionLarga.trim() && f.contenido.destino.trim()),
  },
  {
    id: 'fotos',
    titulo: 'Fotos',
    ayuda: 'La portada sale en la lista de viajes; la galería, dentro de la ficha.',
    resumen: (f) => (f.fotos.portada ? `Portada + ${f.fotos.galeria.length} en galería` : 'Falta la portada'),
    lista: (f) => !!f.fotos.portada,
  },
  {
    id: 'itinerario',
    titulo: 'Itinerario',
    ayuda: 'Qué se hace cada día del viaje.',
    resumen: (f) => (f.itinerario.length ? plural(f.itinerario.length, 'día', 'días') : 'Sin días'),
    lista: (f) => f.itinerario.some((d) => d.titulo.trim()),
  },
  {
    id: 'incluye',
    titulo: 'Incluye y amenidades',
    ayuda: 'Lo que incluye el precio, lo que no, y las amenidades del hotel.',
    resumen: (f) => plural(f.incluye.length + f.noIncluye.length + f.amenidades.length, 'elemento', 'elementos'),
    lista: (f) => f.incluye.length > 0,
  },
  {
    id: 'tarifas',
    titulo: 'Tarifas',
    ayuda: 'Precio por persona de cada tipo de habitación. Al convertir una reserva, la habitación se crea con estos precios.',
    resumen: (f) => plural(tarifasActivas(f).length, 'tipo activo', 'tipos activos'),
    lista: (f) => tarifasActivas(f).length > 0,
  },
  {
    id: 'cupos',
    titulo: 'Cupos y plan de pago',
    ayuda: 'Cuántas personas se pueden reservar por la web y cómo se paga.',
    resumen: (f, libres) => (Number(f.cupo) > 0 ? `${libres ?? f.cupo} cupos web libres` : 'Sin cupos web'),
    lista: (f) => Number(f.cupo) > 0,
  },
  {
    id: 'seo',
    titulo: 'SEO',
    ayuda: 'Cómo aparece el viaje en Google y al compartir el enlace. Si lo dejas vacío se usan el nombre y el resumen.',
    resumen: () => 'Título y descripción',
    lista: (f) => !!(f.seo.titulo.trim() && f.seo.descripcion.trim()),
  },
];

/** Lo que se envía al guardar (sin los datos calculados que trae el GET). */
export const aGuardar = (f) => ({
  publicado: f.publicado,
  destacado: f.destacado,
  contenido: f.contenido,
  fotos: f.fotos,
  itinerario: f.itinerario,
  incluye: f.incluye,
  noIncluye: f.noIncluye,
  amenidades: f.amenidades,
  tarifas: tarifasAGuardar(f.tarifas),
  cupo: f.cupo === '' || f.cupo === null ? null : Number(f.cupo),
  reservasHasta: f.reservasHasta || null,
  planPago: { ...f.planPago, inicial: f.planPago.inicial === '' || f.planPago.inicial === null ? null : Number(f.planPago.inicial) },
  seo: f.seo,
});

const TIPOS = [
  { tipo: 'Single', maxAdultos: 1 },
  { tipo: 'Doble', maxAdultos: 2 },
  { tipo: 'Triple', maxAdultos: 3 },
];

/** Respuesta del GET → formulario (las 3 tarifas siempre presentes; montos como texto para los inputs). */
export const aFormulario = (d) => ({
  publicado: d.publicado,
  destacado: d.destacado,
  contenido: { ...d.contenido },
  fotos: { portada: d.fotos.portada, galeria: [...d.fotos.galeria] },
  itinerario: d.itinerario.map((x) => ({ ...x })),
  incluye: [...d.incluye],
  noIncluye: [...d.noIncluye],
  amenidades: [...d.amenidades],
  tarifas: TIPOS.map(({ tipo, maxAdultos }) => {
    const t = d.tarifas.find((x) => x.tipoHabitacion === tipo);
    return t
      ? { tipoHabitacion: tipo, activa: t.activa, precioAdulto: String(t.precioAdulto), precioNino: String(t.precioNino), maxAdultos: String(t.maxAdultos), maxNinos: String(t.maxNinos) }
      : { tipoHabitacion: tipo, activa: false, precioAdulto: '', precioNino: '', maxAdultos: String(maxAdultos), maxNinos: '0' };
  }),
  cupo: d.cupo === null ? '' : String(d.cupo),
  reservasHasta: d.reservasHasta || '',
  planPago: {
    inicial: d.planPago.inicial === null ? '' : String(d.planPago.inicial),
    fechaLimite: d.planPago.fechaLimite || '',
    descripcion: d.planPago.descripcion || '',
  },
  seo: { ...d.seo },
});

/** Tarifas para enviar: las que nunca se llenaron no se guardan. */
export const tarifasAGuardar = (tarifas) => tarifas
  .filter((t) => t.activa || t.precioAdulto !== '')
  .map((t) => ({
    tipoHabitacion: t.tipoHabitacion,
    activa: t.activa,
    precioAdulto: t.precioAdulto === '' ? 0 : Number(t.precioAdulto),
    precioNino: t.precioNino === '' ? 0 : Number(t.precioNino),
    maxAdultos: Number(t.maxAdultos),
    maxNinos: Number(t.maxNinos),
  }));
