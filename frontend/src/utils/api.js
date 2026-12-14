import { ID_PESTANA } from './enVivo';

const API_BASE = import.meta.env.VITE_API_URL?.trim().replace(/\/+$/g, '') || '';
const TOKEN_KEY = 'rmt_token';

const normalizeApiPath = (path) => {
  const cleanedPath = `/${path}`.replace(/^\/+/g, '/');
  return API_BASE.endsWith('/api') && cleanedPath.startsWith('/api')
    ? cleanedPath.replace(/^\/api/, '') || '/'
    : cleanedPath;
};

const request = async (path, options = {}) => {
  const token = localStorage.getItem(TOKEN_KEY);
  const baseUrl = API_BASE || window.location.origin;
  const url = `${baseUrl.replace(/\/+$|\s+/g, '')}${normalizeApiPath(path)}`;

  const response = await fetch(url, {
    mode: 'cors',
    headers: {
      'Content-Type': 'application/json',
      'X-Cliente': ID_PESTANA,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...options,
  });

  if (!response.ok) {
    if (response.status === 401 && path !== '/api/auth/login') {
      localStorage.removeItem(TOKEN_KEY);
      window.location.href = '/login';
    }
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || response.statusText || 'Error de red');
  }

  return response.json();
};

// ─── AUTENTICACIÓN ──────────────────────────────────────────────────────────
export const login = (username, password) =>
  request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

/** Registro de actividad con filtros: { tipo, usuario, q, limit, offset } → { logs, total, usuarios } */
export const fetchLogs = (filtros = {}) => {
  const params = new URLSearchParams(
    Object.entries(filtros).filter(([, v]) => v !== undefined && v !== null && v !== '')
  );
  const query = params.toString();
  return request(`/api/logs${query ? `?${query}` : ''}`);
};

export const deshacerAccion = (logId) =>
  request(`/api/logs/${logId}/deshacer`, { method: 'POST' });

/** Solo admin: registra a cada persona lo que le falta por pagar → { pagos, total } */
export const autocompletarPagos = (viajeId) =>
  request(`/api/viajes/${viajeId}/autocompletar-pagos`, { method: 'POST' });

export const fetchHabitaciones = (viajeId) => {
  const query = viajeId ? `?viajeId=${viajeId}` : '';
  return request(`/api/habitaciones${query}`);
};

export const crearHabitacion = (habitacion) =>
  request('/api/habitaciones', {
    method: 'POST',
    body: JSON.stringify(habitacion),
  });

export const editarHabitacion = (id, datos) =>
  request(`/api/habitaciones/${id}`, {
    method: 'PUT',
    body: JSON.stringify(datos),
  });

export const eliminarHabitacion = (id) =>
  request(`/api/habitaciones/${id}`, {
    method: 'DELETE',
  });

export const actualizarNota = (id, nota) =>
  request(`/api/habitaciones/${id}/nota`, {
    method: 'PUT',
    body: JSON.stringify({ nota }),
  });

export const actualizarEtiqueta = (habId, etiqueta) =>
  request(`/api/habitaciones/${habId}/etiqueta`, {
    method: 'PUT',
    body: JSON.stringify({ etiqueta }),
  });

export const marcarRevision = (habId, enRevision, nota) =>
  request(`/api/habitaciones/${habId}/revision`, {
    method: 'PUT',
    body: JSON.stringify({ enRevision, nota }),
  });

export const registrarPago = (personaId, pago) =>
  request(`/api/personas/${personaId}/pagos`, {
    method: 'POST',
    body: JSON.stringify(pago),
  });

export const moverPersona = (personaId, destinoHabitacionId) =>
  request('/api/movimientos', {
    method: 'POST',
    body: JSON.stringify({ personaId, destinoHabitacionId }),
  });

export const actualizarPago = (personaId, pagoId, pago) =>
  request(`/api/personas/${personaId}/pagos/${pagoId}`, {
    method: 'PUT',
    body: JSON.stringify(pago),
  });

export const eliminarPago = (personaId, pagoId) =>
  request(`/api/personas/${personaId}/pagos/${pagoId}`, {
    method: 'DELETE',
  });

export const actualizarNombrePersona = (personaId, nombre) =>
  request(`/api/personas/${personaId}`, {
    method: 'PUT',
    body: JSON.stringify({ nombre }),
  });

