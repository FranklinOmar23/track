import { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Eye, EyeOff, Search, Star } from 'lucide-react';
import { sitioRecurso, deshacerAccion } from '../../utils/api';
import { avisarError, avisarExito } from '../../utils/avisos';
import { confirmar } from '../../utils/confirmar';
import { EsqueletoFilas } from '../common/Esqueleto';
import CampoEditor from './EditorCampos';

const normalizar = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Fichas de conteo arriba de la lista; al tocar una filtra por ese grupo. */
const Contadores = ({ config, lista, activo, onElegir }) => (
  <div className="flex flex-wrap gap-2">
    {config.contadores.map((c) => {
      const n = lista.filter(c.prueba).length;
      const sel = activo === c.id;
      return (
        <button key={c.id} type="button" onClick={() => onElegir(sel ? null : c.id)} aria-pressed={sel}
          className={`rounded-xl border px-3 py-2 text-left transition-colors ${sel ? 'border-teal-600 bg-teal-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
          <span className="block text-lg font-bold text-slate-900 tabular-nums leading-tight">{n}</span>
          <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">{c.label}</span>
        </button>
      );
    })}
  </div>
);

/**
 * Lista + editor de un recurso del sitio.
 * config = { recurso, nombre, nuevo, vacio(), campos: [{ id, label, tipo, max, placeholder, ayuda, ancho: 'medio' }],
 *            resumen(item) → { titulo, sub, foto, destacado }, publicado(item) → bool, ayudaVacio,
 *            opcionales: buscar(item) → texto donde buscar, chips: [[valor, label]] + chip(item) → valor,
 *                        contadores: [{ id, label, prueba(item) }], alternar: 'publicado' (interruptor en cada fila) }
 */
const ListaContenido = ({ config }) => {
  const api = sitioRecurso(config.recurso);
  const [lista, setLista] = useState(null);
  const [page, setPage] = useState(1);
  const [hayMas, setHayMas] = useState(false);
  const [editando, setEditando] = useState(null); // item (con id) o nuevo (sin id)
  const [original, setOriginal] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [logId, setLogId] = useState(null);
  const [texto, setTexto] = useState('');
  const [chip, setChip] = useState('');
  const [contador, setContador] = useState(null);
  const [cambiando, setCambiando] = useState(null);

  // Con buscador se trae todo de una vez (el filtro es local)
  const limite = config.buscar ? 1000 : 100;
  const cargar = useCallback((p = 1) => api.listar({ page: p, limit: limite })
    .then((r) => {
      setLista((l) => (p > 1 && l ? [...l, ...r.data.data] : r.data.data));
      setHayMas(r.data.isThereNextPage);
      setPage(p);
    })
    .catch((e) => { avisarError(e.message); setLista((l) => l || []); }), [config.recurso]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { cargar(1); }, [cargar]);

  const abrir = (item) => { setEditando(item); setOriginal(item); setLogId(null); };
  const nuevo = () => abrir(config.vacio());
  const set = (campo, valor) => setEditando((e) => ({ ...e, [campo]: valor }));
  const cambiado = JSON.stringify(editando) !== JSON.stringify(original);

  const reemplazar = (item) => setLista((l) => l.map((x) => (x.id === item.id ? item : x)));

  const guardar = async () => {
    setGuardando(true);
    try {
      const r = editando.id ? await api.actualizar(editando.id, editando) : await api.crear(editando);
      const { logId: nuevoLog, ...item } = r;
      setEditando(item); setOriginal(item); setLogId(nuevoLog || null);
      avisarExito(editando.id ? 'Guardado' : `${config.nombre} creado`);
      cargar(1);
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  /** Interruptor rápido en la fila (ej. publicar) sin abrir el editor. */
  const alternar = async (item) => {
    const campo = config.alternar;
    setCambiando(item.id);
    try {
      const r = await api.actualizar(item.id, { ...item, [campo]: !item[campo] });
      const guardado = { ...r };
      delete guardado.logId;
      reemplazar(guardado);
      if (editando?.id === item.id) { setEditando(guardado); setOriginal(guardado); }
      avisarExito(guardado[campo] ? 'Visible en la página' : 'Oculto de la página');
    } catch (e) {
      avisarError(e.message);
    } finally {
      setCambiando(null);
    }
  };

  const eliminar = async () => {
    const ok = await confirmar({
      titulo: `¿Eliminar ${config.nombre.toLowerCase()}?`,
      mensaje: config.resumen(editando).titulo,
      detalle: 'Deja de verse en la página. Se puede deshacer desde Actividad.',
      textoConfirmar: 'Eliminar', tono: 'peligro',
    });
    if (!ok) return;
    setGuardando(true);
    try {
      await api.eliminar(editando.id);
      setEditando(null); setOriginal(null); setLogId(null);
      avisarExito('Eliminado');
      cargar(1);
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  const deshacer = async () => {
    setGuardando(true);
    try {
      await deshacerAccion(logId);
      setLogId(null);
      avisarExito('Cambio deshecho');
      await cargar(1);
      setEditando(null); setOriginal(null);
    } catch (e) {
      avisarError(e.message);
    } finally {
      setGuardando(false);
    }
  };

  const q = normalizar(texto.trim());
  const filtroContador = config.contadores?.find((c) => c.id === contador);
  const visibles = (lista || []).filter((item) =>
    (!q || normalizar(config.buscar?.(item)).includes(q))
    && (!chip || config.chip?.(item) === chip)
    && (!filtroContador || filtroContador.prueba(item)));

  return (
    <div className="space-y-4">
      {lista && config.contadores && <Contadores config={config} lista={lista} activo={contador} onElegir={setContador} />}
      {config.buscar && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative flex-1 min-w-[220px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input className="input-dark !pl-9" placeholder={`Buscar ${config.nombre.toLowerCase()}…`} value={texto} onChange={(e) => setTexto(e.target.value)} />
          </label>
          {config.chips && (
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por tipo">
              {[['', 'Todos'], ...config.chips].map(([v, label]) => (
                <button key={v || 'todos'} type="button" aria-pressed={chip === v} onClick={() => setChip(v)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold border ${chip === v ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,400px)_1fr] gap-5 items-start">
        <div className="space-y-2">
          <button type="button" className="btn-modal-primary w-full justify-center" onClick={nuevo}>
            <Plus className="h-4 w-4" /> {config.nuevo}
          </button>
          {lista === null ? (
            <div className="tarjeta p-4"><EsqueletoFilas filas={4} columnas={1} /></div>
          ) : lista.length === 0 ? (
            <div className="tarjeta p-6 text-center text-sm text-slate-500">{config.ayudaVacio}</div>
          ) : visibles.length === 0 ? (
            <div className="tarjeta p-6 text-center text-sm text-slate-500">Nada coincide con la búsqueda.</div>
          ) : (
            <>
              {visibles.map((item) => {
                const r = config.resumen(item);
                const visible = config.publicado(item);
                const activo = editando?.id === item.id;
                return (
                  <div key={item.id}
                    className={`tarjeta w-full p-3 flex items-center gap-3 transition-shadow ${activo ? 'ring-2 ring-teal-600' : 'hover:shadow-md'}`}>
                    <button type="button" onClick={() => abrir(item)} className="flex flex-1 min-w-0 items-center gap-3 text-left">
                      {r.foto !== undefined && (r.foto
                        ? <img src={r.foto} alt="" className="h-12 w-12 rounded-lg object-cover shrink-0" loading="lazy" />
                        : <span className="h-12 w-12 rounded-lg bg-slate-100 border border-dashed border-slate-300 shrink-0 grid place-items-center text-[10px] text-slate-400">Sin foto</span>)}
                      <span className="flex-1 min-w-0">
                        <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                          <span className="truncate">{r.titulo}</span>
                          {r.destacado && <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" aria-label="Destacado" />}
                        </span>
                        {r.sub && <span className="block text-xs text-slate-500 truncate">{r.sub}</span>}
                      </span>
                    </button>
                    {config.alternar ? (
                      <button type="button" role="switch" aria-checked={visible} disabled={cambiando === item.id}
                        aria-label={visible ? 'Ocultar de la página' : 'Publicar en la página'} title={visible ? 'Visible: toca para ocultar' : 'Oculto: toca para publicar'}
                        onClick={() => alternar(item)}
                        className={`h-6 w-11 rounded-full relative transition-colors shrink-0 disabled:opacity-50 ${visible ? 'bg-emerald-500' : 'bg-slate-300'}`}>
                        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${visible ? 'left-[22px]' : 'left-0.5'}`} />
                      </button>
                    ) : (
                      <span className={`inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2 py-0.5 shrink-0 ${
                        visible ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                        {visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} {visible ? 'Visible' : 'Oculto'}
                      </span>
                    )}
                  </div>
                );
              })}
              {hayMas && <button type="button" className="btn btn-borde w-full" onClick={() => cargar(page + 1)}>Ver más</button>}
            </>
          )}
        </div>

        {editando ? (
          // Editor con su propio scroll: el título y la barra de guardar siempre a la vista
          <div className="tarjeta flex flex-col lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] overflow-hidden"
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                e.preventDefault();
                if (!guardando && (!editando.id || cambiado)) guardar();
              }
            }}>
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
              <h2 className="font-semibold text-slate-900 truncate">
                {editando.id ? `Editar ${config.nombre.toLowerCase()}` : config.nuevo}
                {editando.id && <span className="font-normal text-slate-500"> · {config.resumen(editando).titulo}</span>}
              </h2>
              {editando.id && (
                <button type="button" className="btn btn-borde btn-sm !text-red-700 !border-red-200 hover:!bg-red-50 shrink-0" onClick={eliminar} disabled={guardando}>
                  <Trash2 className="h-4 w-4" /> Eliminar
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4 scroll-fino">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {config.campos.map((c) => (
                  <div key={c.id} className={c.ancho === 'medio' ? '' : 'sm:col-span-2'}>
                    <CampoEditor c={c} valor={editando[c.id]} set={(v) => set(c.id, v)} />
                  </div>
                ))}
              </div>
              {/* Sección propia del recurso debajo de los campos (p. ej. interesados de un próximo viaje) */}
              {editando.id && config.Extra && <div className="mt-5"><config.Extra item={editando} /></div>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-slate-100 bg-white">
              <span className="text-xs text-slate-500">
                {cambiado && editando.id
                  ? <span className="font-semibold text-amber-700">● Cambios sin guardar <span className="font-normal text-slate-400">(Ctrl+S)</span></span>
                  : editando.actualizadoPor ? `Última edición: ${editando.actualizadoPor}` : ''}
              </span>
              <div className="flex gap-2">
                {logId && <button type="button" className="btn btn-borde" onClick={deshacer} disabled={guardando}>Deshacer</button>}
                <button type="button" className="btn btn-borde" onClick={() => { setEditando(null); setOriginal(null); }} disabled={guardando}>Cerrar</button>
                <button type="button" className="btn-modal-primary" onClick={guardar} disabled={guardando || (editando.id && !cambiado)}>
                  {guardando ? 'Guardando…' : editando.id ? 'Guardar cambios' : 'Crear'}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="tarjeta p-6 text-center text-sm text-slate-500 hidden lg:block">Elige uno de la lista para editarlo, o crea uno nuevo.</div>
        )}
      </div>
    </div>
  );
};

export default ListaContenido;
