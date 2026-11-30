import { useCallback, useEffect, useState } from 'react';
import { Plane, MessageSquare, Search, MessageCircle, Mail, Undo2 } from 'lucide-react';
import {
  fetchCotizacionesVuelo, fetchContadoresCotizaciones, atenderCotizacionVuelo,
  fetchMensajesContacto, fetchContadoresMensajes, atenderMensajeContacto, deshacerAccion,
} from '../../utils/api';
import { useAlCambiarSolicitudes, avisarCambioSolicitudes } from '../../utils/enVivo';
import { avisarError, avisarExito } from '../../utils/avisos';
import { formatCurrency } from '../../utils/formatters';
import { enlaceWhatsapp } from '../clientes/util';
import { haceTiempo } from '../resenas/fechas';
import { EsqueletoFilas } from '../common/Esqueleto';

const POR_PAGINA = 25;

const ESTADOS_COLOR = {
  pendiente: 'bg-orange-100 text-orange-800',
  contactado: 'bg-sky-100 text-sky-800',
  cotizada: 'bg-violet-100 text-violet-800',
  vendida: 'bg-emerald-100 text-emerald-800',
  descartada: 'bg-slate-100 text-slate-600',
  leido: 'bg-sky-100 text-sky-800',
  respondido: 'bg-emerald-100 text-emerald-800',
  archivado: 'bg-slate-100 text-slate-600',
};

const TIPOS = {
  cotizaciones: {
    titulo: 'Cotizaciones de vuelo',
    icono: Plane,
    listar: fetchCotizacionesVuelo,
    contadores: fetchContadoresCotizaciones,
    atender: atenderCotizacionVuelo,
    estados: [
      { id: 'pendiente', label: 'Pendientes' },
      { id: 'contactado', label: 'Contactados' },
      { id: 'cotizada', label: 'Cotizadas' },
      { id: 'vendida', label: 'Vendidas' },
      { id: 'descartada', label: 'Descartadas' },
    ],
  },
  mensajes: {
    titulo: 'Mensajes de contacto',
    icono: MessageSquare,
    listar: fetchMensajesContacto,
    contadores: fetchContadoresMensajes,
    atender: atenderMensajeContacto,
    estados: [
      { id: 'pendiente', label: 'Pendientes' },
      { id: 'leido', label: 'Leídos' },
      { id: 'respondido', label: 'Respondidos' },
      { id: 'archivado', label: 'Archivados' },
    ],
  },
};

const TIPO_VIAJE = { ida: 'Solo ida', ida_vuelta: 'Ida y vuelta', multidestino: 'Multidestino' };
const CLASE = { economica: 'Económica', premium: 'Premium', ejecutiva: 'Ejecutiva', primera: 'Primera' };