export const agregarPersonaHabitacion = (habitacionId, persona) =>
  request(`/api/habitaciones/${habitacionId}/personas`, {
    method: 'POST',
    body: JSON.stringify(persona),
  });

export const actualizarGratisPersona = (personaId, esGratis) =>
  request(`/api/personas/${personaId}/gratis`, {
    method: 'PATCH',
    body: JSON.stringify({ esGratis }),
  });

export const actualizarStackPersona = (personaId, esStack) =>
  request(`/api/personas/${personaId}/stack`, {
    method: 'PATCH',
    body: JSON.stringify({ esStack }),
  });

export const eliminarPersona = (personaId) =>
  request(`/api/personas/${personaId}`, {
    method: 'DELETE',
  });

export const fetchViajes = () => request('/api/viajes');

export const crearViaje = (viaje) =>
  request('/api/viajes', {
    method: 'POST',
    body: JSON.stringify(viaje),
  });

export const editarViaje = (id, datos) =>
  request(`/api/viajes/${id}`, {
    method: 'PUT',
    body: JSON.stringify(datos),
  });

export const eliminarViaje = (id) =>
  request(`/api/viajes/${id}`, {
    method: 'DELETE',
  });

export const cambiarEstadoViaje = (id, estado) =>
  request(`/api/viajes/${id}/estado`, {
    method: 'PATCH',
    body: JSON.stringify({ estado }),
  });

export const fetchDashboardStats = () => request('/api/stats/dashboard');

export const fetchViajeBySlug = (slug, { conHabitaciones = false } = {}) =>
  request(`/api/stats/viaje/slug/${slug}${conHabitaciones ? '?habitaciones=1' : ''}`);

/** Guarda la habitación y todas sus personas en una sola petición (transacción en el servidor). */
export const guardarHabitacionCompleta = (id, datos) =>
  request(`/api/habitaciones/${id}/completa`, {
    method: 'PUT',
    body: JSON.stringify(datos),
  });

export const crearViajeConSlug = (viaje) =>
  request('/api/stats/viajes/with-slug', {
    method: 'POST',
    body: JSON.stringify(viaje),
  });

  // Generar link de compartir con duración
export const generarLinkCompartir = (viajeId, duracion = '7d', tipo = 'completo') =>
  request(`/api/viajes/${viajeId}/compartir`, {
    method: 'POST',
    body: JSON.stringify({ duracion, tipo }),
  });

// Desactivar link de compartir
export const desactivarLinkCompartir = (viajeId) =>
  request(`/api/viajes/${viajeId}/compartir`, {
    method: 'DELETE',
  });

  export const fetchViajePublico = (token) =>
  request(`/api/viajes/publico/${token}`);

// ─── REPORTES ────────────────────────────────────────────────────────────────
export const fetchPagosPorMes = (viajeId) => {
  const query = viajeId ? `?viajeId=${viajeId}` : '';
  return request(`/api/stats/reportes/pagos-por-mes${query}`);
};

export const fetchReportePorEtiqueta = (viajeId) => {
  const query = viajeId ? `?viajeId=${viajeId}` : '';
  return request(`/api/stats/reportes/por-etiqueta${query}`);
};

export const fetchComparativaViajes = () =>
  request('/api/stats/reportes/comparativa-viajes');

export const fetchPagosMesViaje = () =>
  request('/api/stats/reportes/pagos-mes-viaje');
export const fetchReporteGanancias = () =>
  request('/api/stats/reportes/ganancias');

// ─── REPORTES EN TABLA ───────────────────────────────────────────────────────
const query = (params) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  return q.toString() ? `?${q}` : '';
};

/** Pagos con fecha de registro y quién lo registró. { viajeId, desde, hasta } */
export const fetchReportePagos = (params = {}) => request(`/api/stats/reportes/pagos${query(params)}`);

/** Movimientos de personas entre habitaciones. { viajeId } */
export const fetchReporteMovimientos = (params = {}) => request(`/api/stats/reportes/movimientos${query(params)}`);

// ─── USUARIOS Y PERMISOS ─────────────────────────────────────────────────────
/** Perfil del usuario actual: permisos y viajes asignados. */
export const fetchMe = () => request('/api/auth/me');

export const cambiarMiPassword = (actual, nueva) =>
  request('/api/auth/password', { method: 'PUT', body: JSON.stringify({ actual, nueva }) });

export const fetchUsuarios = () => request('/api/usuarios');

