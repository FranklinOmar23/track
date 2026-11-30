import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, Inbox, Clock } from 'lucide-react';
import { fetchReservasWeb, fetchContadoresReservas, fetchReservaWeb } from '../../utils/api';
import { useHabitacionesContext } from '../../Context/HabitacionesContext';
import { useAlCambiarReservas, avisarCambioReservas } from '../../utils/enVivo';
import { formatCurrency } from '../../utils/formatters';
import { EsqueletoFilas } from '../common/Esqueleto';
import { ESTADOS, textoHabitacion, textoLlegada, textoVence } from './estados';
import DetalleReserva, { PildoraEstado } from './DetalleReserva';

const POR_PAGINA = 25;

/** Bandeja de reservas que llegan desde sadojtours.com. */
const ReservasWebView = () => {
  const { state } = useHabitacionesContext();
  const [params, setParams] = useSearchParams();
  const seleccionId = Number(params.get('id')) || null;

  const [estado, setEstado] = useState('');
  const [viajeId, setViajeId] = useState('');
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [page, setPage] = useState(1);

  const [lista, setLista] = useState(null);
  const [hayMas, setHayMas] = useState(false);
  const [contadores, setContadores] = useState(null);
  const [detalle, setDetalle] = useState(null);
  // Sube cada vez que hay que volver a pedir los datos (cambio propio o en vivo)
  const [version, setVersion] = useState(0);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    const t = setTimeout(() => { setQDebounced(q.trim()); setPage(1); }, 300);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let cancelado = false;
    const filtros = { q: qDebounced, viajeId };
    Promise.all([
      fetchReservasWeb({ ...filtros, estado, page, limit: POR_PAGINA }),
      fetchContadoresReservas(filtros),
    ])
      .then(([r, c]) => {
        if (cancelado) return;
        setLista(r.data.data);
        setHayMas(r.data.isThereNextPage);
        setContadores(c);
      })
      .catch(() => { if (!cancelado) setLista((l) => l || []); });
    return () => { cancelado = true; };
  }, [qDebounced, viajeId, estado, page, version]);

  useEffect(() => {
    if (!seleccionId) return undefined;
    let cancelado = false;
    fetchReservaWeb(seleccionId)
      .then((d) => { if (!cancelado) setDetalle(d); })
      .catch(() => { if (!cancelado) setDetalle(null); });
    return () => { cancelado = true; };
  }, [seleccionId, version]);

  // En vivo: llega una reserva nueva, vence una, u otra persona la cambia
  useAlCambiarReservas(recargar);

  const seleccionar = (id) => setParams(id ? { id: String(id) } : {}, { replace: true });
  const detalleActual = seleccionId && detalle?.id === seleccionId ? detalle : null;
  const viajesActivos = state.viajes.filter((v) => v.estado !== 'cerrado');

  return (
    <div className="space-y-5">
      <div>
        <h1 className="titulo-pagina">Reservas web</h1>
        <p className="subtitulo-pagina">Solicitudes que llegan desde sadojtours.com. Cada una aparta el cupo mientras se confirma.</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input className="input-dark !pl-10" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar código, titular, teléfono o documento…" aria-label="Buscar reservas" />
        </div>
        <select className="input-dark sm:!w-64" value={viajeId} onChange={(e) => { setViajeId(e.target.value); setPage(1); }} aria-label="Filtrar por viaje">
          <option value="">Todos los viajes</option>
          {viajesActivos.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
        </select>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Estado">
        {[{ id: '', label: 'Todas', punto: '#64748b' }, ...ESTADOS].map((e) => {
          const activo = estado === e.id;
          const n = contadores ? (e.id ? contadores[e.id] : contadores.todas) : null;
          return (
            <button key={e.id || 'todas'} type="button" role="tab" aria-selected={activo}
              onClick={() => { setEstado(e.id); setPage(1); }}
              className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-full border text-sm transition-colors ${
                activo ? 'bg-slate-900 border-slate-900 text-white font-semibold' : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
              }`}>
              <span className="h-2 w-2 rounded-full" style={{ background: activo && !e.id ? '#cbd5e1' : e.punto }} />
              {e.label}
              {n !== null && <span className={`tabular-nums ${activo ? 'text-white/70' : 'text-slate-400'}`}>{n}</span>}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_380px] gap-5 items-start">
        <div className="tarjeta overflow-hidden">
          {lista === null ? (
            <div className="p-4"><EsqueletoFilas filas={6} columnas={4} avatar /></div>
          ) : lista.length === 0 ? (
            <div className="py-16 px-6 text-center">
              <span className="mx-auto h-12 w-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center"><Inbox className="h-6 w-6" /></span>
              <p className="mt-4 font-semibold text-slate-900">{qDebounced || estado || viajeId ? 'No hay reservas con estos filtros' : 'Todavía no hay reservas web'}</p>
              <p className="text-sm text-slate-500 mt-1 max-w-sm mx-auto">
                {qDebounced || estado || viajeId ? 'Prueba con otro estado o búsqueda.'
                  : 'Cuando alguien reserve desde sadojtours.com aparecerá aquí y te avisaremos al momento. Publica un viaje desde su botón “Página web”.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto scroll-fino">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/60">
                    {['Código', 'Titular', 'Viaje · habitación', 'Total est.', 'Estado'].map((t, i) => (
                      <th key={t} className={`tabla-th px-4 py-3 ${i === 3 ? 'text-right' : 'text-left'}`}>{t}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lista.map((r) => {
                    const sel = r.id === seleccionId;
                    return (
                      <tr key={r.id} onClick={() => seleccionar(r.id)} aria-selected={sel}
                        className={`border-b border-slate-100 last:border-0 cursor-pointer transition-colors ${sel ? 'bg-teal-50/60 shadow-[inset_3px_0_0_#0f766e]' : 'hover:bg-slate-50'}`}>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <p className="font-semibold text-slate-900 tabular-nums">{r.codigo}</p>
                          <p className="text-xs text-slate-500">{textoLlegada(r.createdAt)}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-slate-900 truncate max-w-[180px]">{r.titularNombre}</p>
                          <p className="text-xs text-slate-500 tabular-nums">{r.telefono}</p>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-slate-900 truncate max-w-[220px]">{r.viaje?.nombre || '—'}</p>
                          <p className="text-xs text-slate-500">{textoHabitacion(r)}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                          {formatCurrency(r.totalEstimado, r.divisa)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <PildoraEstado estado={r.estado} />
                          {r.minutosRestantes !== null && (
                            <p className="mt-1 flex items-center gap-1 text-xs text-orange-700"><Clock className="h-3 w-3" /> {textoVence(r.minutosRestantes)}</p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {lista && (page > 1 || hayMas) && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-slate-100 text-sm">
              <button type="button" className="btn btn-borde btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>← Anterior</button>
              <span className="text-slate-500">Página {page}</span>
              <button type="button" className="btn btn-borde btn-sm" disabled={!hayMas} onClick={() => setPage(page + 1)}>Siguiente →</button>
            </div>
          )}
        </div>

        <div className={`${seleccionId ? '' : 'hidden xl:block'} xl:sticky xl:top-6`}>
          <DetalleReserva reserva={detalleActual} cargando={!!seleccionId && !detalleActual} onCambio={avisarCambioReservas} onCerrar={() => seleccionar(null)} />
        </div>
      </div>
    </div>
  );
};

export default ReservasWebView;
