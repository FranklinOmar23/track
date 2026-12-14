import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star, Check, BadgeCheck, Users } from 'lucide-react';
import { fetchResenas, fetchContadoresResenas, moderarResena, deshacerAccion } from '../../utils/api';
import { useHabitacionesContext } from '../../Context/HabitacionesContext';
import { useAlCambiarResenas } from '../../utils/enVivo';
import { avisarError } from '../../utils/avisos';
import { EsqueletoFilas } from '../common/Esqueleto';
import Estrellas from './Estrellas';
import { haceTiempo, mesAnio } from './fechas';

const PESTANAS = [
  { id: 'pendiente', label: 'Pendientes', filtro: { estado: 'pendiente' } },
  { id: 'aprobada', label: 'Aprobadas', filtro: { estado: 'aprobada' } },
  { id: 'rechazada', label: 'Rechazadas', filtro: { estado: 'rechazada' } },
  { id: 'destacada', label: 'Destacadas', filtro: { estado: 'aprobada', destacada: 1 } },
];
const POR_PAGINA = 24;
const TEXTO_HECHO = {
  aprobada: '✓ Aprobada · visible en la web',
  rechazada: 'Rechazada · no se mostrará',
  pendiente: 'Devuelta a pendientes',
};

/** Tarjeta de una reseña con sus acciones de moderación. */
const TarjetaResena = ({ r, alModerar }) => {
  const [ocupado, setOcupado] = useState(false);
  const [hecho, setHecho] = useState(null); // { estado, logId } tras moderar en esta sesión

  const moderar = async (cambios) => {
    setOcupado(true);
    try {
      const res = await moderarResena(r.id, cambios);
      if (cambios.estado) setHecho({ estado: res.estado, logId: res.logId });
      alModerar({ ...r, estado: res.estado, destacada: res.destacada }, !cambios.estado);
    } catch (e) {
      avisarError(e.message);
    } finally {
      setOcupado(false);
    }
  };

  const deshacer = async () => {
    setOcupado(true);
    try {
      await deshacerAccion(hecho.logId);
      setHecho(null);
      alModerar(r, false, true);
    } catch (e) {
      avisarError(e.message);
    } finally {
      setOcupado(false);
    }
  };

  const destacada = r.destacada;
  return (
    <article className={`tarjeta overflow-hidden flex flex-col ${destacada ? 'ring-1 ring-amber-300 border-amber-300' : ''}`}>
      {r.foto && (
        <a href={r.foto} target="_blank" rel="noopener noreferrer" className="block h-36 bg-slate-100">
          <img src={r.foto} alt={`Foto de ${r.nombre}`} className="w-full h-full object-cover" loading="lazy" />
        </a>
      )}
      <div className="p-4 flex-1 flex flex-col">
        <div className="flex items-center justify-between gap-2">
          <Estrellas valor={r.calificacion} />
          <span className="text-xs text-slate-500">{haceTiempo(r.createdAt)}</span>
        </div>
        <p className="mt-2.5 text-sm text-slate-800 leading-relaxed flex-1">“{r.texto}”</p>
        <div className="mt-4 flex items-center gap-2.5">
          <span className="h-8 w-8 rounded-full bg-slate-100 text-slate-600 text-xs font-bold flex items-center justify-center shrink-0">
            {(r.iniciales || r.nombre).charAt(0)}
          </span>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <span className="truncate">{r.nombre}</span>
              {r.verificada && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 bg-teal-50 rounded-full px-2 py-0.5 shrink-0">
                  <BadgeCheck className="h-3 w-3" /> Viajero verificado
                </span>
              )}
              {r.origen === 'grupo' && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-800 bg-emerald-50 rounded-full px-2 py-0.5 shrink-0"
                  title="Llegó por el enlace del grupo de WhatsApp: el nombre lo escribió la persona">
                  <Users className="h-3 w-3" /> Grupo
                </span>
              )}
            </p>
            <p className="text-xs text-slate-500 truncate">
              {[r.viaje?.nombre, mesAnio(r.viaje?.fechaInicio)].filter(Boolean).join(' · ') || 'Sin viaje'}
            </p>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 border-t border-slate-100">
        {hecho ? (
          <div className="flex items-center justify-between gap-2">
            <span className={`text-sm font-medium ${hecho.estado === 'aprobada' ? 'text-emerald-700' : 'text-slate-600'}`}>{TEXTO_HECHO[hecho.estado]}</span>
            {hecho.logId && <button type="button" className="btn btn-borde btn-sm" onClick={deshacer} disabled={ocupado}>Deshacer</button>}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {r.estado !== 'aprobada' ? (
              <button type="button" className="btn-modal-primary !h-9 justify-center" onClick={() => moderar({ estado: 'aprobada' })} disabled={ocupado}>Aprobar</button>
            ) : (
              <button type="button" className="btn btn-borde btn-sm justify-center" onClick={() => moderar({ estado: 'pendiente' })} disabled={ocupado}>A pendientes</button>
            )}
            {r.estado !== 'rechazada' ? (
              <button type="button" className="btn btn-borde btn-sm justify-center !text-red-700 !border-red-200 hover:!bg-red-50"
                onClick={() => moderar({ estado: 'rechazada' })} disabled={ocupado}>Rechazar</button>
            ) : <span />}
            <button type="button" onClick={() => moderar({ destacada: !destacada })} disabled={ocupado} aria-pressed={destacada}
              className={`btn btn-sm justify-center border ${destacada ? 'bg-amber-100 border-amber-300 text-amber-900' : 'btn-borde'}`}>
              <Star className={`h-3.5 w-3.5 ${destacada ? 'fill-amber-700' : 'fill-slate-700'}`} /> Destacar
            </button>
          </div>
        )}
      </div>
    </article>
  );
};