export const crearUsuario = (datos) =>
  request('/api/usuarios', { method: 'POST', body: JSON.stringify(datos) });

export const actualizarUsuario = (id, datos) =>
  request(`/api/usuarios/${id}`, { method: 'PUT', body: JSON.stringify(datos) });

export const restablecerPassword = (id, password) =>
  request(`/api/usuarios/${id}/password`, { method: 'PUT', body: JSON.stringify({ password }) });

export const cambiarTitular = (personaId) =>
  request(`/api/personas/${personaId}/titular`, { method: 'PATCH' });

// ─── TRANSFERENCIAS AL HOTEL ─────────────────────────────────────────────────
export const fetchTransferencias = (viajeId) => request(`/api/transferencias?viajeId=${viajeId}`);

export const crearTransferencia = (datos) =>
  request('/api/transferencias', { method: 'POST', body: JSON.stringify(datos) });

export const editarTransferencia = (id, datos) =>
  request(`/api/transferencias/${id}`, { method: 'PUT', body: JSON.stringify(datos) });

export const eliminarTransferencia = (id) =>
  request(`/api/transferencias/${id}`, { method: 'DELETE' });

export const guardarSaldoBanco = (viajeId, saldo) =>
  request('/api/transferencias/saldo-banco', { method: 'PUT', body: JSON.stringify({ viajeId, saldo }) });

// ─── CAMBIOS EN VIVO ─────────────────────────────────────────────────────────
export const fetchCambios = (desde) => request(`/api/cambios${desde === null || desde === undefined ? '' : `?desde=${desde}`}`);

// ─── PENALIDADES DEL HOTEL (por fuera de los montos del viaje) ───────────────
export const fetchPenalidades = (viajeId) => request(`/api/penalidades?viajeId=${viajeId}`);

export const fetchPersonasEliminadas = (viajeId) => request(`/api/penalidades/personas-eliminadas?viajeId=${viajeId}`);

export const crearPenalidad = (datos) =>
  request('/api/penalidades', { method: 'POST', body: JSON.stringify(datos) });

export const editarPenalidad = (id, datos) =>
  request(`/api/penalidades/${id}`, { method: 'PUT', body: JSON.stringify(datos) });

export const eliminarPenalidad = (id) =>
  request(`/api/penalidades/${id}`, { method: 'DELETE' });

// ─── COMPROBANTES (vouchers) ─────────────────────────────────────────────────
export const fetchComprobantes = (entidad, entidadId) =>
  request(`/api/comprobantes?entidad=${entidad}&entidadId=${entidadId}`);

export const subirComprobante = (datos) =>
  request('/api/comprobantes', { method: 'POST', body: JSON.stringify(datos) });

export const eliminarComprobante = (id) =>
  request(`/api/comprobantes/${id}`, { method: 'DELETE' });

/** Descarga el archivo de un comprobante (con la sesión) y devuelve un Blob. */
export const descargarComprobante = async (id) => {
  const token = localStorage.getItem(TOKEN_KEY);
  const baseUrl = (API_BASE || window.location.origin).replace(/\/+$|\s+/g, '');
  const response = await fetch(`${baseUrl}${normalizeApiPath(`/api/comprobantes/${id}`)}`, {
    mode: 'cors',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.error || 'No se pudo abrir el comprobante');
  }
  return response.blob();
};

// ─── CLIENTES ────────────────────────────────────────────────────────────────
/** Listado paginado. Filtros: { q, esFijo, conDeuda, sinViajarDias, mesNacimiento, page, limit, ... }
 *  → { data: { data: cliente[], isThereNextPage, page, limit } } */
export const fetchClientes = (params = {}) => request(`/api/clientes${query(params)}`);
/** Ficha con resumen y participaciones (viajes). */
export const fetchCliente = (id) => request(`/api/clientes/${id}`);
export const crearCliente = (datos) =>
  request('/api/clientes', { method: 'POST', body: JSON.stringify(datos) });
export const editarCliente = (id, datos) =>
  request(`/api/clientes/${id}`, { method: 'PUT', body: JSON.stringify(datos) });
export const eliminarCliente = (id) => request(`/api/clientes/${id}`, { method: 'DELETE' });
export const vincularPersonasCliente = (id, personaIds) =>
  request(`/api/clientes/${id}/vincular`, { method: 'POST', body: JSON.stringify({ personaIds }) });