const fechaCorta = (iso) => {
  if (!iso) return '';
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('es-DO', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const PildoraSolicitud = ({ estado }) => (
  <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize ${ESTADOS_COLOR[estado] || 'bg-slate-100 text-slate-600'}`}>
    {estado}
  </span>
);

const resumenCotizacion = (c) =>
  `${c.origen} → ${c.destino} · ${fechaCorta(c.fechaSalida)}${c.fechaRegreso ? ` – ${fechaCorta(c.fechaRegreso)}` : ''}`;

/** Mensaje de WhatsApp ya escrito para responder. */
const textoWhatsapp = (tipo, s) => {
  const nombre = String(s.nombre || '').split(' ')[0];
  if (tipo === 'mensajes') return `Hola ${nombre}, gracias por escribirnos a Sadoj Tours. `;
  const pax = s.adultos + s.ninos;
  const precio = s.precioCotizado ? ` El precio es ${formatCurrency(s.precioCotizado, s.divisa || 'USD')} en total.` : '';
  return `Hola ${nombre}, te escribimos de Sadoj Tours por tu cotización de vuelo ${s.origen} → ${s.destino} `
    + `(${fechaCorta(s.fechaSalida)}${s.fechaRegreso ? ` al ${fechaCorta(s.fechaRegreso)}` : ''}, ${pax} pasajero${pax > 1 ? 's' : ''}).${precio}`;
};

/** Panel de la solicitud elegida: datos, WhatsApp, estado, precio y nota interna. */
const Detalle = ({ tipo, s, alGuardar, ultimoLog, setUltimoLog }) => {
  const def = TIPOS[tipo];
  const [estado, setEstado] = useState(s.estado);
  const [nota, setNota] = useState(s.notaInterna || '');
  const [precio, setPrecio] = useState(s.precioCotizado ?? '');
  const [divisa, setDivisa] = useState(s.divisa || 'USD');
  const [guardando, setGuardando] = useState(false);

  const guardar = async (cambiosExtra = {}) => {
    setGuardando(true);
    try {
      const cambios = { estado, notaInterna: nota, ...cambiosExtra };
      if (tipo === 'cotizaciones') Object.assign(cambios, { precioCotizado: precio === '' ? null : Number(precio), divisa }, cambiosExtra);
      const r = await def.atender(s.id, cambios);
      setUltimoLog(r.logId || null);
      if (r.logId) avisarExito('Guardado');
      alGuardar(r);
      avisarCambioSolicitudes();
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  const deshacer = async () => {
    setGuardando(true);
    try {
      await deshacerAccion(ultimoLog);
      setUltimoLog(null);
      avisarExito('Cambio deshecho');
      alGuardar(null);
      avisarCambioSolicitudes();
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  const whatsapp = enlaceWhatsapp(s.whatsapp, textoWhatsapp(tipo, s));
  const fila = (label, valor) => valor ? (
    <div className="flex justify-between gap-3 py-1.5 text-sm">
      <span className="text-slate-500">{label}</span>
      <span className="text-slate-900 font-medium text-right">{valor}</span>
    </div>
  ) : null;

  return (
    <div className="tarjeta p-5 space-y-4 lg:sticky lg:top-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-slate-900 truncate">{s.nombre}</p>
          <p className="text-xs text-slate-500">Llegó {haceTiempo(s.creadoEn)}</p>
        </div>
        <PildoraSolicitud estado={s.estado} />
      </div>

      <div className="flex flex-wrap gap-2">
        {whatsapp && (
          <a href={whatsapp} target="_blank" rel="noreferrer" className="btn btn-borde btn-sm text-emerald-700"
            onClick={() => { if (s.estado === 'pendiente') guardar({ estado: tipo === 'cotizaciones' ? 'contactado' : 'respondido' }); }}>
            <MessageCircle className="h-4 w-4" /> WhatsApp · {s.whatsapp}
          </a>
        )}
        {s.correo && (
          <a href={`mailto:${s.correo}`} className="btn btn-borde btn-sm"><Mail className="h-4 w-4" /> {s.correo}</a>
        )}
      </div>

      <div className="divide-y divide-slate-100 border-y border-slate-100">
        {tipo === 'cotizaciones' ? (
          <>
            {fila('Ruta', `${s.origen} → ${s.destino}`)}
            {fila('Tipo', TIPO_VIAJE[s.tipoViaje] || s.tipoViaje)}
            {fila('Salida', fechaCorta(s.fechaSalida))}
            {fila('Regreso', fechaCorta(s.fechaRegreso))}
            {fila('Pasajeros', `${s.adultos} adulto${s.adultos !== 1 ? 's' : ''}${s.ninos ? ` · ${s.ninos} niño${s.ninos !== 1 ? 's' : ''}` : ''}`)}
            {fila('Clase', CLASE[s.clase] || s.clase)}
          </>
        ) : fila('Motivo', s.motivo)}
      </div>

      {(s.nota || s.mensaje) && (
        <div>
          <p className="text-xs font-semibold text-slate-700 mb-1">{tipo === 'cotizaciones' ? 'Nota del cliente' : 'Mensaje'}</p>
          <p className="text-sm text-slate-800 whitespace-pre-line bg-slate-50 rounded-lg p-3">{s.nota || s.mensaje}</p>
        </div>
      )}

      <div>
        <p className="text-xs font-semibold text-slate-700 mb-1.5">Estado</p>
        <div className="flex flex-wrap gap-1.5">
          {def.estados.map((e) => (
            <button key={e.id} type="button" onClick={() => setEstado(e.id)} aria-pressed={estado === e.id}
              className={`h-8 px-3 rounded-full text-xs font-semibold border transition-colors ${
                estado === e.id ? 'border-transparent text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}
              style={estado === e.id ? { background: 'var(--marca)' } : undefined}>
              {e.label.replace(/s$/, '')}
            </button>
          ))}
        </div>
      </div>

      {tipo === 'cotizaciones' && (
        <div>
          <label className="text-xs font-semibold text-slate-700 mb-1.5 block" htmlFor="sol-precio">Precio cotizado (total)</label>
          <div className="flex gap-2">
            <input id="sol-precio" type="number" min="0" step="0.01" className="input-dark flex-1" value={precio}
              onChange={(e) => setPrecio(e.target.value)} placeholder="Ej: 640" />
            <select className="input-dark !w-24" value={divisa} onChange={(e) => setDivisa(e.target.value)} aria-label="Divisa">
              {['USD', 'DOP', 'EUR'].map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
        </div>
      )}

      <div>
        <label className="text-xs font-semibold text-slate-700 mb-1.5 block" htmlFor="sol-nota">Nota interna (solo la ve el equipo)</label>
        <textarea id="sol-nota" rows={3} className="input-dark !h-auto py-2.5" value={nota} maxLength={2000}
          onChange={(e) => setNota(e.target.value)} placeholder="Ej: Cotizado con JetBlue, vence el viernes" />
      </div>

      <div className="flex items-center justify-between gap-2">
        {ultimoLog ? (
          <button type="button" className="btn btn-borde btn-sm" onClick={deshacer} disabled={guardando}>
            <Undo2 className="h-4 w-4" /> Deshacer
          </button>
        ) : <span className="text-xs text-slate-400">{s.atendidaPor ? `Atendida por ${s.atendidaPor}` : ''}</span>}
        <button type="button" className="btn-modal-primary" onClick={() => guardar()} disabled={guardando}>
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
      </div>
    </div>
  );
};

