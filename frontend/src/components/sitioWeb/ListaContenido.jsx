import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Trash2, ChevronLeft, ChevronRight, ImagePlus, Loader2, X, Eye, EyeOff } from 'lucide-react';
import { sitioRecurso, deshacerAccion } from '../../utils/api';
import { useHabitacionesContext } from '../../Context/HabitacionesContext';
import { avisarError, avisarExito } from '../../utils/avisos';
import { confirmar } from '../../utils/confirmar';
import { EsqueletoFilas } from '../common/Esqueleto';
import { Campo, Interruptor } from './campos';
import { subirFotos } from './subirFotos';

/** Fotos de un álbum: subir varias, describir, ordenar y quitar. */
const CampoFotos = ({ valor = [], onChange }) => {
  const entrada = useRef(null);
  const [subiendo, setSubiendo] = useState(false);
  const agregar = async (e) => {
    const archivos = [...(e.target.files || [])];
    e.target.value = '';
    if (!archivos.length) return;
    setSubiendo(true);
    const urls = await subirFotos(archivos, 'galeria');
    setSubiendo(false);
    onChange([...valor, ...urls.map((url) => ({ url, descripcion: '' }))]);
  };
  const mover = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= valor.length) return;
    const n = [...valor];
    [n[i], n[j]] = [n[j], n[i]];
    onChange(n);
  };
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {valor.map((f, i) => (
          <div key={f.url} className="rounded-lg border border-slate-200 overflow-hidden">
            <div className="relative h-24 bg-slate-100">
              <img src={f.url} alt="" className="w-full h-full object-cover" loading="lazy" />
              <button type="button" onClick={() => onChange(valor.filter((_, j) => j !== i))} aria-label="Quitar foto"
                className="absolute top-1 right-1 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center"><X className="h-3.5 w-3.5" /></button>
              <div className="absolute bottom-1 left-1 flex gap-1">
                <button type="button" onClick={() => mover(i, -1)} aria-label="Mover antes" className="h-6 w-6 rounded bg-black/50 text-white flex items-center justify-center"><ChevronLeft className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => mover(i, 1)} aria-label="Mover después" className="h-6 w-6 rounded bg-black/50 text-white flex items-center justify-center"><ChevronRight className="h-3.5 w-3.5" /></button>
              </div>
            </div>
            <input className="w-full px-2 py-1.5 text-xs border-0 border-t border-slate-200 bg-transparent" value={f.descripcion} maxLength={200}
              placeholder="Descripción" aria-label="Descripción de la foto"
              onChange={(e) => onChange(valor.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))} />
          </div>
        ))}
        <button type="button" onClick={() => entrada.current?.click()} disabled={subiendo}
          className="h-[124px] rounded-lg border border-dashed border-slate-300 bg-slate-50 flex flex-col items-center justify-center gap-1 text-sm text-slate-500 hover:text-slate-800">
          {subiendo ? <Loader2 className="h-5 w-5 animate-spin" /> : <ImagePlus className="h-5 w-5" />}
          {subiendo ? 'Subiendo…' : 'Agregar fotos'}
        </button>
      </div>
      <input ref={entrada} type="file" accept="image/*" multiple className="hidden" onChange={agregar} />
    </div>
  );
};