export const desvincularPersonaCliente = (id, personaId) =>
  request(`/api/clientes/${id}/personas/${personaId}`, { method: 'DELETE' });
/** Grupos de personas sin cliente cuyo nombre se repite en varios viajes (paginado). */
export const fetchPosiblesClientes = (params = {}) => request(`/api/clientes/posibles${query(params)}`);
/** Crea clientes desde los viajes (adultos con nombre y apellido). `simular: true` solo cuenta. */
export const importarClientes = (simular = false) =>
  request('/api/clientes/importar', { method: 'POST', body: JSON.stringify({ simular }) });
/** Junta la ficha `otroId` con la `id` (sus viajes pasan a `id` y la otra se borra). */
export const unirClientes = (id, otroId) =>
  request(`/api/clientes/${id}/unir`, { method: 'POST', body: JSON.stringify({ otroId }) });

// ─── RESERVAS WEB (desde sadojtours.com) ─────────────────────────────────────
/** Listado paginado. Filtros: { q, estado, viajeId, fechaDesde, fechaHasta, page, limit, ...cualquier propiedad }
 *  → { data: { data: reserva[], isThereNextPage, page, limit } } */
export const fetchReservasWeb = (params = {}) => request(`/api/reservas-web${query(params)}`);
/** Cantidad por estado: { todas, pendiente, contactado, confirmada, rechazada, cancelada, expirada }. */
export const fetchContadoresReservas = (params = {}) => request(`/api/reservas-web/contadores${query(params)}`);
export const fetchReservaWeb = (id) => request(`/api/reservas-web/${id}`);
/** Clientes que coinciden con la reserva por documento o teléfono. */
export const fetchCoincidenciasReserva = (id) => request(`/api/reservas-web/${id}/coincidencias`);
/** { estado: 'contactado' | 'rechazada' | 'cancelada', motivo? } */
export const cambiarEstadoReserva = (id, datos) =>
  request(`/api/reservas-web/${id}/estado`, { method: 'PATCH', body: JSON.stringify(datos) });
/** { cliente, habitacion, personas?, titularIndex?, abono? } — ver backend/utils/reservasWeb.js */
export const convertirReservaWeb = (id, datos) =>
  request(`/api/reservas-web/${id}/convertir`, { method: 'POST', body: JSON.stringify(datos) });

// ─── PÁGINA WEB DEL VIAJE (ficha en sadojtours.com) ──────────────────────────
/** Ficha completa: { publicado, destacado, contenido, fotos, itinerario, incluye, noIncluye, amenidades, tarifas,
 *  cupo, reservasHasta, planPago, seo, disponibilidad, pendientes, faltanParaPublicar, actualizadoAt, urlPublica } */
export const fetchPaginaViaje = (viajeId) => request(`/api/viajes/${viajeId}/pagina`);
export const guardarPaginaViaje = (viajeId, datos) =>
  request(`/api/viajes/${viajeId}/pagina`, { method: 'PUT', body: JSON.stringify(datos) });
/** Sube una foto { nombre, mime, datos (base64) } → { id, url } */
export const subirFotoViaje = (viajeId, foto) =>
  request(`/api/viajes/${viajeId}/pagina/fotos`, { method: 'POST', body: JSON.stringify(foto) });