/** Bandeja de lo que piden los clientes desde la página: cotizaciones de vuelo y mensajes de contacto. */
const SolicitudesView = () => {
  const [tipo, setTipo] = useState('cotizaciones');
  const [estado, setEstado] = useState('pendiente');
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [lista, setLista] = useState(null);
  const [hayMas, setHayMas] = useState(false);
  const [contadores, setContadores] = useState({ cotizaciones: null, mensajes: null });
  const [seleccion, setSeleccion] = useState(null);
  const [ultimoLog, setUltimoLog] = useState(null); // para "Deshacer" lo último guardado en la solicitud abierta
  const [version, setVersion] = useState(0);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);
  const def = TIPOS[tipo];

  useEffect(() => {
    const t = setTimeout(() => { setQDebounced(q.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    Promise.all([fetchContadoresCotizaciones(), fetchContadoresMensajes()])
      .then(([c, m]) => setContadores({ cotizaciones: c, mensajes: m }))
      .catch(() => {});
  }, [version]);

  useEffect(() => {
    let cancelado = false;
    def.listar({ estado, nombre: qDebounced, page, limit: POR_PAGINA })
      .then((r) => {
        if (cancelado) return;
        setLista((l) => (page > 1 && l ? [...l, ...r.data.data] : r.data.data));
        setHayMas(r.data.isThereNextPage);
        setSeleccion((sel) => (sel ? r.data.data.find((x) => x.id === sel.id) || sel : sel));
      })
      .catch((e) => { if (!cancelado) { avisarError(e.message); setLista((l) => l || []); } });
    return () => { cancelado = true; };
  }, [tipo, estado, qDebounced, page, version]); // eslint-disable-line react-hooks/exhaustive-deps

  useAlCambiarSolicitudes(() => { setPage(1); recargar(); });

  const cambiarTipo = (t) => { setUltimoLog(null); setTipo(t); setEstado('pendiente'); setPage(1); setLista(null); setSeleccion(null); };
  const cambiarEstado = (e) => { setUltimoLog(null); setEstado(e); setPage(1); setLista(null); setSeleccion(null); };
  const alGuardar = (actualizada) => {
    if (actualizada) setSeleccion(actualizada);
    recargar();
  };

  const pendientesDe = (t) => contadores[t]?.pendiente || 0;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="titulo-pagina">Solicitudes de la página</h1>
        <p className="subtitulo-pagina">Lo que piden los clientes desde sadojtours.com: cotizaciones de vuelo y mensajes de contacto.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {Object.entries(TIPOS).map(([id, t]) => {
          const Icono = t.icono;
          const activo = tipo === id;
          return (
            <button key={id} type="button" onClick={() => cambiarTipo(id)} aria-pressed={activo}
              className={`tarjeta p-4 flex items-center gap-3 text-left transition-shadow ${activo ? 'ring-2 ring-teal-600' : 'hover:shadow-md'}`}>
              <span className="h-10 w-10 rounded-lg bg-teal-50 text-teal-700 flex items-center justify-center shrink-0"><Icono className="h-5 w-5" /></span>
              <span className="flex-1">
                <span className="block font-semibold text-slate-900">{t.titulo}</span>
                <span className="block text-xs text-slate-500">{pendientesDe(id)} pendiente{pendientesDe(id) !== 1 ? 's' : ''}</span>
              </span>
              {pendientesDe(id) > 0 && (
                <span className="min-w-[1.5rem] h-6 px-2 rounded-full bg-orange-600 text-white text-xs font-bold flex items-center justify-center">{pendientesDe(id)}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200">
        <div className="flex gap-1 overflow-x-auto scroll-fino" role="tablist">
          {def.estados.map((e) => {
            const activa = estado === e.id;
            const n = contadores[tipo]?.[e.id];
            return (
              <button key={e.id} type="button" role="tab" aria-selected={activa} onClick={() => cambiarEstado(e.id)}
                className={`relative inline-flex items-center gap-2 h-11 px-3 text-sm whitespace-nowrap ${activa ? 'text-slate-900 font-semibold' : 'text-slate-500 hover:text-slate-900'}`}>
                {e.label}
                {n !== undefined && (
                  <span className={`min-w-[1.4rem] h-5 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center ${
                    e.id === 'pendiente' && n > 0 ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{n}</span>
                )}
                {activa && <span className="absolute left-0 right-0 -bottom-px h-0.5 rounded-full" style={{ background: 'var(--marca)' }} />}
              </button>
            );
          })}
        </div>
        <div className="relative pb-2">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-[calc(50%-4px)] -translate-y-1/2" />
          <input className="input-dark !h-9 !w-56 !pl-9" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre" aria-label="Buscar por nombre" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-5 items-start">
        <div className="space-y-2">
          {lista === null ? (
            <div className="tarjeta p-4"><EsqueletoFilas filas={5} columnas={3} /></div>
          ) : lista.length === 0 ? (
            <div className="tarjeta py-14 px-6 text-center">
              <span className="mx-auto h-12 w-12 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center"><def.icono className="h-6 w-6" /></span>
              <p className="mt-4 font-semibold text-slate-900">No hay nada aquí</p>
              <p className="text-sm text-slate-500 mt-1">Cuando un cliente envíe el formulario en la página, aparecerá en Pendientes.</p>
            </div>
          ) : (
            <>
              {lista.map((s) => {
                const activa = seleccion?.id === s.id;
                return (
                  <button key={s.id} type="button" onClick={() => { setSeleccion(s); setUltimoLog(null); }}
                    className={`tarjeta w-full p-4 text-left flex items-start gap-3 transition-shadow ${activa ? 'ring-2 ring-teal-600' : 'hover:shadow-md'}`}>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 truncate">{s.nombre}</span>
                        <PildoraSolicitud estado={s.estado} />
                      </div>
                      <p className="text-sm text-slate-600 truncate mt-0.5">
                        {tipo === 'cotizaciones' ? resumenCotizacion(s) : `${s.motivo ? `${s.motivo} · ` : ''}${s.mensaje}`}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-xs text-slate-500">{haceTiempo(s.creadoEn, true)}</p>
                      {s.precioCotizado != null && <p className="text-sm font-semibold text-slate-900 mt-1">{formatCurrency(s.precioCotizado, s.divisa || 'USD')}</p>}
                    </div>
                  </button>
                );
              })}
              {hayMas && (
                <div className="flex justify-center pt-2">
                  <button type="button" className="btn btn-borde" onClick={() => setPage(page + 1)}>Ver más</button>
                </div>
              )}
            </>
          )}
        </div>

        {seleccion ? (
          <Detalle key={`${tipo}-${seleccion.id}-${seleccion.estado}-${seleccion.notaInterna}-${seleccion.precioCotizado}-${seleccion.divisa}`}
            tipo={tipo} s={seleccion} alGuardar={alGuardar} ultimoLog={ultimoLog} setUltimoLog={setUltimoLog} />
        ) : (
          <div className="tarjeta p-6 text-center text-sm text-slate-500 hidden lg:block">Elige una solicitud para verla y atenderla.</div>
        )}
      </div>
    </div>
  );
};

export default SolicitudesView;