/** Moderación de reseñas: nada sale en la página sin aprobarse aquí. */
const ResenasView = () => {
  const { state } = useHabitacionesContext();
  const [pestana, setPestana] = useState('pendiente');
  const [viajeId, setViajeId] = useState('');
  const [calificacion, setCalificacion] = useState('');
  const [lista, setLista] = useState(null);
  const [hayMas, setHayMas] = useState(false);
  const [page, setPage] = useState(1);
  const [contadores, setContadores] = useState(null);
  const [version, setVersion] = useState(0);
  const recargar = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let cancelado = false;
    const filtros = { viajeId, calificacion };
    const { filtro } = PESTANAS.find((p) => p.id === pestana);
    Promise.all([fetchResenas({ ...filtros, ...filtro, page, limit: POR_PAGINA }), fetchContadoresResenas(filtros)])
      .then(([r, c]) => {
        if (cancelado) return;
        setLista((l) => (page > 1 && l ? [...l, ...r.data.data] : r.data.data));
        setHayMas(r.data.isThereNextPage);
        setContadores(c);
      })
      .catch((e) => { if (!cancelado) { avisarError(e.message); setLista((l) => l || []); } });
    return () => { cancelado = true; };
  }, [pestana, viajeId, calificacion, page, version]);

  useAlCambiarResenas(() => { setPage(1); recargar(); });

  const cambiarFiltro = (fn) => (e) => { fn(e.target.value); setPage(1); setLista(null); };
  // Tras moderar: la tarjeta se queda (para poder deshacer) y se actualizan los contadores
  const alModerar = (r, soloDestacada, deshecho) => {
    if (soloDestacada || deshecho) setLista((l) => l?.map((x) => (x.id === r.id ? { ...x, destacada: r.destacada } : x)));
    fetchContadoresResenas({ viajeId, calificacion }).then(setContadores).catch(() => {});
    if (deshecho) recargar();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="titulo-pagina">Reseñas</h1>
          <p className="subtitulo-pagina">Revisa lo que escriben los viajeros antes de que salga en la página.</p>
        </div>
        {contadores && (
          <div className="tarjeta px-4 py-2.5 flex items-center gap-3">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{contadores.promedio ?? '—'}</span>
            <Estrellas valor={Math.round(contadores.promedio || 0)} />
            <span className="text-xs text-slate-500">{contadores.aprobada} publicadas</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200">
        <div className="flex gap-1 overflow-x-auto scroll-fino" role="tablist">
          {PESTANAS.map((p) => {
            const activa = pestana === p.id;
            const n = contadores?.[p.id];
            return (
              <button key={p.id} type="button" role="tab" aria-selected={activa}
                onClick={() => { setPestana(p.id); setPage(1); setLista(null); }}
                className={`relative inline-flex items-center gap-2 h-11 px-3 text-sm whitespace-nowrap ${activa ? 'text-slate-900 font-semibold' : 'text-slate-500 hover:text-slate-900'}`}>
                {p.label}
                {n !== undefined && (
                  <span className={`min-w-[1.4rem] h-5 px-1.5 rounded-full text-[11px] font-semibold flex items-center justify-center ${
                    p.id === 'pendiente' && n > 0 ? 'bg-orange-600 text-white' : 'bg-slate-100 text-slate-600'}`}>{n}</span>
                )}
                {activa && <span className="absolute left-0 right-0 -bottom-px h-0.5 rounded-full" style={{ background: 'var(--marca)' }} />}
              </button>
            );
          })}
        </div>
        <div className="flex gap-2 pb-2">
          <select className="input-dark !h-9 !w-48" value={viajeId} onChange={cambiarFiltro(setViajeId)} aria-label="Filtrar por viaje">
            <option value="">Todos los viajes</option>
            {state.viajes.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
          </select>
          <select className="input-dark !h-9 !w-40" value={calificacion} onChange={cambiarFiltro(setCalificacion)} aria-label="Filtrar por estrellas">
            <option value="">Todas las estrellas</option>
            {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} estrella{n > 1 ? 's' : ''}</option>)}
          </select>
        </div>
      </div>

      {lista === null ? (
        <div className="tarjeta p-4"><EsqueletoFilas filas={4} columnas={3} /></div>
      ) : lista.length === 0 ? (
        <div className="tarjeta py-14 px-6 text-center">
          <span className="mx-auto h-12 w-12 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center"><Star className="h-6 w-6 fill-amber-600" /></span>
          <p className="mt-4 font-semibold text-slate-900">{pestana === 'pendiente' ? 'No hay reseñas por revisar' : 'No hay reseñas aquí'}</p>
          <p className="text-sm text-slate-500 mt-1">Pide reseñas desde cualquier viaje cerrado en el Historial.</p>
          <Link to="/historial" className="btn btn-borde mt-4 inline-flex">Ir al Historial</Link>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
            {lista.map((r) => <TarjetaResena key={`${r.id}-${version}`} r={r} alModerar={alModerar} />)}
          </div>
          {hayMas && (
            <div className="flex justify-center">
              <button type="button" className="btn btn-borde" onClick={() => setPage(page + 1)}>
                Ver más
              </button>
            </div>
          )}
        </>
      )}
      {lista && lista.length > 0 && pestana === 'pendiente' && (
        <p className="text-xs text-slate-500 flex items-center gap-1.5"><Check className="h-3.5 w-3.5" /> Las reseñas que modere en esta pantalla se quedan visibles hasta que cambies de pestaña, por si necesitas deshacer.</p>
      )}
    </div>
  );
};

export default ResenasView;