const CampoEditor = ({ c, valor, set }) => {
  const { state } = useHabitacionesContext();
  const id = `ed-${c.id}`;
  if (c.tipo === 'bool') return <Interruptor valor={valor} onChange={set} label={c.label} ayuda={c.ayuda} />;
  if (c.tipo === 'fotos') return <Campo label={c.label} ayuda={c.ayuda}><CampoFotos valor={valor} onChange={set} /></Campo>;
  let control;
  if (c.tipo === 'textarea' || c.tipo === 'markdown') {
    control = (
      <textarea id={id} rows={c.tipo === 'markdown' ? 14 : 5} maxLength={c.max} placeholder={c.placeholder}
        className={`input-dark !h-auto py-2.5 leading-relaxed ${c.tipo === 'markdown' ? 'font-mono text-[13px]' : ''}`}
        value={valor ?? ''} onChange={(e) => set(e.target.value)} />
    );
  } else if (c.tipo === 'viaje') {
    control = (
      <select id={id} className="input-dark" value={valor ?? ''} onChange={(e) => set(e.target.value ? Number(e.target.value) : null)}>
        <option value="">Ninguno</option>
        {state.viajes.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
      </select>
    );
  } else {
    control = (
      <input id={id} className="input-dark" maxLength={c.max} placeholder={c.placeholder}
        type={c.tipo === 'numero' ? 'number' : c.tipo === 'fecha' ? 'date' : 'text'}
        step={c.tipo === 'numero' ? 'any' : undefined}
        value={valor ?? ''} onChange={(e) => set(c.tipo === 'numero' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
    );
  }
  return (
    <Campo label={c.label} htmlFor={id} ayuda={c.ayuda} contador={c.max && c.contador ? [String(valor ?? '').length, c.max] : null}>
      {control}
    </Campo>
  );
};

/**
 * Lista + editor de un recurso del sitio.
 * config = { recurso, nombre, nuevo, vacio(), campos: [{ id, label, tipo, max, placeholder, ayuda, ancho: 'medio' }],
 *            resumen(item) → { titulo, sub }, publicado(item) → bool, ayudaVacio }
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

  const cargar = useCallback((p = 1) => api.listar({ page: p, limit: 100 })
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

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,380px)_1fr] gap-5 items-start">
      <div className="space-y-2">
        <button type="button" className="btn-modal-primary w-full justify-center" onClick={nuevo}>
          <Plus className="h-4 w-4" /> {config.nuevo}
        </button>
        {lista === null ? (
          <div className="tarjeta p-4"><EsqueletoFilas filas={4} columnas={1} /></div>
        ) : lista.length === 0 ? (
          <div className="tarjeta p-6 text-center text-sm text-slate-500">{config.ayudaVacio}</div>
        ) : (
          <>
            {lista.map((item) => {
              const r = config.resumen(item);
              const visible = config.publicado(item);
              const activo = editando?.id === item.id;
              return (
                <button key={item.id} type="button" onClick={() => abrir(item)}
                  className={`tarjeta w-full p-3.5 text-left flex items-start gap-3 transition-shadow ${activo ? 'ring-2 ring-teal-600' : 'hover:shadow-md'}`}>
                  {r.foto && <img src={r.foto} alt="" className="h-12 w-12 rounded-lg object-cover shrink-0" loading="lazy" />}
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold text-slate-900 truncate">{r.titulo}</span>
                    {r.sub && <span className="block text-xs text-slate-500 truncate">{r.sub}</span>}
                  </span>
                  <span className={`inline-flex items-center gap-1 text-[11px] font-semibold rounded-full px-2 py-0.5 shrink-0 ${
                    visible ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>
                    {visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} {visible ? 'Visible' : 'Oculto'}
                  </span>
                </button>
              );
            })}
            {hayMas && <button type="button" className="btn btn-borde w-full" onClick={() => cargar(page + 1)}>Ver más</button>}
          </>
        )}
      </div>

      {editando ? (
        <div className="tarjeta p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold text-slate-900">{editando.id ? `Editar ${config.nombre.toLowerCase()}` : config.nuevo}</h2>
            {editando.id && (
              <button type="button" className="btn btn-borde btn-sm !text-red-700 !border-red-200 hover:!bg-red-50" onClick={eliminar} disabled={guardando}>
                <Trash2 className="h-4 w-4" /> Eliminar
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {config.campos.map((c) => (
              <div key={c.id} className={c.ancho === 'medio' ? '' : 'sm:col-span-2'}>
                <CampoEditor c={c} valor={editando[c.id]} set={(v) => set(c.id, v)} />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
            <span className="text-xs text-slate-500">{editando.actualizadoPor ? `Última edición: ${editando.actualizadoPor}` : ''}</span>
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
  );
};

export default ListaContenido;