// ─── RESEÑAS ─────────────────────────────────────────────────────────────────
/** Listado paginado: { estado, destacada, viajeId, calificacion, page, limit, … } → { data: { data, isThereNextPage, page, limit } } */
export const fetchResenas = (params = {}) => request(`/api/resenas${query(params)}`);
/** { pendiente, aprobada, rechazada, destacada, promedio } */
export const fetchContadoresResenas = (params = {}) => request(`/api/resenas/contadores${query(params)}`);
/** { estado?: 'aprobada' | 'rechazada' | 'pendiente', destacada?: bool } → { id, estado, destacada, logId } */
export const moderarResena = (id, cambios) =>
  request(`/api/resenas/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) });
/** accion: 'enviada' | 'recordada' | 'agradecida' */
export const marcarInvitacionResena = (id, accion) =>
  request(`/api/resenas/invitaciones/${id}`, { method: 'PATCH', body: JSON.stringify({ accion }) });
/** Pestaña Reseñas del viaje: { viaje, resumen, pasajeros, diasVigencia } */
export const fetchResenasViaje = (viajeId) => request(`/api/viajes/${viajeId}/resenas`);
export const generarInvitacionesResena = (viajeId) =>
  request(`/api/viajes/${viajeId}/resenas/invitaciones`, { method: 'POST' });
/** Manda el enlace de reseña por correo a quienes tengan correo en su ficha → { enviados, fallidos, ...estado } */
export const regenerarEnlaceGrupoResena = (viajeId) =>
  request(`/api/viajes/${viajeId}/resenas/grupo`, { method: 'POST' });

export const enviarCorreosResena = (viajeId, reenviar = false) =>
  request(`/api/viajes/${viajeId}/resenas/correos`, { method: 'POST', body: JSON.stringify({ reenviar }) });
/** Manda el enlace de una persona; `correo` opcional si su ficha no tiene */
export const enviarCorreoResena = (viajeId, invitacionId, correo) =>
  request(`/api/viajes/${viajeId}/resenas/invitaciones/${invitacionId}/correo`, { method: 'POST', body: JSON.stringify({ correo }) });

// ─── SOLICITUDES DE LA PÁGINA (cotizaciones de vuelo y contacto) ─────────────
/** Listado paginado con filtros por cualquier propiedad + fechaDesde/fechaHasta → { data: { data, isThereNextPage, page, limit } } */
export const fetchCotizacionesVuelo = (params = {}) => request(`/api/cotizaciones-vuelo${query(params)}`);
/** { pendiente, contactado, cotizada, vendida, descartada } */
export const fetchContadoresCotizaciones = () => request('/api/cotizaciones-vuelo/contadores');
/** { estado?, precioCotizado?, divisa?, notaInterna? } → cotización + logId */
export const atenderCotizacionVuelo = (id, cambios) =>
  request(`/api/cotizaciones-vuelo/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) });
export const fetchMensajesContacto = (params = {}) => request(`/api/mensajes-contacto${query(params)}`);
/** { pendiente, leido, respondido, archivado } */
export const fetchContadoresMensajes = () => request('/api/mensajes-contacto/contadores');
/** { estado?, notaInterna? } → mensaje + logId */
export const atenderMensajeContacto = (id, cambios) =>
  request(`/api/mensajes-contacto/${id}`, { method: 'PATCH', body: JSON.stringify(cambios) });
/** { reservasWeb, cotizacionesVuelo, mensajesContacto, resenas, total } según permisos */
export const fetchPendientesWeb = () => request('/api/web/pendientes');

// ─── CONTENIDO DEL SITIO (sadojtours.com) ───────────────────────────────────
export const fetchSitioGeneral = () => request('/api/sitio/general');
export const guardarSitioGeneral = (datos) => request('/api/sitio/general', { method: 'PUT', body: JSON.stringify(datos) });
export const fetchSitioNosotros = () => request('/api/sitio/nosotros');
export const guardarSitioNosotros = (datos) => request('/api/sitio/nosotros', { method: 'PUT', body: JSON.stringify(datos) });
/** Sube una foto { nombre, mime, datos (base64), uso: 'galeria' | 'sitio' } → { id, url } */
export const subirFotoSitio = (foto) => request('/api/sitio/fotos', { method: 'POST', body: JSON.stringify(foto) });
/** CRUD de 'faq' | 'paginas' | 'galeria' | 'vuelos/rutas' */
export const sitioRecurso = (recurso) => ({
  listar: (params = {}) => request(`/api/sitio/${recurso}${query(params)}`),
  crear: (datos) => request(`/api/sitio/${recurso}`, { method: 'POST', body: JSON.stringify(datos) }),
  actualizar: (id, datos) => request(`/api/sitio/${recurso}/${id}`, { method: 'PUT', body: JSON.stringify(datos) }),
  eliminar: (id) => request(`/api/sitio/${recurso}/${id}`, { method: 'DELETE' }),
});

// ─── PRÓXIMOS VIAJES (sin fecha) ───────────────────────────────────────────
export const fetchInteresados = (proximoId) => request(`/api/sitio/proximos/${proximoId}/interesados`);
export const eliminarInteresado = (proximoId, id) =>
  request(`/api/sitio/proximos/${proximoId}/interesados/${id}`, { method: 'DELETE' });
/** Correo "ya tiene fecha" a los interesados que faltan (o a todos) → { enviados, fallidos } */
export const avisarInteresados = (proximoId, todos = false) =>
  request(`/api/sitio/proximos/${proximoId}/avisar`, { method: 'POST', body: JSON.stringify({ todos }) });

