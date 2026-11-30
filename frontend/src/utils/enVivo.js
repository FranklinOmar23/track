// Actualización en vivo: avisa a las pantallas cuando otra persona (u otra pestaña) guardó cambios.
// HabitacionesContext consulta el servidor y llama a emitirCambiosRemotos; cada pantalla que
// carga sus propios datos (cuenta, penalidades, dashboard…) se suscribe con useAlCambiarRemoto.
import { useEffect, useRef } from 'react';

// Id de esta pestaña: el servidor lo usa para no avisarnos de nuestros propios cambios
export const ID_PESTANA = (() => {
  try {
    const guardado = sessionStorage.getItem('rmt_pestana');
    if (guardado) return guardado;
    const nuevo = (crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`).slice(0, 36);
    sessionStorage.setItem('rmt_pestana', nuevo);
    return nuevo;
  } catch {
    return `${Date.now()}-${Math.random()}`.slice(0, 36);
  }
})();

const oyentes = new Set();

export const emitirCambiosRemotos = (detalle) => oyentes.forEach((fn) => fn(detalle));

/** Ejecuta `fn` cada vez que llegan cambios de otra persona. */
export const useAlCambiarRemoto = (fn) => {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    const oyente = (d) => ref.current?.(d);
    oyentes.add(oyente);
    return () => { oyentes.delete(oyente); };
  }, []);
};

// Reservas nuevas desde la página: <AvisoReservaNueva /> las muestra y el menú refresca su contador.
const oyentesReservas = new Set();

export const emitirReservasNuevas = (reservas) => oyentesReservas.forEach((fn) => fn(reservas));

export const escucharReservasNuevas = (fn) => {
  oyentesReservas.add(fn);
  return () => oyentesReservas.delete(fn);
};

// Cambios en reservas web (de otra persona, de la página, de la tarea que las vence o de esta misma pestaña):
// solo la bandeja y el contador del menú los escuchan, el resto de pantallas no recarga.
const oyentesCambioReservas = new Set();

export const avisarCambioReservas = () => oyentesCambioReservas.forEach((fn) => fn());

/** Ejecuta `fn` cada vez que cambian las reservas web. */
export const useAlCambiarReservas = (fn) => {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    const oyente = () => ref.current?.();
    oyentesCambioReservas.add(oyente);
    return () => { oyentesCambioReservas.delete(oyente); };
  }, []);
};

// Reseñas (llega una nueva desde la página u otra persona modera): la vista de Reseñas y su contador del menú.
const oyentesCambioResenas = new Set();

export const avisarCambioResenas = () => oyentesCambioResenas.forEach((fn) => fn());

export const useAlCambiarResenas = (fn) => {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    const oyente = () => ref.current?.();
    oyentesCambioResenas.add(oyente);
    return () => { oyentesCambioResenas.delete(oyente); };
  }, []);
};

// Cotizaciones de vuelo y mensajes de contacto (llegan de la página u otra persona los atiende).
const oyentesCambioSolicitudes = new Set();

export const avisarCambioSolicitudes = () => oyentesCambioSolicitudes.forEach((fn) => fn());

export const useAlCambiarSolicitudes = (fn) => {
  const ref = useRef(fn);
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    const oyente = () => ref.current?.();
    oyentesCambioSolicitudes.add(oyente);
    return () => { oyentesCambioSolicitudes.delete(oyente); };
  }, []);
};
