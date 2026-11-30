// Permisos que se pueden asignar a un usuario (deben coincidir con backend/utils/permisos.js)
export const PERMISOS_INFO = [
  { clave: 'editar', titulo: 'Editar', descripcion: 'Habitaciones, personas y datos del viaje' },
  { clave: 'pagos', titulo: 'Registrar pagos', descripcion: 'Crear, editar y borrar pagos' },
  { clave: 'crear_viajes', titulo: 'Gestionar viajes', descripcion: 'Crear, cerrar y eliminar viajes' },
  { clave: 'reportes', titulo: 'Ver reportes', descripcion: 'Reportes, gráficas y exportar' },
  { clave: 'actividad', titulo: 'Ver actividad', descripcion: 'Registro de actividad y deshacer' },
  { clave: 'clientes', titulo: 'Ver clientes', descripcion: 'Fichas, teléfonos y viajes de cada cliente' },
  { clave: 'clientes_editar', titulo: 'Editar clientes', descripcion: 'Crear fichas y enlazar personas' },
  { clave: 'reservas_web', titulo: 'Reservas web', descripcion: 'Ver, contactar, rechazar y convertir reservas de la página' },
  { clave: 'sitio_web', titulo: 'Reseñas y sitio web', descripcion: 'Pedir y moderar reseñas, y editar el contenido del sitio' },
];
